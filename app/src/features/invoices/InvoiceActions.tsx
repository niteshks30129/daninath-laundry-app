import React, { useState } from "react";
import { Alert, StyleSheet } from "react-native";
import { Button, Card, HelperText, Snackbar, Text, TextInput } from "react-native-paper";
import type { InvoiceDoc } from "@laundry/shared";
import { formatINR } from "@/lib/money";
import { useSession } from "@/store/session";
import {
  cancelInvoice,
  closeInvoice,
  dispatchFromPlant,
  markDeliveredToCustomer,
  markReady,
  startProcessing,
  startTransitToShop,
  type TransitionCaller,
} from "@/lib/invoiceTransitions";

/**
 * Contextual action panel for an invoice. Renders different buttons based
 * on (caller role, current status). Heavy actions (those that need a form,
 * a picker, or qty input) navigate to a dedicated screen via the supplied
 * callbacks. Lighter ones (the no-input transitions) fire inline.
 */
interface Props {
  invoice: InvoiceDoc;
  // shop
  onSubmitForPickup?: () => void;
  onVerifyPickupToShop?: () => void;
  onRecordPayment?: () => void;
  // pickup
  onVerifyShopToPickup?: () => void;
  onPickPlant?: () => void;
  onPickupReturnFromPlant?: () => void;
  // plant
  onVerifyPickupToPlant?: () => void;
}

export function InvoiceActions({
  invoice,
  onSubmitForPickup,
  onVerifyPickupToShop,
  onRecordPayment,
  onVerifyShopToPickup,
  onPickPlant,
  onPickupReturnFromPlant,
  onVerifyPickupToPlant,
}: Props) {
  const profile = useSession((s) => s.profile);
  if (!profile) return null;

  const role = profile.role;
  const status = invoice.status;

  // ---------- shop ----------
  if (role === "shop") {
    if (status === "CREATED" && onSubmitForPickup) {
      return (
        <Wrap
          title="Next step"
          hint="Pick a pickup boy to take this order out for processing."
          ctaLabel="Submit for pickup"
          icon="bike-fast"
          onPress={onSubmitForPickup}
        />
      );
    }
    if (status === "IN_TRANSIT_TO_SHOP" && onVerifyPickupToShop) {
      return (
        <Wrap
          title="Next step"
          hint="Pickup is on the way back. Count items on arrival."
          ctaLabel="Verify pickup return"
          icon="package-variant-closed"
          onPress={onVerifyPickupToShop}
        />
      );
    }
    // v3 deliver-first: hand clothes to the customer BEFORE collecting
    // payment. Selling on credit (udhaar) is allowed.
    if (status === "RECEIVED_AT_SHOP") {
      return (
        <InlineTransition
          title="Next step"
          hint="Kapde customer ko de do. Payment baad mein collect kar sakte ho (udhaar bhi chalega)."
          ctaLabel="Mark delivered"
          icon="hand-coin"
          caller={{ uid: profile.uid, role: "shop", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={markDeliveredToCustomer}
          successMessage="Delivered to customer"
        />
      );
    }
    // Back-compat: invoices already settled under the old pay-first flow.
    if (status === "PAYMENT_SETTLED") {
      return (
        <InlineTransition
          title="Next step"
          hint="Hand the order to the customer."
          ctaLabel="Mark delivered"
          icon="hand-coin"
          caller={{ uid: profile.uid, role: "shop", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={markDeliveredToCustomer}
          successMessage="Delivered to customer"
        />
      );
    }
    if (status === "DELIVERED_TO_CUSTOMER") {
      const remaining = Math.max(0, invoice.totalAmount - invoice.amountPaid);
      const settled = invoice.paymentStatus === "settled";
      return (
        <>
          {!settled && onRecordPayment ? (
            <Wrap
              title={
                invoice.paymentStatus === "partial"
                  ? "Baaki payment collect karo"
                  : "Payment collect karo"
              }
              hint={`Customer ko kapde mil gaye. Abhi ${formatINR(remaining)} baaki hai.`}
              ctaLabel="Record payment"
              icon="cash-multiple"
              onPress={onRecordPayment}
            />
          ) : null}
          <InlineTransition
            title="Wrap up"
            hint={
              settled
                ? "Poora payment ho gaya. Invoice band karo."
                : "Invoice band karo. Udhaar baaki ho to bhi band kar sakte ho."
            }
            ctaLabel="Close invoice"
            icon="check-circle"
            caller={{ uid: profile.uid, role: "shop", name: profile.name }}
            invoiceId={invoice.invoiceId}
            fire={closeInvoice}
            successMessage="Invoice closed"
            confirm={
              settled
                ? undefined
                : {
                    title: "Udhaar ke saath close karein?",
                    message: `${formatINR(remaining)} abhi baaki hai. Close karne ke baad is invoice par payment record nahi hoga. Aage badhein?`,
                  }
            }
          />
        </>
      );
    }
  }

  // ---------- pickup ----------
  if (role === "pickup") {
    if (status === "AWAITING_PICKUP" && onVerifyShopToPickup) {
      return (
        <Wrap
          title="Next step"
          hint="Count items at the shop, then confirm pickup."
          ctaLabel="Verify shop handover"
          icon="package-variant"
          onPress={onVerifyShopToPickup}
        />
      );
    }
    if (status === "RECEIVED_FROM_SHOP" && onPickPlant) {
      return (
        <Wrap
          title="Next step"
          hint="Pick the destination plant and start transit."
          ctaLabel="Send to plant"
          icon="factory"
          onPress={onPickPlant}
        />
      );
    }
    if (status === "DISPATCHED_FROM_PLANT" && onPickupReturnFromPlant) {
      return (
        <Wrap
          title="Next step"
          hint="Count items received from the plant before transit back to the shop."
          ctaLabel="Verify plant return"
          icon="package-variant-closed"
          onPress={onPickupReturnFromPlant}
        />
      );
    }
    if (status === "RECEIVED_FROM_PLANT") {
      return (
        <InlineTransition
          title="Next step"
          hint="Confirm you're heading back to the shop with the order."
          ctaLabel="Start transit to shop"
          icon="truck-fast"
          caller={{ uid: profile.uid, role: "pickup", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={startTransitToShop}
          successMessage="On the way to the shop"
        />
      );
    }
  }

  // ---------- plant ----------
  if (role === "plant") {
    if (status === "IN_TRANSIT_TO_PLANT" && onVerifyPickupToPlant) {
      return (
        <Wrap
          title="Next step"
          hint="Count items received from the pickup boy."
          ctaLabel="Verify pickup handover"
          icon="package-variant"
          onPress={onVerifyPickupToPlant}
        />
      );
    }
    if (status === "RECEIVED_AT_PLANT") {
      return (
        <InlineTransition
          title="Next step"
          hint="Begin processing this order."
          ctaLabel="Start processing"
          icon="washing-machine"
          caller={{ uid: profile.uid, role: "plant", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={startProcessing}
          successMessage="Processing started"
        />
      );
    }
    if (status === "PROCESSING") {
      return (
        <InlineTransition
          title="Next step"
          hint="Mark the order ready for dispatch back to the shop."
          ctaLabel="Mark ready"
          icon="check-bold"
          caller={{ uid: profile.uid, role: "plant", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={markReady}
          successMessage="Marked ready"
        />
      );
    }
    if (status === "READY") {
      return (
        <InlineTransition
          title="Next step"
          hint="Dispatch the order to the pickup boy for return."
          ctaLabel="Dispatch from plant"
          icon="truck-delivery"
          caller={{ uid: profile.uid, role: "plant", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={dispatchFromPlant}
          successMessage="Dispatched from plant"
        />
      );
    }
  }

  // ---------- admin cancel (CREATED or AWAITING_PICKUP only) ----------
  if (role === "admin" && (status === "CREATED" || status === "AWAITING_PICKUP")) {
    return (
      <AdminCancelPanel
        caller={{ uid: profile.uid, role: "admin", name: profile.name }}
        invoiceId={invoice.invoiceId}
        invoiceNumber={invoice.invoiceNumber}
      />
    );
  }

  // Terminal / no-action states fall through.
  return null;
}

// ---------- internal building blocks ----------

interface WrapProps {
  title: string;
  hint: string;
  ctaLabel: string;
  icon: string;
  onPress: () => void;
}

function Wrap({ title, hint, ctaLabel, icon, onPress }: WrapProps) {
  return (
    <Card>
      <Card.Title title={title} />
      <Card.Content style={{ gap: 8 }}>
        <Text variant="bodySmall" style={styles.muted}>
          {hint}
        </Text>
        <Button mode="contained" icon={icon} onPress={onPress}>
          {ctaLabel}
        </Button>
      </Card.Content>
    </Card>
  );
}

interface InlineTransitionProps {
  title: string;
  hint: string;
  ctaLabel: string;
  icon: string;
  caller: TransitionCaller;
  invoiceId: string;
  fire: (args: { caller: TransitionCaller; invoiceId: string }) => Promise<void>;
  successMessage: string;
  /** When set, an Alert confirm is shown before firing the transition. */
  confirm?: { title: string; message: string };
}

function InlineTransition({
  title,
  hint,
  ctaLabel,
  icon,
  caller,
  invoiceId,
  fire,
  successMessage,
  confirm,
}: InlineTransitionProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const doFire = async () => {
    setBusy(true);
    setError(null);
    try {
      await fire({ caller, invoiceId });
      setSuccess(successMessage);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onPress = () => {
    if (confirm) {
      Alert.alert(confirm.title, confirm.message, [
        { text: "Wapas jao", style: "cancel" },
        { text: "Haan, close karo", style: "destructive", onPress: () => void doFire() },
      ]);
    } else {
      void doFire();
    }
  };

  return (
    <Card>
      <Card.Title title={title} />
      <Card.Content style={{ gap: 8 }}>
        <Text variant="bodySmall" style={styles.muted}>
          {hint}
        </Text>
        <Button
          mode="contained"
          icon={icon}
          onPress={onPress}
          loading={busy}
          disabled={busy}
        >
          {ctaLabel}
        </Button>
        {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        <Snackbar
          visible={!!success}
          onDismiss={() => setSuccess(null)}
          duration={2000}
        >
          {success ?? ""}
        </Snackbar>
      </Card.Content>
    </Card>
  );
}

// ---------- Admin Cancel panel ----------

interface AdminCancelPanelProps {
  caller: TransitionCaller;
  invoiceId: string;
  invoiceNumber: string;
}

function AdminCancelPanel({ caller, invoiceId, invoiceNumber }: AdminCancelPanelProps) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onCancel = () => {
    Alert.alert(
      "Bill Cancel karein?",
      `Invoice ${invoiceNumber} permanently cancel ho jayega. Yeh action undo nahi hogi.`,
      [
        { text: "Wapas jao", style: "cancel" },
        {
          text: "Haan, Cancel karo",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            setError(null);
            try {
              await cancelInvoice({
                caller,
                invoiceId,
                reason: reason.trim() || undefined,
              });
              setSuccess("Invoice cancel ho gaya");
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Card style={styles.cancelCard}>
      <Card.Title title="Admin: Bill Cancel" titleStyle={styles.cancelTitle} />
      <Card.Content style={{ gap: 10 }}>
        <Text variant="bodySmall" style={styles.muted}>
          Galati se bana bill sirf CREATED ya AWAITING_PICKUP state mein cancel ho sakta hai. Yeh action permanent hai.
        </Text>
        <TextInput
          label="Cancel reason (optional)"
          value={reason}
          onChangeText={setReason}
          mode="outlined"
          multiline
          disabled={busy}
          style={styles.reasonInput}
        />
        <Button
          mode="outlined"
          icon="cancel"
          textColor="#c0392b"
          style={styles.cancelBtn}
          onPress={onCancel}
          loading={busy}
          disabled={busy}
        >
          Invoice Cancel karo
        </Button>
        {error ? <HelperText type="error" visible>{error}</HelperText> : null}
        <Snackbar visible={!!success} onDismiss={() => setSuccess(null)} duration={3000}>
          {success ?? ""}
        </Snackbar>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  muted: { opacity: 0.75 },
  cancelCard: { borderColor: "#e74c3c", borderWidth: 1 },
  cancelTitle: { color: "#c0392b" },
  cancelBtn: { borderColor: "#c0392b" },
  reasonInput: { backgroundColor: "transparent" },
});
