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
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import { InvoiceDocSchema, type InvoiceDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import { verifyHandoverPickupToShop } from "@/lib/invoiceTransitions";
import { formatINR } from "@/lib/money";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "VerifyPickupToShop">;
type Rt = RouteProp<ShopStackParamList, "VerifyPickupToShop">;

export function VerifyPickupToShopScreen() {
  const nav = useNavigation<Nav>();
  const { params } = useRoute<Rt>();
  const profile = useSession((s) => s.profile);

  const [invoice, setInvoice] = useState<InvoiceDoc | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [receivedQty, setReceivedQty] = useState("");
  const [notes, setNotes] = useState("");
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

  const expectedQty = useMemo(
    () => invoice?.items.reduce((s, it) => s + it.qty, 0) ?? 0,
    [invoice]
  );

  const receivedNumber = Number(receivedQty);
  const validReceived =
    Number.isFinite(receivedNumber) && receivedNumber >= 0;
  const mismatch = validReceived && receivedNumber !== expectedQty;

  const onConfirm = async () => {
    if (!profile || !invoice) return;
    if (profile.role !== "shop") {
      setSubmitErr("Only shop owners can verify the pickup return.");
      return;
    }
    if (!validReceived) {
      setSubmitErr("Enter a valid received quantity.");
      return;
    }
    setSubmitting(true);
    setSubmitErr(null);
    try {
      await verifyHandoverPickupToShop({
        caller: { uid: profile.uid, role: "shop", name: profile.name },
        invoiceId: invoice.invoiceId,
        expectedQty,
        receivedQty: receivedNumber,
        notes: notes.trim() || undefined,
      });
      setSuccess("Return handover recorded");
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setSubmitErr(e instanceof Error ? e.message : String(e));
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

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title title="Verify pickup return" subtitle={invoice.invoiceNumber} />
          <Card.Content>
            <Text variant="bodySmall" style={styles.muted}>
              Count items returned by the pickup boy. After this you can
              collect payment from the customer.
            </Text>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Items" />
          <Card.Content style={{ gap: 4 }}>
            {invoice.items.map((it, i) => (
              <View key={i} style={styles.itemRow}>
                <Text style={{ flex: 1 }}>{it.name}</Text>
                <Text>{it.qty}</Text>
              </View>
            ))}
            <View style={[styles.itemRow, styles.totalRow]}>
              <Text style={{ flex: 1, fontWeight: "700" }}>Expected</Text>
              <Text style={{ fontWeight: "700" }}>{expectedQty}</Text>
            </View>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Cash settlement"
            subtitle="Pickup-boy ko platform ka hissa cash dein, aapki commission apne paas rakhein."
          />
          <Card.Content style={{ gap: 6 }}>
            <View style={styles.kvRow}>
              <Text style={styles.kvLabel}>Invoice total</Text>
              <Text style={styles.kvValue}>{formatINR(invoice.totalAmount)}</Text>
            </View>
            <View style={styles.kvRow}>
              <Text style={styles.kvLabel}>Aapki commission (apne paas rakhein)</Text>
              <Text style={[styles.kvValue, styles.commission]}>
                − {formatINR(invoice.commissionAmount)}
              </Text>
            </View>
            <View style={[styles.kvRow, styles.payRow]}>
              <Text style={[styles.kvLabel, styles.payLabel]}>
                Pickup-boy ko cash dein
              </Text>
              <Text style={[styles.kvValue, styles.payValue]}>
                {formatINR(invoice.netPayable)}
              </Text>
            </View>
            <Button
              mode="contained-tonal"
              icon="cash-fast"
              onPress={() => nav.navigate("HandoverToPickup")}
              style={{ marginTop: 8 }}
            >
              Cash hand over record karein
            </Button>
            <Text variant="bodySmall" style={styles.muted}>
              Items verify ke baad "Hand cash to pickup" screen me yeh invoice
              dikhega — wahaan select karke amount confirm karein.
            </Text>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Received" />
          <Card.Content style={{ gap: 8 }}>
            <TextInput
              label="Quantity received"
              value={receivedQty}
              onChangeText={(v) => setReceivedQty(v.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              mode="outlined"
              disabled={submitting}
            />
            {mismatch ? (
              <HelperText type="error" visible>
                Mismatch: expected {expectedQty}, got {receivedNumber}. Add a
                note below; admin will see this in the audit trail.
              </HelperText>
            ) : null}
            <TextInput
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              multiline
              mode="outlined"
              disabled={submitting}
            />
          </Card.Content>
        </Card>

        {submitErr ? (
          <HelperText type="error" visible>
            {submitErr}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          onPress={onConfirm}
          loading={submitting}
          disabled={submitting || !validReceived}
        >
          Confirm return
        </Button>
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  itemRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  totalRow: { borderTopWidth: 1, borderTopColor: "#0001", marginTop: 4, paddingTop: 8 },
  muted: { opacity: 0.7 },
  kvRow: { flexDirection: "row", alignItems: "center", paddingVertical: 4 },
  kvLabel: { flex: 1, opacity: 0.85 },
  kvValue: { fontWeight: "600" },
  commission: { color: "#0d7d4e" },
  payRow: {
    borderTopWidth: 1,
    borderTopColor: "#0001",
    marginTop: 4,
    paddingTop: 8,
  },
  payLabel: { fontWeight: "700" },
  payValue: { fontWeight: "800", color: "#B23A78", fontSize: 16 },
});
