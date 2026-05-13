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
  Divider,
  HelperText,
  IconButton,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import { z } from "zod";
import {
  CreateInvoiceInputSchema,
  ShopDocSchema,
  type ShopDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { createInvoice } from "@/lib/createInvoice";
import { previewInvoice, formatINR } from "@/lib/money";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "CreateInvoice">;

interface DraftItem {
  itemType: string;
  name: string;
  qty: string;
  rate: string;
}

const emptyItem = (): DraftItem => ({ itemType: "", name: "", qty: "", rate: "" });

export function CreateInvoiceScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);

  const [shop, setShop] = useState<ShopDoc | null>(null);
  const [shopErr, setShopErr] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [specialNotes, setSpecialNotes] = useState("");
  const [items, setItems] = useState<DraftItem[]>([emptyItem()]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile?.shopId) {
      setShopErr("Your account is missing a shopId. Ask an admin to fix this.");
      return;
    }
    const unsub = firestore()
      .doc(`shops/${profile.shopId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setShopErr(`Shop ${profile.shopId} not found. Ask an admin to create it.`);
            setShop(null);
            return;
          }
          const parsed = ShopDocSchema.safeParse(snap.data());
          if (!parsed.success) {
            setShopErr("Shop document is malformed. Ask an admin to review it.");
            setShop(null);
            return;
          }
          setShop(parsed.data);
          setShopErr(null);
        },
        (e) => setShopErr(e.message)
      );
    return unsub;
  }, [profile?.shopId]);

  const numericItems = useMemo(
    () =>
      items
        .map((i) => ({
          itemType: i.itemType.trim(),
          name: i.name.trim(),
          qty: Number(i.qty),
          rate: Number(i.rate),
        }))
        .filter(
          (i) =>
            i.itemType !== "" &&
            i.name !== "" &&
            Number.isFinite(i.qty) &&
            i.qty > 0 &&
            Number.isFinite(i.rate) &&
            i.rate >= 0
        ),
    [items]
  );

  const preview = useMemo(() => {
    if (!shop || numericItems.length === 0) return null;
    return previewInvoice(shop, numericItems);
  }, [shop, numericItems]);

  const updateItem = (idx: number, patch: Partial<DraftItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addRow = () => setItems((prev) => [...prev, emptyItem()]);
  const removeRow = (idx: number) =>
    setItems((prev) => prev.length === 1 ? prev : prev.filter((_, i) => i !== idx));

  const onSubmit = async () => {
    if (!profile || !shop) return;
    if (profile.role !== "shop") {
      setServerError("Only shop owners can create invoices.");
      return;
    }

    const payload = {
      shopId: shop.shopId,
      customer: {
        name: customerName,
        phone: customerPhone,
        ...(customerAddress.trim() ? { address: customerAddress.trim() } : {}),
      },
      items: numericItems,
      ...(specialNotes.trim() ? { specialNotes: specialNotes.trim() } : {}),
    };

    const parsed = CreateInvoiceInputSchema.safeParse(payload);
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (!e[key]) e[key] = issue.message;
      }
      setErrors(e);
      return;
    }

    setErrors({});
    setServerError(null);
    setSubmitting(true);
    try {
      const result = await createInvoice({
        caller: { uid: profile.uid, role: "shop", name: profile.name },
        input: parsed.data,
      });
      setSuccess(`Created ${result.invoiceNumber}`);
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setServerError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (shopErr) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{shopErr}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (!shop) {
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
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <Card>
          <Card.Title title={shop.name} subtitle={`Code: ${shop.code}`} />
          <Card.Content style={{ gap: 12 }}>
            <Text variant="titleMedium">Customer</Text>
            <TextInput
              label="Name"
              value={customerName}
              onChangeText={setCustomerName}
              mode="outlined"
              error={!!errors["customer.name"]}
              disabled={submitting}
            />
            {errors["customer.name"] ? (
              <HelperText type="error">{errors["customer.name"]}</HelperText>
            ) : null}
            <TextInput
              label="Phone"
              value={customerPhone}
              onChangeText={setCustomerPhone}
              keyboardType="phone-pad"
              mode="outlined"
              error={!!errors["customer.phone"]}
              disabled={submitting}
            />
            {errors["customer.phone"] ? (
              <HelperText type="error">{errors["customer.phone"]}</HelperText>
            ) : null}
            <TextInput
              label="Address (optional)"
              value={customerAddress}
              onChangeText={setCustomerAddress}
              multiline
              mode="outlined"
              disabled={submitting}
            />
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Line items" />
          <Card.Content style={{ gap: 12 }}>
            {items.map((it, idx) => (
              <View key={idx} style={styles.itemBlock}>
                <View style={styles.itemHeader}>
                  <Text variant="labelLarge">Item {idx + 1}</Text>
                  <IconButton
                    icon="delete-outline"
                    size={20}
                    disabled={items.length === 1 || submitting}
                    onPress={() => removeRow(idx)}
                  />
                </View>
                <TextInput
                  label="Item type (e.g. shirt, pants)"
                  value={it.itemType}
                  onChangeText={(v) => updateItem(idx, { itemType: v })}
                  autoCapitalize="none"
                  mode="outlined"
                  dense
                  disabled={submitting}
                />
                <TextInput
                  label="Display name"
                  value={it.name}
                  onChangeText={(v) => updateItem(idx, { name: v })}
                  mode="outlined"
                  dense
                  disabled={submitting}
                />
                <View style={styles.row}>
                  <TextInput
                    label="Qty"
                    value={it.qty}
                    onChangeText={(v) => updateItem(idx, { qty: v.replace(/[^0-9]/g, "") })}
                    keyboardType="number-pad"
                    style={styles.flex1}
                    mode="outlined"
                    dense
                    disabled={submitting}
                  />
                  <TextInput
                    label="Rate"
                    value={it.rate}
                    onChangeText={(v) => updateItem(idx, { rate: v.replace(/[^0-9.]/g, "") })}
                    keyboardType="decimal-pad"
                    style={styles.flex1}
                    mode="outlined"
                    dense
                    disabled={submitting}
                  />
                </View>
              </View>
            ))}
            <Button
              icon="plus"
              mode="outlined"
              onPress={addRow}
              disabled={submitting}
            >
              Add item
            </Button>
            {errors.items ? (
              <HelperText type="error">{errors.items}</HelperText>
            ) : null}
          </Card.Content>
        </Card>

        {preview ? (
          <Card>
            <Card.Title title="Totals" />
            <Card.Content style={{ gap: 6 }}>
              {preview.lines.map((l, i) => (
                <View key={i} style={styles.totalRow}>
                  <Text style={{ flex: 1 }}>
                    {l.qty} × {l.itemType} @ {formatINR(l.rate)}
                  </Text>
                  <Text>{formatINR(l.amount)}</Text>
                </View>
              ))}
              <Divider style={{ marginVertical: 8 }} />
              <Row label="Total" value={formatINR(preview.totalAmount)} />
              <Row label="Commission" value={`− ${formatINR(preview.commissionAmount)}`} />
              <Row label="Net payable" value={formatINR(preview.netPayable)} bold />
            </Card.Content>
          </Card>
        ) : null}

        <Card>
          <Card.Content>
            <TextInput
              label="Special notes (optional)"
              value={specialNotes}
              onChangeText={setSpecialNotes}
              multiline
              mode="outlined"
              disabled={submitting}
            />
          </Card.Content>
        </Card>

        {serverError ? (
          <HelperText type="error" visible>
            {serverError}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          onPress={onSubmit}
          loading={submitting}
          disabled={submitting || numericItems.length === 0}
        >
          Create invoice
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

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={{ flex: 1, fontWeight: bold ? "700" : undefined }}>{label}</Text>
      <Text style={{ fontWeight: bold ? "700" : undefined }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flex1: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  itemBlock: { gap: 8 },
  itemHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", gap: 8 },
  totalRow: { flexDirection: "row", justifyContent: "space-between" },
});
