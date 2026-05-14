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
  Divider,
  HelperText,
  IconButton,
  Modal,
  Portal,
  Searchbar,
  Snackbar,
  Text,
  TextInput,
  TouchableRipple,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  CreateInvoiceInputSchema,
  LAUNDRY_SERVICE_LABELS,
  RATE_CARD,
  RATE_CARD_CATEGORIES,
  ShopDocSchema,
  findRateCardItem,
  type LaundryService,
  type RateCardCategory,
  type RateCardItem,
  type ShopDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { createInvoice } from "@/lib/createInvoice";
import { previewInvoice, formatINR } from "@/lib/money";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "CreateInvoice">;

interface DraftItem {
  /** catalog key from rateCard.ts; "" until the owner picks one */
  itemType: string;
  /** chosen service; null until owner picks one (or the catalog row only offers one service) */
  service: LaundryService | null;
  /** raw qty string for the TextInput */
  qty: string;
}

const emptyItem = (): DraftItem => ({ itemType: "", service: null, qty: "" });

const SERVICE_ORDER: ReadonlyArray<LaundryService> = [
  "ironingOnly",
  "washingIroning",
  "dryCleaning",
];

const SERVICE_SHORT: Record<LaundryService, string> = {
  ironingOnly: "Iron",
  washingIroning: "Wash + Iron",
  dryCleaning: "Dry Clean",
};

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

  const [pickerOpenFor, setPickerOpenFor] = useState<number | null>(null);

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

  /**
   * Validated, server-ready item list. Drops drafts that aren't fully
   * filled in (no catalog row, no service, qty missing).
   */
  const numericItems = useMemo(
    () =>
      items
        .map((i) => ({
          itemType: i.itemType,
          service: i.service,
          qty: Number(i.qty),
        }))
        .filter(
          (i): i is { itemType: string; service: LaundryService; qty: number } =>
            i.itemType !== "" &&
            i.service !== null &&
            Number.isFinite(i.qty) &&
            i.qty > 0
        ),
    [items]
  );

  const preview = useMemo(() => {
    if (!shop || numericItems.length === 0) return null;
    try {
      return previewInvoice(shop, numericItems);
    } catch {
      return null;
    }
  }, [shop, numericItems]);

  const updateItem = (idx: number, patch: Partial<DraftItem>) =>
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));

  const addRow = () => setItems((prev) => [...prev, emptyItem()]);

  const removeRow = (idx: number) =>
    setItems((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== idx)));

  /**
   * When the owner picks a catalog row, default the service to whichever
   * one the row offers (cheapest first by SERVICE_ORDER) so a single tap
   * is enough for items that only have one service.
   */
  const pickCatalogRow = (rowIdx: number, item: RateCardItem) => {
    const firstOffered =
      SERVICE_ORDER.find((s) => item[s] != null) ?? null;
    updateItem(rowIdx, { itemType: item.itemType, service: firstOffered });
    setPickerOpenFor(null);
  };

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
          <Card.Title
            title="Items"
            subtitle="Pick from the rate card. Rates are fixed."
          />
          <Card.Content style={{ gap: 12 }}>
            {items.map((it, idx) => {
              const catalog = it.itemType ? findRateCardItem(it.itemType) : undefined;
              const rate =
                catalog && it.service ? catalog[it.service] ?? null : null;
              const qtyNum = Number(it.qty);
              const lineAmount =
                rate != null && Number.isFinite(qtyNum) && qtyNum > 0
                  ? rate * qtyNum
                  : null;
              return (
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
                  <Button
                    mode={catalog ? "outlined" : "contained-tonal"}
                    icon="tag-outline"
                    onPress={() => setPickerOpenFor(idx)}
                    disabled={submitting}
                    contentStyle={styles.pickButtonContent}
                  >
                    {catalog
                      ? `${catalog.name} · ${catalog.unit}`
                      : "Pick item from rate card"}
                  </Button>
                  {catalog ? (
                    <View style={styles.chips}>
                      {SERVICE_ORDER.map((s) => {
                        const offered = catalog[s] != null;
                        return (
                          <Chip
                            key={s}
                            compact
                            selected={it.service === s}
                            disabled={!offered || submitting}
                            onPress={() => updateItem(idx, { service: s })}
                          >
                            {SERVICE_SHORT[s]}
                            {offered ? ` · ${formatINR(catalog[s] as number)}` : ""}
                          </Chip>
                        );
                      })}
                    </View>
                  ) : null}
                  <View style={styles.row}>
                    <TextInput
                      label="Qty"
                      value={it.qty}
                      onChangeText={(v) =>
                        updateItem(idx, { qty: v.replace(/[^0-9]/g, "") })
                      }
                      keyboardType="number-pad"
                      style={styles.flex1}
                      mode="outlined"
                      dense
                      disabled={submitting || !catalog}
                    />
                    <View style={[styles.flex1, styles.ratePill]}>
                      <Text variant="labelSmall" style={styles.muted}>
                        Rate
                      </Text>
                      <Text variant="titleSmall">
                        {rate != null ? formatINR(rate) : "—"}
                      </Text>
                    </View>
                  </View>
                  {lineAmount != null ? (
                    <Text variant="bodySmall" style={styles.muted}>
                      Line total: {formatINR(lineAmount)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            <Button icon="plus" mode="outlined" onPress={addRow} disabled={submitting}>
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
                    {l.qty} × {l.name} @ {formatINR(l.rate)}
                  </Text>
                  <Text>{formatINR(l.amount)}</Text>
                </View>
              ))}
              <Divider style={{ marginVertical: 8 }} />
              {/* Customer pays totalAmount (the rate-card price × qty).
                  Commission + Net to shop are internal accounting and
                  never appear in the customer copy. */}
              <Row label="Total (customer pays)" value={formatINR(preview.totalAmount)} bold />
              <Row label="Commission (internal)" value={`− ${formatINR(preview.commissionAmount)}`} />
              <Row label="Net to shop" value={formatINR(preview.netPayable)} />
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

      <CatalogPickerModal
        open={pickerOpenFor !== null}
        onDismiss={() => setPickerOpenFor(null)}
        onPick={(item) => pickerOpenFor !== null && pickCatalogRow(pickerOpenFor, item)}
      />
    </KeyboardAvoidingView>
  );
}

/* -------------------------------------------------------------------------- */
/* Catalog picker                                                              */
/* -------------------------------------------------------------------------- */

interface PickerProps {
  open: boolean;
  onDismiss: () => void;
  onPick: (item: RateCardItem) => void;
}

function CatalogPickerModal({ open, onDismiss, onPick }: PickerProps) {
  const [filter, setFilter] = useState<RateCardCategory | "All">("All");
  const [query, setQuery] = useState("");

  const filters: ReadonlyArray<RateCardCategory | "All"> = useMemo(
    () => ["All", ...RATE_CARD_CATEGORIES],
    []
  );

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return RATE_CARD.filter(
      (it) =>
        (filter === "All" || it.category === filter) &&
        (needle === "" || it.name.toLowerCase().includes(needle))
    );
  }, [filter, query]);

  return (
    <Portal>
      <Modal
        visible={open}
        onDismiss={onDismiss}
        contentContainerStyle={styles.modal}
      >
        <Text variant="titleMedium" style={{ marginBottom: 8 }}>
          Pick item
        </Text>
        <Searchbar
          placeholder="Search item"
          value={query}
          onChangeText={setQuery}
          style={{ marginBottom: 8 }}
        />
        <View style={styles.chips}>
          {filters.map((f) => (
            <Chip
              key={f}
              compact
              selected={filter === f}
              onPress={() => setFilter(f)}
            >
              {f}
            </Chip>
          ))}
        </View>
        <ScrollView style={styles.pickerScroll} keyboardShouldPersistTaps="handled">
          {rows.length === 0 ? (
            <Text style={{ marginTop: 16 }}>No items match.</Text>
          ) : (
            rows.map((it) => (
              // TouchableRipple keeps the ripple feedback while letting us
              // render arbitrary children. react-native-paper's Button does
              // not support multiline content — it stringifies children and
              // we'd just see "..." as truncated labels.
              <TouchableRipple
                key={it.itemType}
                onPress={() => onPick(it)}
                style={styles.pickRow}
              >
                <View style={styles.pickRowInner}>
                  <Text variant="bodyMedium">{it.name}</Text>
                  <Text variant="bodySmall" style={styles.muted}>
                    {it.category} · {it.unit} ·{" "}
                    {SERVICE_ORDER
                      .filter((s) => it[s] != null)
                      .map((s) => `${SERVICE_SHORT[s]} ${formatINR(it[s] as number)}`)
                      .join(" / ")}
                  </Text>
                </View>
              </TouchableRipple>
            ))
          )}
        </ScrollView>
        <Button mode="text" onPress={onDismiss} style={{ marginTop: 8 }}>
          Cancel
        </Button>
        <Text variant="bodySmall" style={[styles.muted, { marginTop: 4 }]}>
          {LAUNDRY_SERVICE_LABELS.ironingOnly} ·{" "}
          {LAUNDRY_SERVICE_LABELS.washingIroning} ·{" "}
          {LAUNDRY_SERVICE_LABELS.dryCleaning}
        </Text>
      </Modal>
    </Portal>
  );
}

/* -------------------------------------------------------------------------- */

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
  row: { flexDirection: "row", gap: 8, alignItems: "center" },
  totalRow: { flexDirection: "row", justifyContent: "space-between" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  ratePill: {
    borderWidth: 1,
    borderRadius: 6,
    borderColor: "rgba(0,0,0,0.2)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: "center",
  },
  pickButtonContent: { justifyContent: "flex-start" },
  modal: {
    margin: 16,
    padding: 16,
    backgroundColor: "white",
    borderRadius: 12,
    maxHeight: "85%",
  },
  pickerScroll: { marginTop: 8, maxHeight: 360 },
  pickRow: { paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "rgba(0,0,0,0.08)" },
  pickRowInner: { gap: 2 },
  muted: { opacity: 0.65 },
});
