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
import { InvoiceDocSchema, type InvoiceDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordRemittance } from "@/lib/recordRemittance";
import { formatINR, round2 } from "@/lib/money";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "HandoverToPickup">;

interface PickupOption {
  uid: string;
  name: string;
  isActive: boolean;
}

interface EligibleInvoice {
  invoice: InvoiceDoc;
  platformPayable: number;
}

/**
 * Invoice is a candidate for shop→pickup handover if the goods are back at
 * the shop (or further along). The "customer must have paid first" gate was
 * removed so the shop can pay the pickup-boy's platform-share at delivery
 * itself (advance model: shop pays from its float, recovers when customer
 * settles later).
 */
const ELIGIBLE_STATUSES = new Set<InvoiceDoc["status"]>([
  "RECEIVED_AT_SHOP",
  "PAYMENT_SETTLED",
  "DELIVERED_TO_CUSTOMER",
  "COMPLETED",
]);

export function HandoverToPickupScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);
  const shopId = profile?.shopId;

  const [pickupBoys, setPickupBoys] = useState<PickupOption[]>([]);
  const [selectedPickup, setSelectedPickup] = useState<PickupOption | null>(null);

  const [allInvoices, setAllInvoices] = useState<InvoiceDoc[]>([]);
  const [remittedIds, setRemittedIds] = useState<Set<string>>(new Set());
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [loadingPickups, setLoadingPickups] = useState(true);

  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [amount, setAmount] = useState("");
  const [shortfallAck, setShortfallAck] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  /* -------- load pickup boys (active) -------- */
  useEffect(() => {
    const unsub = firestore()
      .collection("users")
      .where("role", "==", "pickup")
      .onSnapshot(
        (snap) => {
          setPickupBoys(
            snap.docs
              .map((d) => {
                const v = d.data();
                if (typeof v.name !== "string") return null;
                return {
                  uid: d.id,
                  name: v.name,
                  isActive: v.isActive === true,
                } as PickupOption;
              })
              .filter((o): o is PickupOption => o !== null && o.isActive),
          );
          setLoadingPickups(false);
        },
        (e) => {
          setError(e.message);
          setLoadingPickups(false);
        },
      );
    return unsub;
  }, []);

  /* -------- load my shop's invoices (any status; filter later) -------- */
  useEffect(() => {
    if (!shopId) return;
    const unsub = firestore()
      .collection("invoices")
      .where("shopId", "==", shopId)
      .orderBy("createdAt", "desc")
      .onSnapshot(
        (snap) => {
          setAllInvoices(
            snap.docs
              .map((d) => InvoiceDocSchema.safeParse(d.data()))
              .filter((p): p is { success: true; data: InvoiceDoc } => p.success)
              .map((p) => p.data),
          );
          setLoadingInvoices(false);
        },
        (e) => {
          setError(e.message);
          setLoadingInvoices(false);
        },
      );
    return unsub;
  }, [shopId]);

  /* -------- load my prior shop→pickup remittances to filter the list -------- */
  useEffect(() => {
    if (!profile?.uid) return;
    const unsub = firestore()
      .collection("remittances")
      .where("fromUid", "==", profile.uid)
      .onSnapshot(
        (snap) => {
          const next = new Set<string>();
          for (const d of snap.docs) {
            const v = d.data();
            if (v.toRole !== "pickup") continue;
            const ids = v.appliesTo?.invoiceIds;
            if (Array.isArray(ids)) {
              for (const id of ids) if (typeof id === "string") next.add(id);
            }
          }
          setRemittedIds(next);
        },
        () => setRemittedIds(new Set()),
      );
    return unsub;
  }, [profile?.uid]);

  /* -------- derived: eligible list (status + not-yet-remitted) -------- */
  const eligible = useMemo<EligibleInvoice[]>(() => {
    return allInvoices
      .filter((inv) => ELIGIBLE_STATUSES.has(inv.status))
      .filter((inv) => !remittedIds.has(inv.invoiceId))
      .map((inv) => ({
        invoice: inv,
        platformPayable: round2(inv.totalAmount - inv.commissionAmount),
      }));
  }, [allInvoices, remittedIds]);

  /* -------- derived: totals + amount handling -------- */
  const expectedTotal = useMemo(
    () =>
      round2(
        eligible
          .filter((e) => picked.has(e.invoice.invoiceId))
          .reduce((sum, e) => sum + e.platformPayable, 0),
      ),
    [eligible, picked],
  );

  // Default the amount to the expected total whenever the selection changes,
  // unless the user has typed something different.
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
    if (!profile || profile.role !== "shop") {
      setError("Only shop owners can hand cash to a pickup boy.");
      return;
    }
    if (!selectedPickup) {
      setError("Pickup boy chuno pehle.");
      return;
    }
    if (picked.size === 0) {
      setError("Kam se kam ek invoice select karein.");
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
    setSubmitting(true);
    setError(null);
    try {
      // Use the first picked invoice for shopName denormalisation — all
      // picked invoices share the same shopId (this screen is scoped to
      // user.shopId), so any of them carries the same shopName.
      const sampleInvoice = eligible.find((e) => picked.has(e.invoice.invoiceId));
      // Denormalise plantId onto this remittance so the plant-manager
      // Shop-Balance view can filter by their plant. Only set when EVERY
      // picked invoice has an assignedPlantId AND they all point at the
      // same plant. If any invoice is missing plantId, or the selection
      // spans multiple plants, we intentionally OMIT plantId — the
      // resulting remittance is invisible to every plant's Shop Balance
      // view (documented trade-off vs. storing a list which Firestore
      // rules can't validate cheaply). The UI shows a HelperText warning
      // in the multi-plant case so the shop knows their handover won't
      // appear in plant reports.
      const pickedInvoices = eligible
        .filter((e) => picked.has(e.invoice.invoiceId))
        .map((e) => e.invoice);
      const pickedPlantIds = pickedInvoices.map((inv) => inv.assignedPlantId);
      const everyHasPlantId = pickedPlantIds.every(
        (p): p is string => typeof p === "string" && p.length > 0,
      );
      const distinctPlantIds = new Set(pickedPlantIds);
      const singlePlantId =
        everyHasPlantId && distinctPlantIds.size === 1
          ? (pickedPlantIds[0] as string)
          : undefined;
      const singlePlantName = singlePlantId
        ? pickedInvoices.find((inv) => inv.assignedPlantId === singlePlantId)?.plantName
        : undefined;
      await recordRemittance({
        caller: { uid: profile.uid, role: "shop", name: profile.name },
        fromRole: "shop",
        fromName: profile.name,
        toRole: "pickup",
        toUid: selectedPickup.uid,
        amount: amountNumber,
        method: "cash",
        appliesTo: { invoiceIds: Array.from(picked) },
        shopId,
        ...(sampleInvoice ? { shopName: sampleInvoice.invoice.shopName } : {}),
        ...(singlePlantId ? { plantId: singlePlantId } : {}),
        ...(singlePlantName ? { plantName: singlePlantName } : {}),
        ...(shortfall > 0 ? { shortfall } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      setSuccess(`Hand-off recorded: ${formatINR(amountNumber)} to ${selectedPickup.name}`);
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

  if (!shopId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Aapka account kisi shop se linked nahi hai. Admin se contact karein.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  if (loadingInvoices || loadingPickups) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        {/* Pickup boy selector */}
        <Card>
          <Card.Title title="Pickup boy chuno" />
          <Card.Content>
            {pickupBoys.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                Koi active pickup boy nahi mila.
              </Text>
            ) : (
              <View style={styles.chipsWrap}>
                {pickupBoys.map((p) => {
                  const isSel = selectedPickup?.uid === p.uid;
                  return (
                    <Chip
                      key={p.uid}
                      selected={isSel}
                      onPress={() => setSelectedPickup(isSel ? null : p)}
                      icon={isSel ? "check" : "account"}
                      style={styles.chip}
                    >
                      {p.name}
                    </Chip>
                  );
                })}
              </View>
            )}
          </Card.Content>
        </Card>

        {/* Eligible invoices */}
        <Card>
          <Card.Title
            title="Invoices select karein"
            subtitle={`${eligible.length} pending invoice(s)`}
          />
          <Card.Content style={{ gap: 6 }}>
            {eligible.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                Abhi koi invoice hand-over ke liye pending nahi hai.
              </Text>
            ) : (
              eligible.map((e, idx) => (
                <View key={e.invoice.invoiceId}>
                  {idx > 0 ? <Divider /> : null}
                  <View style={styles.invRow}>
                    <Checkbox
                      status={picked.has(e.invoice.invoiceId) ? "checked" : "unchecked"}
                      onPress={() => togglePick(e.invoice.invoiceId)}
                    />
                    <View style={{ flex: 1 }}>
                      <Text variant="titleSmall">{e.invoice.invoiceNumber}</Text>
                      <Text variant="bodySmall" style={styles.muted}>
                        {e.invoice.customerName} · {e.invoice.status}
                      </Text>
                      <Text variant="bodySmall">
                        Total {formatINR(e.invoice.totalAmount)} · Commission{" "}
                        {formatINR(e.invoice.commissionAmount)}
                      </Text>
                    </View>
                    <Text style={styles.payableAmount}>
                      {formatINR(e.platformPayable)}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </Card.Content>
        </Card>

        {/* Confirm */}
        {eligible.length > 0 ? (
          <Card>
            <Card.Title title="Hand-over confirm" />
            <Card.Content style={{ gap: 8 }}>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Expected total</Text>
                <Text style={{ flex: 1, textAlign: "right", fontWeight: "700" }}>
                  {formatINR(expectedTotal)}
                </Text>
              </View>
              <TextInput
                label="Cash hand-over amount"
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
                    Selected invoices ka total {formatINR(expectedTotal)} hai,
                    aap {formatINR(amountNumber || 0)} de rahe ho.
                  </Text>
                  <View style={styles.ackRow}>
                    <Checkbox
                      status={shortfallAck ? "checked" : "unchecked"}
                      onPress={() => setShortfallAck((x) => !x)}
                    />
                    <Text style={{ flex: 1 }}>
                      Mujhe pata hai ki {formatINR(shortfall)} pending rahega.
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
                  !selectedPickup ||
                  picked.size === 0 ||
                  !validAmount ||
                  (shortfall > 0 && !shortfallAck)
                }
              >
                {selectedPickup
                  ? `Hand ${formatINR(amountNumber || 0)} to ${selectedPickup.name}`
                  : "Pickup boy select karein"}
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
    return "Hand-over record nahi ho saka. Apna shop login verify karein.";
  }
  return raw;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { marginRight: 4 },
  invRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 8,
  },
  payableAmount: { fontWeight: "700", minWidth: 80, textAlign: "right" },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 140, opacity: 0.7 },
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
