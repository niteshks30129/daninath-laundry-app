import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  Text,
} from "react-native-paper";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  InvoiceDocSchema,
  LAUNDRY_SERVICE_LABELS,
  type InvoiceDoc,
} from "@laundry/shared";
import { formatINR } from "@/lib/money";
import { shareInvoicePdf } from "@/lib/shareInvoice";
import { InvoiceActions } from "@/features/invoices/InvoiceActions";
import { useSession, type AuthProfile } from "@/store/session";

/**
 * Customer copy of an invoice (WhatsApp/Share) is a billing-side artifact:
 * admin and the owning shop see and send it. Pickup/plant should not be able
 * to leak the customer-facing total back to the customer mid-flow.
 */
function canShareInvoice(
  profile: AuthProfile | null,
  invoice: InvoiceDoc
): boolean {
  if (!profile) return false;
  // Cancelled bills are voided — no customer PDF should ever go out for
  // one. If a copy is ever needed, it belongs in the Cancelled Invoices
  // Report (admin-side), not as a customer-facing bill.
  if (invoice.status === "CANCELLED") return false;
  if (profile.role === "admin") return true;
  if (profile.role === "shop" && profile.shopId === invoice.shopId) return true;
  return false;
}

interface Props {
  invoiceId: string;
  // shop
  onSubmitForPickup?: (invoiceId: string) => void;
  onVerifyPickupToShop?: (invoiceId: string) => void;
  onRecordPayment?: (invoiceId: string) => void;
  // pickup
  onVerifyShopToPickup?: (invoiceId: string) => void;
  onPickPlant?: (invoiceId: string) => void;
  onPickupReturnFromPlant?: (invoiceId: string) => void;
  // plant
  onVerifyPickupToPlant?: (invoiceId: string) => void;
}

interface StatusEvent {
  id: string;
  to: string;
  from: string | null;
  byRole: string;
  byUid: string;
  at: number;
  action?: string;
}

export function InvoiceDetailScreen({
  invoiceId,
  onSubmitForPickup,
  onVerifyPickupToShop,
  onRecordPayment,
  onVerifyShopToPickup,
  onPickPlant,
  onPickupReturnFromPlant,
  onVerifyPickupToPlant,
}: Props) {
  const profile = useSession((s) => s.profile);
  const [invoice, setInvoice] = useState<InvoiceDoc | null>(null);
  const [history, setHistory] = useState<StatusEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubInv = firestore()
      .doc(`invoices/${invoiceId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setError("Invoice not found.");
            setInvoice(null);
            setLoading(false);
            return;
          }
          const parsed = InvoiceDocSchema.safeParse(snap.data());
          if (!parsed.success) {
            setError("Invoice document is malformed.");
            setInvoice(null);
            setLoading(false);
            return;
          }
          setInvoice(parsed.data);
          setError(null);
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        }
      );
    return unsubInv;
  }, [invoiceId]);

  useEffect(() => {
    const unsub = firestore()
      .collection(`invoices/${invoiceId}/statusHistory`)
      .orderBy("at", "asc")
      .onSnapshot(
        (snap) => setHistory(snap.docs.map(toEvent).filter((e): e is StatusEvent => e != null)),
        () => setHistory([])
      );
    return unsub;
  }, [invoiceId]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (error || !invoice) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{error ?? "Invoice unavailable."}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title
          title={invoice.invoiceNumber}
          subtitle={new Date(invoice.createdAt).toLocaleString()}
        />
        <Card.Content style={{ gap: 8 }}>
          <View style={styles.chips}>
            <Chip compact>{invoice.status}</Chip>
            <Chip compact>{invoice.paymentStatus}</Chip>
          </View>
          <Row label="Shop" value={`${invoice.shopName} (${invoice.shopId})`} />
          <Row label="Customer" value={invoice.customerName} />
          <Row label="Phone" value={invoice.customerPhone} />
          {invoice.customerAddress ? (
            <Row label="Address" value={invoice.customerAddress} />
          ) : null}
          {invoice.specialNotes ? (
            <Row label="Notes" value={invoice.specialNotes} />
          ) : null}
        </Card.Content>
      </Card>

      <InvoiceActions
        invoice={invoice}
        onSubmitForPickup={
          onSubmitForPickup ? () => onSubmitForPickup(invoice.invoiceId) : undefined
        }
        onVerifyPickupToShop={
          onVerifyPickupToShop
            ? () => onVerifyPickupToShop(invoice.invoiceId)
            : undefined
        }
        onRecordPayment={
          onRecordPayment ? () => onRecordPayment(invoice.invoiceId) : undefined
        }
        onVerifyShopToPickup={
          onVerifyShopToPickup
            ? () => onVerifyShopToPickup(invoice.invoiceId)
            : undefined
        }
        onPickPlant={onPickPlant ? () => onPickPlant(invoice.invoiceId) : undefined}
        onPickupReturnFromPlant={
          onPickupReturnFromPlant
            ? () => onPickupReturnFromPlant(invoice.invoiceId)
            : undefined
        }
        onVerifyPickupToPlant={
          onVerifyPickupToPlant
            ? () => onVerifyPickupToPlant(invoice.invoiceId)
            : undefined
        }
      />

      <Card>
        <Card.Title title="Items" subtitle="Customer copy — rates are from the rate card" />
        <Card.Content style={{ gap: 6 }}>
          {invoice.items.map((it, i) => (
            <View key={i} style={styles.itemRow}>
              <View style={{ flex: 1 }}>
                <Text>{it.name}</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  {it.qty} × {formatINR(it.rate)}
                  {it.service ? ` · ${LAUNDRY_SERVICE_LABELS[it.service]}` : ""}
                </Text>
              </View>
              <Text>{formatINR(it.amount)}</Text>
            </View>
          ))}
          <Divider style={{ marginVertical: 8 }} />
          {/* Customer copy: commission is internal between shop and platform
              and never appears here. The customer sees Total → Paid → Balance. */}
          <Row label="Total" value={formatINR(invoice.totalAmount)} bold />
          <Row label="Amount paid" value={formatINR(invoice.amountPaid)} />
          <Row
            label="Balance due"
            value={formatINR(Math.max(0, invoice.totalAmount - invoice.amountPaid))}
            bold
          />
        </Card.Content>
        {canShareInvoice(profile, invoice) ? (
          <Card.Actions>
            <Button
              mode="contained"
              icon="file-pdf-box"
              onPress={() => shareInvoicePdf(invoice)}
            >
              Share invoice as PDF
            </Button>
          </Card.Actions>
        ) : invoice.status === "CANCELLED" ? (
          <Card.Content>
            <Text variant="bodySmall" style={styles.cancelledNote}>
              This invoice is cancelled — bill cannot be shared.
            </Text>
          </Card.Content>
        ) : null}
      </Card>

      <Card>
        <Card.Title title="Assignment" />
        <Card.Content style={{ gap: 6 }}>
          <Row
            label="Pickup boy"
            value={invoice.pickupBoyName ?? invoice.assignedPickupBoyUid ?? "—"}
          />
          <Row
            label="Plant"
            value={invoice.plantName ?? invoice.assignedPlantId ?? "—"}
          />
        </Card.Content>
      </Card>

      <Card>
        <Card.Title title="Status history" />
        <Card.Content style={{ gap: 8 }}>
          {history.length === 0 ? (
            <Text variant="bodySmall" style={styles.muted}>
              No history yet.
            </Text>
          ) : (
            history.map((e) => (
              <View key={e.id} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text>
                    {e.from ? `${e.from} → ` : ""}
                    {e.to}
                  </Text>
                  <Text variant="bodySmall" style={styles.muted}>
                    by {e.byRole} · {new Date(e.at).toLocaleString()}
                  </Text>
                </View>
              </View>
            ))
          )}
        </Card.Content>
      </Card>
    </ScrollView>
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

function toEvent(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): StatusEvent | null {
  const d = doc.data();
  if (typeof d.to !== "string" || typeof d.byRole !== "string" || typeof d.byUid !== "string") {
    return null;
  }
  return {
    id: doc.id,
    to: d.to,
    from: typeof d.from === "string" ? d.from : null,
    byRole: d.byRole,
    byUid: d.byUid,
    at: typeof d.at === "number" ? d.at : 0,
    action: typeof d.action === "string" ? d.action : undefined,
  };
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  chips: { flexDirection: "row", gap: 6, marginBottom: 6 },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 120, opacity: 0.7 },
  itemRow: { flexDirection: "row", alignItems: "center" },
  muted: { opacity: 0.65 },
  cancelledNote: { color: "#B71C1C", fontStyle: "italic" },
});
