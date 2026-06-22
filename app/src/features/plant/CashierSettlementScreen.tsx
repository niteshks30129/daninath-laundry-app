import React, { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Checkbox,
  Divider,
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  EmployeeDocSchema,
  computeCashierBalance,
  type EmployeeDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordRemittance } from "@/lib/recordRemittance";
import { formatINR, round2 } from "@/lib/money";
import type { PlantStackParamList } from "@/navigation/PlantStack";

type Nav = NativeStackNavigationProp<PlantStackParamList, "CashierSettlement">;
type Rt = RouteProp<PlantStackParamList, "CashierSettlement">;

interface CashierReceiptRow {
  remittanceId: string;
  amount: number;
  at: number;
  fromName?: string;
  invoiceIds: string[];
}

interface SettledRow {
  amount: number;
  appliedInvoiceIds: Set<string>;
}

/**
 * Plant manager records that a cashier has physically handed over cash
 * to the plant. Writes a single `cashier → platform` remittance with the
 * cashier's `cashierEmployeeId` + `cashierName` denormalised, plus the
 * `appliesTo.invoiceIds` rolled up from whichever pending pickup→cashier
 * receipts the admin ticks.
 *
 * Designed to be opened by plant manager / supervisor (Plant role) from
 * the PlantCashReceived screen. A cashier with app access (linkedUid)
 * could open the same screen in the future — the create rule only
 * requires `isPlant()` with matching `plantId`.
 */
export function CashierSettlementScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<Rt>();
  const profile = useSession((s) => s.profile);
  const plantId = profile?.plantId;
  const { cashierEmployeeId } = route.params;

  const [cashier, setCashier] = useState<EmployeeDoc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  /** All pickup→cashier receipts for this cashier (in or out of window). */
  const [receipts, setReceipts] = useState<CashierReceiptRow[]>([]);
  /** All prior cashier→platform settlements for this cashier. Used to hide
   *  invoiceIds that already got included in a previous settlement. */
  const [settledIds, setSettledIds] = useState<Set<string>>(new Set());
  const [settledTotal, setSettledTotal] = useState(0);

  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [amount, setAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Load the cashier employee doc once. We trust that this doc exists +
  // matches the caller's plant; the create-rule on remittances enforces
  // plantId scope on the server side.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await firestore()
          .doc(`employees/${cashierEmployeeId}`)
          .get();
        if (cancelled) return;
        if (!snap.exists) {
          setLoadError("Cashier employee record not found.");
          return;
        }
        const parsed = EmployeeDocSchema.safeParse(snap.data());
        if (!parsed.success) {
          setLoadError("Cashier employee doc is malformed.");
          return;
        }
        setCashier(parsed.data);
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cashierEmployeeId]);

  /* Pickup → cashier receipts (this cashier, this plant). */
  useEffect(() => {
    if (!plantId) return;
    const unsub = firestore()
      .collection("remittances")
      .where("plantId", "==", plantId)
      .where("cashierEmployeeId", "==", cashierEmployeeId)
      .where("toRole", "==", "cashier")
      .onSnapshot(
        (snap) => {
          const rows: CashierReceiptRow[] = [];
          for (const d of snap.docs) {
            const v = d.data();
            if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
            if (v.fromRole !== "pickup") continue;
            const ids = Array.isArray(v.appliesTo?.invoiceIds)
              ? v.appliesTo.invoiceIds.filter(
                  (x: unknown): x is string => typeof x === "string",
                )
              : [];
            rows.push({
              remittanceId: d.id,
              amount: v.amount,
              at: v.at,
              fromName:
                typeof v.fromName === "string" ? v.fromName : undefined,
              invoiceIds: ids,
            });
          }
          rows.sort((a, b) => a.at - b.at);
          setReceipts(rows);
        },
        () => setReceipts([]),
      );
    return unsub;
  }, [plantId, cashierEmployeeId]);

  /* Prior cashier→platform settlements for this cashier — used to detect
   * which receipts have already been included. */
  useEffect(() => {
    if (!plantId) return;
    const unsub = firestore()
      .collection("remittances")
      .where("plantId", "==", plantId)
      .where("cashierEmployeeId", "==", cashierEmployeeId)
      .where("fromRole", "==", "cashier")
      .onSnapshot(
        (snap) => {
          const ids = new Set<string>();
          let total = 0;
          for (const d of snap.docs) {
            const v = d.data();
            if (v.toRole !== "platform") continue;
            if (typeof v.amount === "number") total += v.amount;
            const list = v.appliesTo?.invoiceIds;
            if (Array.isArray(list)) {
              for (const id of list) if (typeof id === "string") ids.add(id);
            }
          }
          setSettledIds(ids);
          setSettledTotal(round2(total));
        },
        () => {
          setSettledIds(new Set());
          setSettledTotal(0);
        },
      );
    return unsub;
  }, [plantId, cashierEmployeeId]);

  /** Receipts where AT LEAST ONE invoice hasn't yet been settled. */
  const pending = useMemo(
    () =>
      receipts.filter(
        (r) => !r.invoiceIds.every((id) => settledIds.has(id)),
      ),
    [receipts, settledIds],
  );

  const totalReceived = useMemo(
    () => round2(receipts.reduce((s, r) => s + r.amount, 0)),
    [receipts],
  );

  const currentBalance = useMemo(
    () =>
      computeCashierBalance({
        receivedIn: totalReceived,
        settledOut: settledTotal,
      }),
    [totalReceived, settledTotal],
  );

  const expectedTotal = useMemo(
    () =>
      round2(
        pending
          .filter((r) => picked.has(r.remittanceId))
          .reduce((s, r) => s + r.amount, 0),
      ),
    [pending, picked],
  );

  useEffect(() => {
    setAmount(expectedTotal > 0 ? expectedTotal.toFixed(2) : "");
  }, [expectedTotal]);

  const amountNumber = Number(amount);
  const validAmount =
    Number.isFinite(amountNumber) &&
    amountNumber > 0 &&
    // Allow over-pay too: a cashier might be settling some carry-over
    // from a prior window. We just refuse amounts > total physical
    // balance (currentBalance) to catch fat-finger errors.
    amountNumber <= currentBalance;

  const togglePick = (id: string) => {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onSubmit = async () => {
    if (!profile || profile.role !== "plant") {
      setError("Sirf plant role wala user yeh kar sakta hai.");
      return;
    }
    if (!plantId || !cashier) return;
    if (!validAmount) {
      setError(
        amountNumber > currentBalance
          ? `Amount ${formatINR(amountNumber)} cashier ke current balance ${formatINR(currentBalance)} se zyada hai.`
          : "Amount valid hona chahiye (0 se zyada).",
      );
      return;
    }
    const selectedRows = pending.filter((r) => picked.has(r.remittanceId));
    if (selectedRows.length === 0) {
      setError("Kam se kam ek receipt select karein jise settle kar rahe ho.");
      return;
    }
    const invoiceIds = Array.from(
      new Set(selectedRows.flatMap((r) => r.invoiceIds)),
    );
    if (invoiceIds.length === 0) {
      setError("Selected receipts mein koi invoice link nahi.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await recordRemittance({
        caller: { uid: profile.uid, role: "plant", name: profile.name },
        fromRole: "cashier",
        fromName: cashier.name,
        toRole: "platform",
        amount: amountNumber,
        method: "cash",
        appliesTo: { invoiceIds },
        plantId,
        cashierEmployeeId: cashier.employeeId,
        cashierName: cashier.name,
        ...(cashier.linkedUid ? { cashierUid: cashier.linkedUid } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      setSuccess(`${cashier.name} → plant ${formatINR(amountNumber)} settled`);
      setPicked(new Set());
      setRemarks("");
      setTimeout(() => nav.goBack(), 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (loadError) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{loadError}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (!cashier) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (!plantId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>
              Aapka plant assignment nahi hai. Admin se contact karein.
            </Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title
            title={cashier.name}
            subtitle="Cashier handover to plant"
          />
          <Card.Content style={{ gap: 8 }}>
            <Row label="Received from pickups" value={formatINR(totalReceived)} />
            <Row label="Already settled" value={formatINR(settledTotal)} />
            <Divider />
            <Row label="Current balance" value={formatINR(currentBalance)} bold />
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Pending receipts"
            subtitle={`${pending.length} pending`}
          />
          <Card.Content style={{ gap: 4 }}>
            {pending.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                Sab settle ho gaya. Jab naya pickup→cashier deposit aayega,
                yahan dikhega.
              </Text>
            ) : (
              pending.map((r, idx) => {
                const isPicked = picked.has(r.remittanceId);
                return (
                  <View key={r.remittanceId}>
                    {idx > 0 ? <Divider /> : null}
                    <View style={styles.row}>
                      <Checkbox
                        status={isPicked ? "checked" : "unchecked"}
                        onPress={() => togglePick(r.remittanceId)}
                      />
                      <View style={{ flex: 1 }}>
                        <Text variant="titleSmall">
                          {r.fromName ?? "Pickup boy"}
                        </Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          {r.invoiceIds.length} invoice
                          {r.invoiceIds.length > 1 ? "s" : ""} ·{" "}
                          {new Date(r.at).toLocaleString()}
                        </Text>
                      </View>
                      <Text style={styles.amountCol}>{formatINR(r.amount)}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </Card.Content>
        </Card>

        {pending.length > 0 ? (
          <Card>
            <Card.Title title="Confirm settlement" />
            <Card.Content style={{ gap: 8 }}>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Selected total</Text>
                <Text style={{ flex: 1, textAlign: "right", fontWeight: "700" }}>
                  {formatINR(expectedTotal)}
                </Text>
              </View>
              <TextInput
                label="Cash received from cashier"
                value={amount}
                onChangeText={(v) =>
                  setAmount(
                    v
                      .replace(/[^0-9.]/g, "")
                      .replace(/^(\d*\.\d{0,2}).*$/, "$1")
                      .replace(/^\.(\d*)/, "0.$1"),
                  )
                }
                keyboardType="decimal-pad"
                mode="outlined"
                disabled={submitting || picked.size === 0}
                right={<TextInput.Affix text="₹" />}
              />
              <TextInput
                label="Remarks (optional)"
                value={remarks}
                onChangeText={setRemarks}
                multiline
                mode="outlined"
                disabled={submitting}
              />
              {error ? (
                <HelperText type="error" visible>
                  {error}
                </HelperText>
              ) : null}
              <Button
                mode="contained"
                onPress={onSubmit}
                loading={submitting}
                disabled={submitting || picked.size === 0 || !validAmount}
              >
                Receive {formatINR(amountNumber || 0)} from {cashier.name}
              </Button>
            </Card.Content>
          </Card>
        ) : null}
      </ScrollView>
      <Snackbar
        visible={!!success}
        onDismiss={() => setSuccess(null)}
        duration={2500}
      >
        {success ?? ""}
      </Snackbar>
    </KeyboardAvoidingView>
  );
}

function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text
        style={[
          { flex: 1, textAlign: "right" },
          bold ? { fontWeight: "700" } : null,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 170, opacity: 0.7 },
  muted: { opacity: 0.65 },
});
