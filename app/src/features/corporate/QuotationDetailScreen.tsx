import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useRoute, type RouteProp } from "@react-navigation/native";
import firestore from "@react-native-firebase/firestore";
import {
  QuotationDocSchema,
  SERVICE_PRESETS,
  type QuotationDoc,
  type QuotePaymentStatus,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { formatINR } from "@/lib/money";
import { shareQuotationPdf } from "@/lib/shareQuotation";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Rt = RouteProp<AdminStackParamList, "QuotationDetail">;

const PAY_BG: Record<QuotePaymentStatus, string> = {
  unpaid: "#fef3c7",
  partial: "#dbeafe",
  paid: "#d1fae5",
};
const PAY_FG: Record<QuotePaymentStatus, string> = {
  unpaid: "#92400e",
  partial: "#1e40af",
  paid: "#065f46",
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function QuotationDetailScreen() {
  const { params } = useRoute<Rt>();
  const profile = useSession((s) => s.profile);

  const [doc, setDoc] = useState<QuotationDoc | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState<string | null>(null);
  const [payDialog, setPayDialog] = useState(false);
  const [payAmount, setPayAmount] = useState("");

  useEffect(() => {
    const unsub = firestore()
      .doc(`quotations/${params.quotationId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setLoadErr("Quotation not found");
            return;
          }
          const parsed = QuotationDocSchema.safeParse(snap.data());
          if (!parsed.success) {
            setLoadErr("Quotation record is malformed");
            return;
          }
          setDoc(parsed.data);
          setLoadErr(null);
        },
        (e) => setLoadErr(e.message),
      );
    return unsub;
  }, [params.quotationId]);

  const promoteToInvoice = async () => {
    if (!doc || doc.docType === "invoice") return;
    setBusy(true);
    try {
      await firestore()
        .doc(`quotations/${doc.quotationId}`)
        .update({ docType: "invoice", updatedAt: Date.now() });
      setSnack("Promoted to invoice");
    } catch (e) {
      setSnack(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const recordPayment = async () => {
    if (!doc) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSnack("Valid amount enter karein");
      return;
    }
    const newReceived = round2(doc.receivedAmount + amt);
    const newBalance = round2(Math.max(0, doc.grandTotal - newReceived));
    let status: QuotePaymentStatus = "partial";
    if (newReceived <= 0) status = "unpaid";
    else if (newReceived >= doc.grandTotal) status = "paid";
    setBusy(true);
    try {
      await firestore()
        .doc(`quotations/${doc.quotationId}`)
        .update({
          receivedAmount: newReceived,
          balance: newBalance,
          paymentStatus: status,
          updatedAt: Date.now(),
        });
      setSnack(`Recorded payment of ${formatINR(amt)}`);
      setPayDialog(false);
      setPayAmount("");
    } catch (e) {
      setSnack(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!doc) return;
    await shareQuotationPdf(doc);
  };

  if (loadErr) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{loadErr}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (!doc) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const preset = SERVICE_PRESETS[doc.category];
  const isAdmin = profile?.role === "admin";

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title
            title={doc.quotationNumber}
            subtitle={`${preset.displayName} · ${doc.docType}`}
            right={() => (
              <View style={{ paddingRight: 12 }}>
                <Chip
                  compact
                  style={{ backgroundColor: PAY_BG[doc.paymentStatus] }}
                  textStyle={{
                    color: PAY_FG[doc.paymentStatus],
                    fontWeight: "700",
                  }}
                >
                  {doc.paymentStatus}
                </Chip>
              </View>
            )}
          />
          <Card.Content style={{ gap: 4 }}>
            <Row
              label="Date"
              value={new Date(doc.createdAt).toLocaleString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            />
            {doc.dueDate ? <Row label="Due" value={doc.dueDate} /> : null}
            <View style={styles.chips}>
              <Chip
                compact
                style={{ backgroundColor: preset.color + "22" }}
                textStyle={{ color: preset.color, fontWeight: "700" }}
              >
                {preset.displayName}
              </Chip>
              {doc.gst?.enabled ? (
                <Chip compact icon="receipt-text">
                  GST {doc.gst.rate}%
                  {doc.gst.intraState ? " · CGST+SGST" : " · IGST"}
                </Chip>
              ) : null}
            </View>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Bill to" />
          <Card.Content style={{ gap: 4 }}>
            <Text variant="titleSmall">{doc.customer.name}</Text>
            {doc.customer.companyName ? (
              <Text>{doc.customer.companyName}</Text>
            ) : null}
            {doc.customer.address ? (
              <Text variant="bodySmall" style={styles.muted}>
                {doc.customer.address}
              </Text>
            ) : null}
            {doc.customer.mobile ? (
              <Text variant="bodySmall" style={styles.muted}>
                {doc.customer.mobile}
                {doc.customer.email ? ` · ${doc.customer.email}` : ""}
              </Text>
            ) : null}
            {doc.customer.gstin ? (
              <Text variant="bodySmall" style={styles.muted}>
                GSTIN: {doc.customer.gstin}
              </Text>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title={`Items (${doc.items.length})`} />
          <Card.Content style={{ gap: 8 }}>
            {doc.items.map((it, i) => (
              <View key={i} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text>{it.description}</Text>
                  <Text variant="bodySmall" style={styles.muted}>
                    {it.qty} × {formatINR(it.rate)}
                    {it.discount ? ` − disc ${formatINR(it.discount)}` : ""}
                  </Text>
                </View>
                <Text style={styles.amount}>{formatINR(it.amount)}</Text>
              </View>
            ))}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Totals" />
          <Card.Content style={{ gap: 4 }}>
            <Row label="Subtotal" value={formatINR(doc.subTotal)} />
            {doc.totalDiscount > 0 ? (
              <Row
                label="Discount"
                value={`− ${formatINR(doc.totalDiscount)}`}
              />
            ) : null}
            <Row label="Taxable" value={formatINR(doc.total)} />
            {doc.gst ? (
              doc.gst.intraState ? (
                <>
                  <Row
                    label={`CGST @ ${doc.gst.rate / 2}%`}
                    value={formatINR(doc.gst.cgst)}
                  />
                  <Row
                    label={`SGST @ ${doc.gst.rate / 2}%`}
                    value={formatINR(doc.gst.sgst)}
                  />
                </>
              ) : (
                <Row
                  label={`IGST @ ${doc.gst.rate}%`}
                  value={formatINR(doc.gst.igst)}
                />
              )
            ) : null}
            <Divider style={{ marginVertical: 4 }} />
            <Row label="Grand total" value={formatINR(doc.grandTotal)} bold />
            <Row
              label="Received"
              value={formatINR(doc.receivedAmount)}
            />
            <Row label="Balance" value={formatINR(doc.balance)} bold />
          </Card.Content>
        </Card>

        {doc.terms ? (
          <Card>
            <Card.Title title="Terms" />
            <Card.Content>
              <Text variant="bodySmall" style={styles.terms}>
                {doc.terms}
              </Text>
            </Card.Content>
          </Card>
        ) : null}

        {doc.notes ? (
          <Card>
            <Card.Title title="Notes" />
            <Card.Content>
              <Text variant="bodySmall">{doc.notes}</Text>
            </Card.Content>
          </Card>
        ) : null}

        {isAdmin ? (
          <Card>
            <Card.Title title="Actions" />
            <Card.Content style={{ gap: 8 }}>
              <Button
                mode="contained"
                icon="file-pdf-box"
                onPress={share}
                disabled={busy}
              >
                Share as PDF
              </Button>
              {doc.docType === "quotation" ? (
                <Button
                  mode="outlined"
                  icon="receipt"
                  onPress={promoteToInvoice}
                  loading={busy}
                  disabled={busy}
                >
                  Convert to invoice
                </Button>
              ) : null}
              {doc.balance > 0 ? (
                <Button
                  mode="outlined"
                  icon="cash-multiple"
                  onPress={() => setPayDialog(true)}
                  disabled={busy}
                >
                  Record payment
                </Button>
              ) : null}
            </Card.Content>
          </Card>
        ) : null}
      </ScrollView>

      <Portal>
        <Dialog
          visible={payDialog}
          onDismiss={() => (busy ? undefined : setPayDialog(false))}
        >
          <Dialog.Title>Record payment</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodySmall" style={styles.muted}>
              Outstanding balance: {formatINR(doc.balance)}
            </Text>
            <TextInput
              label="Amount received (₹)"
              value={payAmount}
              onChangeText={(v) => setPayAmount(v.replace(/[^0-9.]/g, ""))}
              keyboardType="decimal-pad"
              mode="outlined"
              style={{ marginTop: 8 }}
            />
            <HelperText type="info" visible>
              Outstanding cleared kar denge to status auto "paid" ho jayega.
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setPayDialog(false)} disabled={busy}>
              Cancel
            </Button>
            <Button mode="contained" onPress={recordPayment} loading={busy}>
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={2200}
      >
        {snack ?? ""}
      </Snackbar>
    </View>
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
      <Text style={[{ flex: 1 }, bold && styles.bold]}>{label}</Text>
      <Text style={bold && styles.bold}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 12, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  itemRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 4,
    gap: 8,
  },
  amount: { fontWeight: "700" },
  kvRow: { flexDirection: "row", paddingVertical: 3 },
  bold: { fontWeight: "700" },
  muted: { opacity: 0.65 },
  // RN's Text renders \n as line breaks natively — no whiteSpace needed.
  terms: { lineHeight: 18 },
});
