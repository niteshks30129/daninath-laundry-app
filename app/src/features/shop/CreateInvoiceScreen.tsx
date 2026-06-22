import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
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
  Switch,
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
  RATE_CARD_CATEGORIES,
  ShopDocSchema,
  computeGstBreakup,
  findRateCardItem,
  type GstRate,
  type LaundryService,
  type RateCardCategory,
  type RateCardItem,
  type ShopDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { useRateCard } from "@/store/rateCard";
import { createInvoice } from "@/lib/createInvoice";
import { previewInvoice, formatINR } from "@/lib/money";
import { useOrgProfile } from "@/store/orgProfile";
import {
  listRecentCustomers,
  saveCustomer,
  searchCustomers,
  type SaveCustomerInput,
} from "@/lib/customerService";
import type { CustomerDoc } from "@laundry/shared";
import type { ShopStackParamList } from "@/navigation/ShopStack";

const GST_RATES: ReadonlyArray<GstRate> = [0, 5, 12, 18, 28];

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
  const catalog = useRateCard((s) => s.items);

  const [shop, setShop] = useState<ShopDoc | null>(null);
  const [shopErr, setShopErr] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [specialNotes, setSpecialNotes] = useState("");
  const [items, setItems] = useState<DraftItem[]>([emptyItem()]);

  // GST tax-invoice form (Module 4). Off by default; corporate customers
  // toggle this on and supply their GSTIN + state code.
  const orgProfile = useOrgProfile((s) => s.profile);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [customerGstin, setCustomerGstin] = useState("");
  const [customerStateCode, setCustomerStateCode] = useState("");
  const [hsn, setHsn] = useState(orgProfile.hsnDefault);
  const [gstRate, setGstRate] = useState<GstRate>(18);

  const [pickerOpenFor, setPickerOpenFor] = useState<number | null>(null);

  // ---------- saved-customer picker ----------
  const [custPickerOpen, setCustPickerOpen] = useState(false);
  const [savedCustomerName, setSavedCustomerName] = useState<string | null>(null); // name of selected saved customer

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
            const details = parsed.error.issues
              .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
              .join("; ");
            setShopErr(
              `Shop document is malformed. Ask an admin to review it.\n\nDetails: ${details}`
            );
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

  /** Auto-fill form when a saved customer is selected from the picker. */
  const onSelectSavedCustomer = useCallback((c: CustomerDoc) => {
    setCustomerName(c.name);
    setCustomerPhone(c.phone);
    setCustomerAddress(c.address ?? "");
    setSavedCustomerName(c.name);
    setCustPickerOpen(false);
  }, []);

  /** After creating an invoice for a NEW customer, offer to save them. */
  const offerSaveCustomer = useCallback((shopId: string, uid: string) => {
    const name = customerName.trim();
    const phone = customerPhone.trim();
    if (!name || !phone || savedCustomerName) return; // already saved or fields empty
    Alert.alert(
      "Customer save karein?",
      `"${name}" ko apni customer list mein save karein taki agli baar jaldi select kar sakein?`,
      [
        { text: "Nahi", style: "cancel" },
        {
          text: "Haan, Save karo",
          onPress: async () => {
            try {
              await saveCustomer({
                name,
                phone,
                address: customerAddress.trim() || undefined,
                shopId,
                callerUid: uid,
              } as SaveCustomerInput);
            } catch {
              // best-effort — don't block the user if saving fails
            }
          },
        },
      ]
    );
  }, [customerName, customerPhone, customerAddress, savedCustomerName]);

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
      ...(gstEnabled
        ? {
            gst: {
              customerGstin: customerGstin.trim().toUpperCase(),
              customerStateCode: customerStateCode.trim(),
              hsn: hsn.trim(),
              rate: gstRate,
            },
          }
        : {}),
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
      offerSaveCustomer(shop.shopId, profile.uid);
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
            {/* Customer section header with saved-contacts picker button */}
            <View style={styles.custHeader}>
              <Text variant="titleMedium" style={styles.flex1}>Customer</Text>
              <Button
                compact
                mode="outlined"
                icon="account-search"
                onPress={() => setCustPickerOpen(true)}
                disabled={submitting}
              >
                Saved contacts
              </Button>
            </View>
            {savedCustomerName ? (
              <Chip
                icon="account-check"
                onClose={() => setSavedCustomerName(null)}
                compact
              >
                {savedCustomerName}
              </Chip>
            ) : null}
            <TextInput
              label="Name"
              value={customerName}
              onChangeText={(v) => { setCustomerName(v); setSavedCustomerName(null); }}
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
              onChangeText={(v) => { setCustomerPhone(v); setSavedCustomerName(null); }}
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
              const entry = it.itemType
                ? findRateCardItem(it.itemType, catalog)
                : undefined;
              const rate =
                entry && it.service ? entry[it.service] ?? null : null;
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
                    mode={entry ? "outlined" : "contained-tonal"}
                    icon="tag-outline"
                    onPress={() => setPickerOpenFor(idx)}
                    disabled={submitting}
                    contentStyle={styles.pickButtonContent}
                  >
                    {entry
                      ? `${entry.name} · ${entry.unit}`
                      : "Pick item from rate card"}
                  </Button>
                  {entry ? (
                    <View style={styles.chips}>
                      {SERVICE_ORDER.map((s) => {
                        const offered = entry[s] != null;
                        return (
                          <Chip
                            key={s}
                            compact
                            selected={it.service === s}
                            disabled={!offered || submitting}
                            onPress={() => updateItem(idx, { service: s })}
                          >
                            {SERVICE_SHORT[s]}
                            {offered ? ` · ${formatINR(entry[s] as number)}` : ""}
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
                      disabled={submitting || !entry}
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
          <Card.Title
            title="GST tax invoice"
            subtitle="Corporate / B2B billing — leave off for retail customers."
          />
          <Card.Content style={{ gap: 12 }}>
            <View style={styles.toggleRow}>
              <Switch
                value={gstEnabled}
                onValueChange={setGstEnabled}
                disabled={submitting}
              />
              <Text style={{ flex: 1 }}>Generate as GST tax invoice</Text>
            </View>
            {gstEnabled ? (
              <>
                <TextInput
                  label="Customer GSTIN"
                  value={customerGstin}
                  onChangeText={(v) => setCustomerGstin(v.toUpperCase())}
                  autoCapitalize="characters"
                  mode="outlined"
                  error={!!errors["gst.customerGstin"]}
                  disabled={submitting}
                />
                {errors["gst.customerGstin"] ? (
                  <HelperText type="error">
                    {errors["gst.customerGstin"]}
                  </HelperText>
                ) : null}
                <TextInput
                  label="Customer state code (e.g. 27 = MH)"
                  value={customerStateCode}
                  onChangeText={(v) =>
                    setCustomerStateCode(v.replace(/[^0-9]/g, "").slice(0, 2))
                  }
                  keyboardType="number-pad"
                  mode="outlined"
                  error={!!errors["gst.customerStateCode"]}
                  disabled={submitting}
                />
                {errors["gst.customerStateCode"] ? (
                  <HelperText type="error">
                    {errors["gst.customerStateCode"]}
                  </HelperText>
                ) : null}
                <TextInput
                  label="HSN / SAC code"
                  value={hsn}
                  onChangeText={setHsn}
                  keyboardType="number-pad"
                  mode="outlined"
                  error={!!errors["gst.hsn"]}
                  disabled={submitting}
                />
                {errors["gst.hsn"] ? (
                  <HelperText type="error">{errors["gst.hsn"]}</HelperText>
                ) : null}
                <Text variant="bodySmall" style={styles.muted}>
                  GST rate
                </Text>
                <View style={styles.chips}>
                  {GST_RATES.map((r) => (
                    <Chip
                      key={r}
                      selected={gstRate === r}
                      onPress={() => setGstRate(r)}
                      disabled={submitting}
                      compact
                    >
                      {r}%
                    </Chip>
                  ))}
                </View>
                {preview && customerStateCode.length === 2 ? (
                  <GstPreview
                    subTotal={preview.totalAmount}
                    rate={gstRate}
                    intraState={customerStateCode === orgProfile.stateCode}
                  />
                ) : (
                  <HelperText type="info" visible>
                    Tax breakup preview appears jaise hi items + state code valid honge.
                  </HelperText>
                )}
              </>
            ) : null}
          </Card.Content>
        </Card>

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

      <CustomerPickerModal
        open={custPickerOpen}
        onDismiss={() => setCustPickerOpen(false)}
        onSelect={onSelectSavedCustomer}
        shopId={shop.shopId}
      />

      <CatalogPickerModal
        open={pickerOpenFor !== null}
        onDismiss={() => setPickerOpenFor(null)}
        onPick={(item) => pickerOpenFor !== null && pickCatalogRow(pickerOpenFor, item)}
        catalog={catalog}
      />
    </KeyboardAvoidingView>
  );
}

/* -------------------------------------------------------------------------- */
/* Customer picker modal                                                       */
/* -------------------------------------------------------------------------- */

interface CustomerPickerProps {
  open: boolean;
  onDismiss: () => void;
  onSelect: (c: CustomerDoc) => void;
  shopId: string;
}

function CustomerPickerModal({ open, onDismiss, onSelect, shopId }: CustomerPickerProps) {
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<CustomerDoc[]>([]);
  const [loading, setLoading] = useState(false);

  // Load recent customers when the modal opens.
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    listRecentCustomers(shopId)
      .then(setCustomers)
      .catch((e) => console.warn("[customers] listRecent failed:", e))
      .finally(() => setLoading(false));
  }, [open, shopId]);

  // Search as the user types (debounce-lite: fire on every change).
  useEffect(() => {
    if (!open) return;
    if (!query.trim()) {
      listRecentCustomers(shopId)
        .then(setCustomers)
        .catch((e) => console.warn("[customers] listRecent failed:", e));
      return;
    }
    setLoading(true);
    searchCustomers(shopId, query)
      .then(setCustomers)
      .catch((e) => console.warn("[customers] search failed:", e))
      .finally(() => setLoading(false));
  }, [query, open, shopId]);

  return (
    <Portal>
      <Modal
        visible={open}
        onDismiss={onDismiss}
        contentContainerStyle={styles.modal}
      >
        <Text variant="titleMedium" style={{ marginBottom: 8 }}>
          Saved Contacts
        </Text>
        <Searchbar
          placeholder="Name ya phone se search karein"
          value={query}
          onChangeText={setQuery}
          style={{ marginBottom: 8 }}
        />
        {loading ? (
          <ActivityIndicator style={{ marginVertical: 24 }} />
        ) : customers.length === 0 ? (
          <Text style={{ marginTop: 16, opacity: 0.6 }}>
            {query.trim() ? "Koi customer nahi mila." : "Abhi tak koi customer save nahi kiya."}
          </Text>
        ) : (
          <ScrollView style={styles.pickerScroll} keyboardShouldPersistTaps="handled">
            {customers.map((c) => (
              <TouchableRipple
                key={c.customerId}
                onPress={() => onSelect(c)}
                style={styles.pickRow}
              >
                <View style={styles.pickRowInner}>
                  <Text variant="bodyMedium">{c.name}</Text>
                  <Text variant="bodySmall" style={styles.muted}>
                    {c.phone}
                    {c.address ? ` · ${c.address}` : ""}
                  </Text>
                </View>
              </TouchableRipple>
            ))}
          </ScrollView>
        )}
        <Button mode="text" onPress={onDismiss} style={{ marginTop: 8 }}>
          Cancel
        </Button>
      </Modal>
    </Portal>
  );
}

/* -------------------------------------------------------------------------- */
/* Catalog picker                                                              */
/* -------------------------------------------------------------------------- */

interface PickerProps {
  open: boolean;
  onDismiss: () => void;
  onPick: (item: RateCardItem) => void;
  catalog: ReadonlyArray<RateCardItem>;
}

function CatalogPickerModal({ open, onDismiss, onPick, catalog }: PickerProps) {
  const [filter, setFilter] = useState<RateCardCategory | "All">("All");
  const [query, setQuery] = useState("");

  const filters: ReadonlyArray<RateCardCategory | "All"> = useMemo(
    () => ["All", ...RATE_CARD_CATEGORIES],
    []
  );

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog.filter(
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

interface GstPreviewProps {
  subTotal: number;
  rate: GstRate;
  intraState: boolean;
}

function GstPreview({ subTotal, rate, intraState }: GstPreviewProps) {
  const breakup = useMemo(
    () => computeGstBreakup({ subTotal, rate, intraState }),
    [subTotal, rate, intraState],
  );
  return (
    <View style={styles.gstPreviewBox}>
      <Text variant="bodySmall" style={styles.muted}>
        {intraState ? "Intra-state (CGST + SGST)" : "Inter-state (IGST)"}
      </Text>
      <Row label="Taxable" value={formatINR(breakup.subTotal)} />
      {intraState ? (
        <>
          <Row label={`CGST @ ${rate / 2}%`} value={formatINR(breakup.cgst)} />
          <Row label={`SGST @ ${rate / 2}%`} value={formatINR(breakup.sgst)} />
        </>
      ) : (
        <Row label={`IGST @ ${rate}%`} value={formatINR(breakup.igst)} />
      )}
      <Divider style={{ marginVertical: 4 }} />
      <Row label="Grand total" value={formatINR(breakup.grandTotal)} bold />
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
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  gstPreviewBox: {
    backgroundColor: "#F1F8F4",
    borderRadius: 8,
    padding: 12,
    gap: 4,
  },
  muted: { opacity: 0.65 },
  custHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
});
