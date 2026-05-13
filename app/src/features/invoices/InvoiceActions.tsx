import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { Button, Card, HelperText, Snackbar, Text } from "react-native-paper";
import type { InvoiceDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import {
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
    if (status === "RECEIVED_AT_SHOP" && onRecordPayment) {
      return (
        <Wrap
          title={
            invoice.paymentStatus === "partial"
              ? "Continue collecting"
              : "Collect payment"
          }
          hint={
            invoice.paymentStatus === "partial"
              ? "Partial payment recorded. Collect the balance to settle."
              : "Order is at the shop. Record the customer's payment."
          }
          ctaLabel="Record payment"
          icon="cash-multiple"
          onPress={onRecordPayment}
        />
      );
    }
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
      return (
        <InlineTransition
          title="Wrap up"
          hint="Close the invoice. This is the final step."
          ctaLabel="Close invoice"
          icon="check-circle"
          caller={{ uid: profile.uid, role: "shop", name: profile.name }}
          invoiceId={invoice.invoiceId}
          fire={closeInvoice}
          successMessage="Invoice closed"
        />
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
}: InlineTransitionProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onPress = async () => {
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

const styles = StyleSheet.create({
  muted: { opacity: 0.75 },
});
