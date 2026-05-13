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
import { verifyHandoverPickupToPlant } from "@/lib/invoiceTransitions";
import type { PlantStackParamList } from "@/navigation/PlantStack";

type Nav = NativeStackNavigationProp<PlantStackParamList, "VerifyPickupToPlant">;
type Rt = RouteProp<PlantStackParamList, "VerifyPickupToPlant">;

export function VerifyPickupToPlantScreen() {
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
    if (profile.role !== "plant") {
      setSubmitErr("Only plant users can verify the pickup handover.");
      return;
    }
    if (!validReceived) {
      setSubmitErr("Enter a valid received quantity.");
      return;
    }
    setSubmitting(true);
    setSubmitErr(null);
    try {
      await verifyHandoverPickupToPlant({
        caller: { uid: profile.uid, role: "plant", name: profile.name },
        invoiceId: invoice.invoiceId,
        expectedQty,
        receivedQty: receivedNumber,
        notes: notes.trim() || undefined,
      });
      setSuccess("Pickup handover recorded");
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
          <Card.Title title="Verify pickup handover" subtitle={invoice.invoiceNumber} />
          <Card.Content>
            <Text variant="bodySmall" style={styles.muted}>
              Count items received from the pickup boy. Mark the mismatch flag
              if totals don't match — admin will see it in the audit trail.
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
          Confirm receipt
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
});
