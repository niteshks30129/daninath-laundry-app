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
  Chip,
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { InvoiceDocSchema, type InvoiceDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordPayment } from "@/lib/recordPayment";
import { formatINR, round2 } from "@/lib/money";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "RecordPayment">;
type Rt = RouteProp<ShopStackParamList, "RecordPayment">;

interface PaymentRow {
  id: string;
  amount: number;
  method: string;
  balanceAfter: number;
  at: number;
  remarks?: string;
}

export function RecordPaymentScreen() {
  const nav = useNavigation<Nav>();
  const { params } = useRoute<Rt>();
  const profile = useSession((s) => s.profile);

  const [invoice, setInvoice] = useState<InvoiceDoc | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState<PaymentRow[]>([]);

  const [amount, setAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .doc(`invoices/${params.invoiceId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setLoadErr("Invoice not found.");
            setLoading(false);
            return;
          }
          const parsed = InvoiceDocSchema.safeParse(snap.data());
          if (!parsed.success) {
            setLoadErr("Invoice is malformed.");
            setLoading(false);
            return;
          }
          setInvoice(parsed.data);
          setLoadErr(null);
          setLoading(false);
        },
        (e) => {
          setLoadErr(e.message);
          setLoading(false);
        }
      );
    return unsub;
  }, [params.invoiceId]);

  useEffect(() => {
    const unsub = firestore()
      .collection(`invoices/${params.invoiceId}/payments`)
      .orderBy("at", "asc")
      .onSnapshot(
        (snap) =>
          setHistory(
            snap.docs.map(toRow).filter((r): r is PaymentRow => r != null)
          ),
        () => setHistory([])
      );
    return unsub;
  }, [params.invoiceId]);

  // Customer-facing balance: payments are tracked against the gross
  // totalAmount (rate-card price × qty). Platform commission is settled
  // separately between shop and platform — it never reduces the bill.
  const remaining = useMemo(
    () => (invoice ? round2(invoice.totalAmount - invoice.amountPaid) : 0),
    [invoice]
  );

  const amountNumber = Number(amount);
  const validAmount =
    Number.isFinite(amountNumber) && amountNumber > 0 && amountNumber <= remaining;
  const wouldClose = invoice && validAmount && amountNumber === remaining;

  const onSubmit = async () => {
    if (!profile || !invoice) return;
    if (profile.role !== "shop") {
      setSubmitErr("Only shop owners can record payments.");
      return;
    }
    if (
      invoice.status !== "RECEIVED_AT_SHOP" &&
      invoice.status !== "DELIVERED_TO_CUSTOMER"
    ) {
      setSubmitErr(
        `Payment can only be recorded once the order is at your shop or delivered. Current status: ${invoice.status}.`
      );
      return;
    }
    if (!validAmount) {
      setSubmitErr(
        amountNumber > remaining
          ? `Amount cannot exceed remaining balance ${formatINR(remaining)}.`
          : "Enter a valid amount."
      );
      return;
    }
    setSubmitting(true);
    setSubmitErr(null);
    try {
      const result = await recordPayment({
        caller: { uid: profile.uid, role: "shop", name: profile.name },
        invoiceId: invoice.invoiceId,
        amount: amountNumber,
        method: "cash",
        remarks: remarks.trim() || undefined,
      });
      setSuccess(
        result.closed
          ? "Payment closed. Invoice settled."
          : `Recorded ${formatINR(amountNumber)} (partial).`
      );
      if (result.closed) {
        setTimeout(() => nav.goBack(), 800);
      } else {
        setAmount("");
        setRemarks("");
      }
    } catch (e) {
      setSubmitErr(humanisePaymentError(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (loadErr || !invoice) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{loadErr ?? "Invoice unavailable."}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  const alreadySettled = invoice.paymentStatus === "settled";
  // Payment can be collected once the order is back at the shop
  // (RECEIVED_AT_SHOP, pay-first back-compat) or after it's been handed to
  // the customer (DELIVERED_TO_CUSTOMER, v3 deliver-first). Surfacing this as
  // a precondition keeps the user from typing into a doomed form.
  const canTakePayment =
    invoice.status === "RECEIVED_AT_SHOP" ||
    invoice.status === "DELIVERED_TO_CUSTOMER";

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title title="Record payment" subtitle={invoice.invoiceNumber} />
          <Card.Content style={{ gap: 6 }}>
            <Row label="Customer" value={invoice.customerName} />
            <Row label="Total" value={formatINR(invoice.totalAmount)} />
            <Row label="Amount paid" value={formatINR(invoice.amountPaid)} />
            <Row label="Remaining" value={formatINR(remaining)} bold />
            <View style={{ marginTop: 6 }}>
              <Chip
                compact
                icon={alreadySettled ? "check-circle" : "cash-multiple"}
              >
                {invoice.paymentStatus}
              </Chip>
            </View>
          </Card.Content>
        </Card>

        {alreadySettled ? (
          <Card>
            <Card.Content>
              <Text>This invoice is already fully paid.</Text>
            </Card.Content>
          </Card>
        ) : !canTakePayment ? (
          <Card>
            <Card.Title title="Not ready for payment" />
            <Card.Content style={{ gap: 6 }}>
              <Text>
                Cash can only be collected once the goods are back at your
                shop. The pickup and plant teams need to complete the round
                trip first.
              </Text>
              <Text variant="bodySmall" style={styles.muted}>
                Current status: {invoice.status}
              </Text>
            </Card.Content>
          </Card>
        ) : (
          <Card>
            <Card.Title title="Cash received" />
            <Card.Content style={{ gap: 8 }}>
              <TextInput
                label="Amount"
                value={amount}
                onChangeText={(v) =>
                  // digits + at most one dot, max 2 decimal places
                  setAmount(
                    v
                      .replace(/[^0-9.]/g, "")
                      .replace(/^(\d*\.\d{0,2}).*$/, "$1")
                      .replace(/^\.(\d*)/, "0.$1")
                  )
                }
                keyboardType="decimal-pad"
                mode="outlined"
                disabled={submitting}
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
              <Text variant="bodySmall" style={styles.muted}>
                v1 accepts cash payments only.
                {wouldClose ? " This payment will close the balance." : ""}
              </Text>
              {submitErr ? (
                <HelperText type="error" visible>
                  {submitErr}
                </HelperText>
              ) : null}
              <Button
                mode="contained"
                onPress={onSubmit}
                loading={submitting}
                disabled={submitting || !validAmount}
              >
                {wouldClose ? "Close payment" : "Record payment"}
              </Button>
            </Card.Content>
          </Card>
        )}

        <Card>
          <Card.Title title="Payment history" />
          <Card.Content style={{ gap: 6 }}>
            {history.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                No payments recorded yet.
              </Text>
            ) : (
              history.map((p) => (
                <View key={p.id} style={styles.payRow}>
                  <View style={{ flex: 1 }}>
                    <Text>{formatINR(p.amount)} · {p.method}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {new Date(p.at).toLocaleString()} · running {formatINR(p.balanceAfter)}
                    </Text>
                    {p.remarks ? (
                      <Text variant="bodySmall" style={styles.muted}>
                        {p.remarks}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </Card.Content>
        </Card>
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

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={[{ flex: 1, textAlign: "right" }, bold ? { fontWeight: "700" } : null]}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Translate the noisy RN-Firebase error codes (e.g.
 * "[firestore/permission-denied] The caller does not have permission…")
 * into a single sentence the cashier can actually act on.
 */
function humanisePaymentError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/permission-denied/i.test(raw)) {
    return "Could not record this payment. Make sure the goods have been returned to your shop and you're signed in as the shop owner, then try again.";
  }
  return raw;
}

function toRow(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PaymentRow | null {
  const d = doc.data();
  if (typeof d.amount !== "number" || typeof d.balanceAfter !== "number") {
    return null;
  }
  return {
    id: doc.id,
    amount: d.amount,
    method: typeof d.method === "string" ? d.method : "cash",
    balanceAfter: d.balanceAfter,
    at: typeof d.at === "number" ? d.at : 0,
    remarks: typeof d.remarks === "string" ? d.remarks : undefined,
  };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 120, opacity: 0.7 },
  payRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  muted: { opacity: 0.65 },
});
