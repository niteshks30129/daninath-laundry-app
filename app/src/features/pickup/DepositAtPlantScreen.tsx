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
  Chip,
  Divider,
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import { EmployeeDocSchema, type EmployeeDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordRemittance } from "@/lib/recordRemittance";
import { formatINR, round2 } from "@/lib/money";
import type { PickupStackParamList } from "@/navigation/PickupStack";

type Nav = NativeStackNavigationProp<PickupStackParamList, "DepositAtPlant">;

interface ReceivedRemittance {
  remittanceId: string;
  fromUid: string;
  fromName?: string;
  shopId?: string;
  shopName?: string;
  amount: number;
  invoiceIds: string[];
  at: number;
}

export function DepositAtPlantScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);
  const uid = profile?.uid;
  const homePlantId = profile?.plantId;

  const [plantName, setPlantName] = useState<string | null>(null);
  const [received, setReceived] = useState<ReceivedRemittance[]>([]);
  const [depositedInvoiceIds, setDepositedInvoiceIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [amount, setAmount] = useState("");
  const [shortfallAck, setShortfallAck] = useState(false);
  const [remarks, setRemarks] = useState("");
  /**
   * Recipient of the deposit:
   *   - null  → "Plant general" (existing pickup→platform flow).
   *   - non-null → a specific plant_cashier employee at this plant.
   */
  const [pickedCashier, setPickedCashier] = useState<EmployeeDoc | null>(null);
  const [cashiers, setCashiers] = useState<EmployeeDoc[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  /* -------- plant name lookup -------- */
  useEffect(() => {
    if (!homePlantId) return;
    let cancelled = false;
    void firestore()
      .doc(`plants/${homePlantId}`)
      .get()
      .then((snap) => {
        if (cancelled) return;
        const d = snap.data();
        if (snap.exists && typeof d?.name === "string") setPlantName(d.name);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [homePlantId]);

  /* -------- shop→pickup remittances received by me -------- */
  useEffect(() => {
    if (!uid) return;
    const unsub = firestore()
      .collection("remittances")
      .where("toUid", "==", uid)
      .onSnapshot(
        (snap) => {
          const rows: ReceivedRemittance[] = [];
          for (const d of snap.docs) {
            const v = d.data();
            if (v.toRole !== "pickup") continue;
            if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
            const invoiceIds = Array.isArray(v.appliesTo?.invoiceIds)
              ? v.appliesTo.invoiceIds.filter((x: unknown): x is string => typeof x === "string")
              : [];
            if (invoiceIds.length === 0) continue;
            rows.push({
              remittanceId: d.id,
              fromUid: typeof v.fromUid === "string" ? v.fromUid : "",
              fromName: typeof v.fromName === "string" ? v.fromName : undefined,
              shopId: typeof v.shopId === "string" ? v.shopId : undefined,
              shopName: typeof v.shopName === "string" ? v.shopName : undefined,
              amount: v.amount,
              invoiceIds,
              at: v.at,
            });
          }
          rows.sort((a, b) => a.at - b.at); // oldest first → FIFO ordering for the deposit list
          setReceived(rows);
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, [uid]);

  /* -------- pickup→platform AND pickup→cashier deposits I've already
   *           made (so we hide already-deposited hand-overs from the
   *           "pending" list, regardless of which recipient I chose). */
  useEffect(() => {
    if (!uid) return;
    const unsub = firestore()
      .collection("remittances")
      .where("fromUid", "==", uid)
      .onSnapshot(
        (snap) => {
          const ids = new Set<string>();
          for (const d of snap.docs) {
            const v = d.data();
            if (v.toRole !== "platform" && v.toRole !== "cashier") continue;
            const list = v.appliesTo?.invoiceIds;
            if (Array.isArray(list)) {
              for (const id of list) if (typeof id === "string") ids.add(id);
            }
          }
          setDepositedInvoiceIds(ids);
        },
        () => setDepositedInvoiceIds(new Set()),
      );
    return unsub;
  }, [uid]);

  /* -------- active plant_cashier employees at MY plant (the dropdown
   *           the pickup boy picks from). Empty list = "no cashier
   *           configured", we just hide the picker and default to
   *           Plant-general. */
  useEffect(() => {
    if (!homePlantId) return;
    const unsub = firestore()
      .collection("employees")
      .where("role", "==", "plant_cashier")
      .where("plantId", "==", homePlantId)
      .onSnapshot(
        (snap) => {
          setCashiers(
            snap.docs
              .map((d) => EmployeeDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success && p.data.isActive ? [p.data] : [])),
          );
        },
        () => setCashiers([]),
      );
    return unsub;
  }, [homePlantId]);

  /* -------- derived: which received remittances are still available -------- */
  const available = useMemo(
    () =>
      received.filter(
        (r) => !r.invoiceIds.every((id) => depositedInvoiceIds.has(id)),
      ),
    [received, depositedInvoiceIds],
  );

  const expectedTotal = useMemo(
    () =>
      round2(
        available
          .filter((r) => picked.has(r.remittanceId))
          .reduce((s, r) => s + r.amount, 0),
      ),
    [available, picked],
  );

  useEffect(() => {
    setAmount(expectedTotal > 0 ? expectedTotal.toFixed(2) : "");
    setShortfallAck(false);
  }, [expectedTotal]);

  const amountNumber = Number(amount);
  const validAmount =
    Number.isFinite(amountNumber) &&
    amountNumber > 0 &&
    amountNumber <= expectedTotal;
  const shortfall =
    validAmount && amountNumber < expectedTotal
      ? round2(expectedTotal - amountNumber)
      : 0;

  const togglePick = (id: string) => {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onSubmit = async () => {
    if (!profile || profile.role !== "pickup") {
      setError("Sirf pickup boy plant pe deposit kar sakta hai.");
      return;
    }
    if (!homePlantId) {
      setError("Aapka plant assign nahi hai. Admin se contact karein.");
      return;
    }
    if (picked.size === 0) {
      setError("Kam se kam ek hand-over select karein.");
      return;
    }
    if (!validAmount) {
      setError("Amount valid hona chahiye (0 se zyada, expected total se kam ya barabar).");
      return;
    }
    if (shortfall > 0 && !shortfallAck) {
      setError("Shortfall confirm karne ke liye checkbox tick karein.");
      return;
    }

    const selectedRows = available.filter((r) => picked.has(r.remittanceId));
    // Union of invoiceIds from selected received remittances.
    const invoiceIds = Array.from(
      new Set(selectedRows.flatMap((r) => r.invoiceIds)),
    );
    if (invoiceIds.length === 0) {
      setError("Selected hand-overs mein koi invoice link nahi hai.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      // Recipient branch: cashier override ↔ plant default. The schema
      // requires cashierEmployeeId + cashierName + plantId together when
      // toRole === "cashier".
      const recipient = pickedCashier
        ? ({
            toRole: "cashier" as const,
            ...(pickedCashier.linkedUid ? { toUid: pickedCashier.linkedUid } : {}),
            cashierEmployeeId: pickedCashier.employeeId,
            cashierName: pickedCashier.name,
            ...(pickedCashier.linkedUid
              ? { cashierUid: pickedCashier.linkedUid }
              : {}),
          })
        : ({ toRole: "platform" as const });

      await recordRemittance({
        caller: { uid: profile.uid, role: "pickup", name: profile.name },
        fromRole: "pickup",
        fromName: profile.name,
        ...recipient,
        amount: amountNumber,
        method: "cash",
        appliesTo: { invoiceIds },
        plantId: homePlantId,
        ...(plantName ? { plantName } : {}),
        ...(shortfall > 0 ? { shortfall } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      setSuccess(
        pickedCashier
          ? `Deposited ${formatINR(amountNumber)} with ${pickedCashier.name}`
          : `Deposited ${formatINR(amountNumber)} at plant`,
      );
      setPicked(new Set());
      setRemarks("");
      setShortfallAck(false);
      setTimeout(() => nav.goBack(), 900);
    } catch (e) {
      setError(humaniseError(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (!uid) {
    return (
      <View style={styles.center}>
        <Text>Login required.</Text>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (!homePlantId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>
              Aapka pickup-boy account kisi plant se linked nahi hai. Admin se
              plant assign karwane ke liye boliye.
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
            title="Plant pe jama karna hai"
            subtitle={plantName ?? homePlantId}
          />
          <Card.Content>
            <Text variant="bodySmall" style={styles.muted}>
              Jo shop hand-overs aapne abhi tak jama nahi kiye, woh niche
              dikhe. Select karein aur amount confirm karein.
            </Text>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Pending hand-overs"
            subtitle={`${available.length} pending`}
          />
          <Card.Content style={{ gap: 4 }}>
            {available.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                Sab jama ho gaya. Naya hand-over milne ke baad wapas aaiyega.
              </Text>
            ) : (
              available.map((r, idx) => {
                const isPicked = picked.has(r.remittanceId);
                const label = r.shopName ?? r.fromName ?? "Shop";
                return (
                  <View key={r.remittanceId}>
                    {idx > 0 ? <Divider /> : null}
                    <View style={styles.row}>
                      <Checkbox
                        status={isPicked ? "checked" : "unchecked"}
                        onPress={() => togglePick(r.remittanceId)}
                      />
                      <View style={{ flex: 1 }}>
                        <Text variant="titleSmall">{label}</Text>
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

        {available.length > 0 && cashiers.length > 0 ? (
          <Card>
            <Card.Title
              title="Kis ko jama karna hai?"
              subtitle="Plant ya cashier — physical custody ke hisaab se chunein."
            />
            <Card.Content style={{ gap: 8 }}>
              <View style={styles.chips}>
                <Chip
                  selected={pickedCashier === null}
                  onPress={() => setPickedCashier(null)}
                  compact
                  icon={pickedCashier === null ? "check" : "factory"}
                >
                  Plant general
                </Chip>
                {cashiers.map((c) => (
                  <Chip
                    key={c.employeeId}
                    selected={pickedCashier?.employeeId === c.employeeId}
                    onPress={() => setPickedCashier(c)}
                    compact
                    icon={
                      pickedCashier?.employeeId === c.employeeId
                        ? "check"
                        : "account-cash"
                    }
                  >
                    {c.name}
                  </Chip>
                ))}
              </View>
              <Text variant="bodySmall" style={styles.muted}>
                {pickedCashier
                  ? `${pickedCashier.name} ke paas cash physically rahegi; woh baad me plant ko handover karenge. Accounting me platform-receivable count hota rahega.`
                  : `Cash plant manager / supervisor ko directly de rahe ho. Plant ke 'Cash received' me turant dikhega.`}
              </Text>
            </Card.Content>
          </Card>
        ) : null}

        {available.length > 0 ? (
          <Card>
            <Card.Title title="Deposit confirm" />
            <Card.Content style={{ gap: 8 }}>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Expected total</Text>
                <Text style={{ flex: 1, textAlign: "right", fontWeight: "700" }}>
                  {formatINR(expectedTotal)}
                </Text>
              </View>
              {pickedCashier ? (
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Deposit to</Text>
                  <Text style={{ flex: 1, textAlign: "right" }}>
                    {pickedCashier.name} (cashier)
                  </Text>
                </View>
              ) : null}
              <TextInput
                label="Cash deposit amount"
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
              {shortfall > 0 ? (
                <View style={styles.shortfallBox}>
                  <Text style={styles.shortfallTitle}>
                    Shortfall: {formatINR(shortfall)}
                  </Text>
                  <Text variant="bodySmall" style={styles.muted}>
                    Expected {formatINR(expectedTotal)}, aap {formatINR(amountNumber || 0)} jama kar rahe ho.
                  </Text>
                  <View style={styles.ackRow}>
                    <Checkbox
                      status={shortfallAck ? "checked" : "unchecked"}
                      onPress={() => setShortfallAck((x) => !x)}
                    />
                    <Text style={{ flex: 1 }}>
                      Mujhe pata hai ki {formatINR(shortfall)} kam jama ho raha hai.
                    </Text>
                  </View>
                </View>
              ) : null}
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
                disabled={
                  submitting ||
                  picked.size === 0 ||
                  !validAmount ||
                  (shortfall > 0 && !shortfallAck)
                }
              >
                {pickedCashier
                  ? `Deposit ${formatINR(amountNumber || 0)} with ${pickedCashier.name}`
                  : `Deposit ${formatINR(amountNumber || 0)} at plant`}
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

function humaniseError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/permission-denied/i.test(raw)) {
    return "Deposit record nahi ho saka. Apna login verify karein.";
  }
  return raw;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 140, opacity: 0.7 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  shortfallBox: {
    backgroundColor: "#FFF7E6",
    borderRadius: 8,
    padding: 12,
    gap: 6,
  },
  shortfallTitle: { fontWeight: "700", color: "#A05A00" },
  ackRow: { flexDirection: "row", alignItems: "center" },
  muted: { opacity: 0.65 },
});
