import React, { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  IconButton,
  Portal,
  SegmentedButtons,
  Snackbar,
  Switch,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  ALL_SERVICE_CATEGORIES,
  ClientDocSchema,
  CreateQuotationInputSchema,
  QUOTE_UNIT_LABELS,
  SERVICE_PRESETS,
  SERVICE_SHORT_LABEL,
  computeQuoteTotals,
  type ClientDoc,
  type GstRate,
  type QuoteUnit,
  type ServiceCategory,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { useOrgProfile } from "@/store/orgProfile";
import { createQuotation } from "@/lib/createQuotation";
import { formatINR } from "@/lib/money";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "CreateQuotation">;
type Rt = RouteProp<AdminStackParamList, "CreateQuotation">;

interface Draft {
  description: string;
  qty: string;
  rate: string;
  discount: string;
  unit: QuoteUnit;
}

const GST_RATES: ReadonlyArray<GstRate> = [0, 5, 12, 18, 28];
const UNIT_CHOICES: ReadonlyArray<QuoteUnit> = [
  "pcs",
  "kg",
  "hours",
  "days",
  "months",
  "visits",
];

export function CreateQuotationScreen() {
  const nav = useNavigation<Nav>();
  const { params } = useRoute<Rt>();
  const profile = useSession((s) => s.profile);
  const orgProfile = useOrgProfile((s) => s.profile);
  const adminUid = profile?.uid;

  // ---- Category ----
  const [category, setCategory] = useState<ServiceCategory>(
    params?.category ?? "miscellaneous",
  );
  const preset = SERVICE_PRESETS[category];

  // ---- Customer / client ----
  const [clients, setClients] = useState<ClientDoc[]>([]);
  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const [linkedClient, setLinkedClient] = useState<ClientDoc | null>(null);
  // Free-text fields editable in either mode (denormalized onto the doc).
  const [custName, setCustName] = useState("");
  const [custCompany, setCustCompany] = useState("");
  const [custMobile, setCustMobile] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custAddress, setCustAddress] = useState("");
  const [custGstin, setCustGstin] = useState("");
  const [custStateCode, setCustStateCode] = useState("");

  useEffect(() => {
    const unsub = firestore()
      .collection("clients")
      .where("isActive", "==", true)
      .onSnapshot(
        (snap) => {
          const out: ClientDoc[] = [];
          for (const d of snap.docs) {
            const parsed = ClientDocSchema.safeParse(d.data());
            if (parsed.success) out.push(parsed.data);
          }
          out.sort((a, b) => a.name.localeCompare(b.name));
          setClients(out);
        },
        () => setClients([]),
      );
    return unsub;
  }, []);

  // ---- DocType + Items ----
  const [docType, setDocType] = useState<"quotation" | "invoice">("quotation");
  const [items, setItems] = useState<Draft[]>([
    { description: "", qty: "1", rate: "", discount: "", unit: "pcs" },
  ]);
  const [presetPickerOpen, setPresetPickerOpen] = useState(false);

  // ---- GST + Terms + Misc ----
  const [gstOn, setGstOn] = useState(false);
  const [gstRate, setGstRate] = useState<GstRate>(preset.defaultGstRate);
  // Terms reflect the docType + category preset. Re-prefill when admin
  // toggles between Quotation and Invoice OR switches service category,
  // so the right boilerplate appears for the new context.
  const [terms, setTerms] = useState(preset.defaultQuotationTerms);
  const [termsTouched, setTermsTouched] = useState(false);
  useEffect(() => {
    if (termsTouched) return;
    const next =
      docType === "invoice"
        ? preset.defaultInvoiceTerms
        : preset.defaultQuotationTerms;
    setTerms(next);
  }, [docType, category, preset, termsTouched]);
  const [notes, setNotes] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [receivedAmount, setReceivedAmount] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [snack, setSnack] = useState<string | null>(null);

  /* ---- helpers ---- */

  const updateItem = (idx: number, patch: Partial<Draft>) => {
    setItems((cur) => cur.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addItem = () =>
    setItems((cur) => [
      ...cur,
      { description: "", qty: "1", rate: "", discount: "", unit: "pcs" },
    ]);
  const removeItem = (idx: number) =>
    setItems((cur) =>
      cur.length === 1 ? cur : cur.filter((_, i) => i !== idx),
    );

  const addPreset = (p: {
    description: string;
    rate: number;
    qty?: number;
    discount?: number;
  }) => {
    setItems((cur) => [
      ...cur.filter((it) => it.description !== "" || it.rate !== ""),
      {
        description: p.description,
        qty: String(p.qty ?? 1),
        rate: String(p.rate),
        discount: p.discount ? String(p.discount) : "",
        unit: "pcs",
      },
    ]);
    setPresetPickerOpen(false);
  };

  const pickClient = (c: ClientDoc) => {
    setLinkedClient(c);
    setCustName(c.name);
    setCustCompany(c.companyName ?? "");
    setCustMobile(c.mobile);
    setCustEmail(c.email ?? "");
    setCustAddress(c.address ?? "");
    setCustGstin(c.gstin ?? "");
    setCustStateCode(c.stateCode ?? "");
    setClientPickerOpen(false);
  };

  const clearClient = () => {
    setLinkedClient(null);
    setCustName("");
    setCustCompany("");
    setCustMobile("");
    setCustEmail("");
    setCustAddress("");
    setCustGstin("");
    setCustStateCode("");
  };

  /* ---- preview ---- */

  const numericItems = useMemo(
    () =>
      items.map((it) => ({
        description: it.description.trim(),
        rate: Number(it.rate) || 0,
        qty: Number(it.qty) || 0,
        unit: it.unit,
        discount: it.discount ? Number(it.discount) || 0 : 0,
        amount:
          Math.max(0, (Number(it.qty) || 0) * (Number(it.rate) || 0)) -
          (it.discount ? Number(it.discount) || 0 : 0),
      })),
    [items],
  );

  const preview = useMemo(() => {
    const validItems = numericItems
      .filter((it) => it.description && it.rate > 0 && it.qty > 0)
      .map((it) => ({
        description: it.description,
        rate: it.rate,
        qty: it.qty,
        unit: it.unit,
        ...(it.discount > 0 ? { discount: it.discount } : {}),
        amount: it.amount,
      }));
    if (validItems.length === 0) return null;
    const intra = custStateCode === orgProfile.stateCode;
    return computeQuoteTotals({
      items: validItems,
      gstRate: gstOn ? gstRate : undefined,
      intraState: intra,
      receivedAmount: Number(receivedAmount) || 0,
    });
  }, [numericItems, gstOn, gstRate, custStateCode, orgProfile.stateCode, receivedAmount]);

  /* ---- submit ---- */

  const onSave = async () => {
    if (!adminUid) {
      setErrors({ form: "Admin session lost. Sign in again." });
      return;
    }
    const validItems = numericItems.filter(
      (it) => it.description && it.rate > 0 && it.qty > 0,
    );
    const payload = {
      category,
      docType,
      customer: {
        ...(linkedClient ? { clientId: linkedClient.clientId } : {}),
        name: custName.trim(),
        ...(custCompany.trim() ? { companyName: custCompany.trim() } : {}),
        ...(custMobile.trim() ? { mobile: custMobile.trim() } : {}),
        ...(custEmail.trim() ? { email: custEmail.trim() } : {}),
        ...(custAddress.trim() ? { address: custAddress.trim() } : {}),
        ...(custGstin.trim() ? { gstin: custGstin.trim().toUpperCase() } : {}),
        ...(custStateCode.trim() ? { stateCode: custStateCode.trim() } : {}),
      },
      items: validItems.map((it) => ({
        description: it.description,
        rate: it.rate,
        qty: it.qty,
        unit: it.unit,
        ...(it.discount > 0 ? { discount: it.discount } : {}),
        amount: it.amount,
      })),
      ...(gstOn ? { gst: { rate: gstRate } } : {}),
      ...(terms.trim() ? { terms: terms.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(dueDate.trim() ? { dueDate: dueDate.trim() } : {}),
      ...(receivedAmount.trim() && Number(receivedAmount) > 0
        ? { receivedAmount: Number(receivedAmount) }
        : {}),
    };
    const parsed = CreateQuotationInputSchema.safeParse(payload);
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join(".") || "form";
        if (!e[path]) e[path] = issue.message;
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const result = await createQuotation({
        caller: { uid: adminUid },
        input: parsed.data,
      });
      setSnack(`Saved: ${result.quotationNumber}`);
      setTimeout(
        () =>
          nav.replace("QuotationDetail", { quotationId: result.quotationId }),
        700,
      );
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  if (!profile || profile.role !== "admin") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Sirf admin quotation bana sakta hai.</Text>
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
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <Card>
          <Card.Title
            title="New quotation / invoice"
            subtitle="Nyara Solutions umbrella — pick service, customer, line items"
          />
          <Card.Content style={{ gap: 10 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Service category
            </Text>
            <View style={styles.chips}>
              {ALL_SERVICE_CATEGORIES.map((c) => (
                <Chip
                  key={c}
                  compact
                  selected={category === c}
                  onPress={() => setCategory(c)}
                  style={
                    category === c
                      ? { backgroundColor: SERVICE_PRESETS[c].color + "22" }
                      : undefined
                  }
                  textStyle={
                    category === c
                      ? { color: SERVICE_PRESETS[c].color, fontWeight: "700" }
                      : undefined
                  }
                >
                  {SERVICE_SHORT_LABEL[c]}
                </Chip>
              ))}
            </View>

            <SegmentedButtons
              value={docType}
              onValueChange={(v) => setDocType(v as "quotation" | "invoice")}
              buttons={[
                { value: "quotation", label: "Quotation" },
                { value: "invoice", label: "Invoice" },
              ]}
              density="medium"
            />
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Bill to (customer)"
            subtitle={
              linkedClient
                ? `Linked: ${linkedClient.name}`
                : "Pick from directory or fill manually"
            }
            right={() => (
              <View style={{ paddingRight: 8 }}>
                <Button
                  mode="text"
                  compact
                  icon="account-search"
                  onPress={() => setClientPickerOpen(true)}
                >
                  Pick
                </Button>
              </View>
            )}
          />
          <Card.Content style={{ gap: 8 }}>
            <TextInput
              label="Name *"
              value={custName}
              onChangeText={setCustName}
              mode="outlined"
              error={!!errors["customer.name"]}
              disabled={submitting}
            />
            <TextInput
              label="Company (optional)"
              value={custCompany}
              onChangeText={setCustCompany}
              mode="outlined"
              disabled={submitting}
            />
            <View style={styles.row}>
              <TextInput
                style={styles.flex1}
                label="Mobile"
                value={custMobile}
                onChangeText={(v) => setCustMobile(v.replace(/[^+0-9]/g, ""))}
                keyboardType="phone-pad"
                mode="outlined"
                disabled={submitting}
              />
              <TextInput
                style={styles.flex1}
                label="Email"
                value={custEmail}
                onChangeText={setCustEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                mode="outlined"
                disabled={submitting}
              />
            </View>
            <TextInput
              label="Address"
              value={custAddress}
              onChangeText={setCustAddress}
              multiline
              numberOfLines={2}
              mode="outlined"
              disabled={submitting}
            />
            <View style={styles.row}>
              <TextInput
                style={styles.flex1}
                label="GSTIN"
                value={custGstin}
                onChangeText={(v) => setCustGstin(v.toUpperCase())}
                autoCapitalize="characters"
                mode="outlined"
                disabled={submitting}
              />
              <TextInput
                style={styles.flex1}
                label="State code"
                value={custStateCode}
                onChangeText={(v) =>
                  setCustStateCode(v.replace(/[^0-9]/g, "").slice(0, 2))
                }
                keyboardType="number-pad"
                mode="outlined"
                disabled={submitting}
              />
            </View>
            {linkedClient ? (
              <Button mode="text" compact onPress={clearClient}>
                Unlink client / clear fields
              </Button>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Items"
            subtitle={`${items.length} line${items.length > 1 ? "s" : ""}`}
            right={() => (
              <View style={{ paddingRight: 8 }}>
                <Button
                  mode="text"
                  compact
                  icon="playlist-plus"
                  onPress={() => setPresetPickerOpen(true)}
                >
                  Preset
                </Button>
              </View>
            )}
          />
          <Card.Content style={{ gap: 8 }}>
            {items.map((it, idx) => (
              <View key={idx} style={styles.itemBox}>
                <TextInput
                  label="Description"
                  value={it.description}
                  onChangeText={(v) => updateItem(idx, { description: v })}
                  mode="outlined"
                  dense
                  disabled={submitting}
                />
                <View style={styles.row}>
                  <TextInput
                    style={styles.flex1}
                    label="Qty"
                    value={it.qty}
                    onChangeText={(v) =>
                      updateItem(idx, { qty: v.replace(/[^0-9.]/g, "") })
                    }
                    keyboardType="decimal-pad"
                    mode="outlined"
                    dense
                    disabled={submitting}
                  />
                  <TextInput
                    style={styles.flex1}
                    label="Rate (₹)"
                    value={it.rate}
                    onChangeText={(v) =>
                      updateItem(idx, { rate: v.replace(/[^0-9.]/g, "") })
                    }
                    keyboardType="decimal-pad"
                    mode="outlined"
                    dense
                    disabled={submitting}
                  />
                  <TextInput
                    style={styles.flex1}
                    label="Disc."
                    value={it.discount}
                    onChangeText={(v) =>
                      updateItem(idx, { discount: v.replace(/[^0-9.]/g, "") })
                    }
                    keyboardType="decimal-pad"
                    mode="outlined"
                    dense
                    disabled={submitting}
                  />
                  <IconButton
                    icon="close"
                    size={18}
                    disabled={submitting || items.length === 1}
                    onPress={() => removeItem(idx)}
                  />
                </View>
                <View style={styles.unitRow}>
                  <Text variant="bodySmall" style={styles.muted}>
                    Unit:
                  </Text>
                  {UNIT_CHOICES.map((u) => (
                    <Chip
                      key={u}
                      compact
                      selected={it.unit === u}
                      onPress={() => updateItem(idx, { unit: u })}
                      disabled={submitting}
                    >
                      {QUOTE_UNIT_LABELS[u]}
                    </Chip>
                  ))}
                </View>
                <Text variant="bodySmall" style={styles.muted}>
                  Line: {formatINR(numericItems[idx]?.amount ?? 0)} (
                  {it.qty || 0} {QUOTE_UNIT_LABELS[it.unit]})
                </Text>
              </View>
            ))}
            <Button mode="outlined" icon="plus" onPress={addItem}>
              Add another item
            </Button>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="GST" subtitle="Optional — turn on for tax invoice" />
          <Card.Content style={{ gap: 8 }}>
            <View style={styles.toggleRow}>
              <Switch value={gstOn} onValueChange={setGstOn} />
              <Text style={{ flex: 1 }}>Apply GST</Text>
            </View>
            {gstOn ? (
              <View style={styles.chips}>
                {GST_RATES.map((r) => (
                  <Chip
                    key={r}
                    compact
                    selected={gstRate === r}
                    onPress={() => setGstRate(r)}
                  >
                    {r}%
                  </Chip>
                ))}
              </View>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Terms & conditions" />
          <Card.Content>
            <TextInput
              value={terms}
              onChangeText={(v) => {
                setTerms(v);
                setTermsTouched(true);
              }}
              mode="outlined"
              multiline
              numberOfLines={6}
              disabled={submitting}
            />
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Extras" subtitle="Optional" />
          <Card.Content style={{ gap: 8 }}>
            <TextInput
              label="Due date (YYYY-MM-DD)"
              value={dueDate}
              onChangeText={setDueDate}
              mode="outlined"
              disabled={submitting}
              error={!!errors.dueDate}
            />
            <TextInput
              label="Received / advance amount (₹)"
              value={receivedAmount}
              onChangeText={(v) =>
                setReceivedAmount(v.replace(/[^0-9.]/g, ""))
              }
              keyboardType="decimal-pad"
              mode="outlined"
              disabled={submitting}
            />
            <TextInput
              label="Internal notes"
              value={notes}
              onChangeText={setNotes}
              mode="outlined"
              multiline
              numberOfLines={2}
              disabled={submitting}
            />
          </Card.Content>
        </Card>

        {preview ? (
          <Card>
            <Card.Title title="Preview totals" />
            <Card.Content style={{ gap: 4 }}>
              <PreviewRow label="Subtotal" value={formatINR(preview.subTotal)} />
              {preview.totalDiscount > 0 ? (
                <PreviewRow
                  label="Discount"
                  value={`− ${formatINR(preview.totalDiscount)}`}
                />
              ) : null}
              <PreviewRow
                label="Taxable value"
                value={formatINR(preview.total)}
              />
              {preview.gst ? (
                preview.gst.intraState ? (
                  <>
                    <PreviewRow
                      label={`CGST @ ${preview.gst.rate / 2}%`}
                      value={formatINR(preview.gst.cgst)}
                    />
                    <PreviewRow
                      label={`SGST @ ${preview.gst.rate / 2}%`}
                      value={formatINR(preview.gst.sgst)}
                    />
                  </>
                ) : (
                  <PreviewRow
                    label={`IGST @ ${preview.gst.rate}%`}
                    value={formatINR(preview.gst.igst)}
                  />
                )
              ) : null}
              <Divider />
              <PreviewRow
                label="Grand total"
                value={formatINR(preview.grandTotal)}
                bold
              />
              {preview.receivedAmount > 0 ? (
                <PreviewRow
                  label="Received"
                  value={formatINR(preview.receivedAmount)}
                />
              ) : null}
              <PreviewRow
                label="Balance"
                value={formatINR(preview.balance)}
                bold
              />
            </Card.Content>
          </Card>
        ) : null}

        {errors.form ? (
          <HelperText type="error" visible>
            {errors.form}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          onPress={onSave}
          loading={submitting}
          disabled={submitting || !preview}
          icon="content-save"
        >
          {docType === "invoice" ? "Save invoice" : "Save quotation"}
        </Button>
      </ScrollView>

      <Portal>
        <Dialog
          visible={clientPickerOpen}
          onDismiss={() => setClientPickerOpen(false)}
        >
          <Dialog.Title>Pick client</Dialog.Title>
          <Dialog.ScrollArea style={styles.dialogScroll}>
            <ScrollView>
              {clients.length === 0 ? (
                <Text>
                  Koi active client nahi. "Manage clients" se ek add karein.
                </Text>
              ) : (
                clients.map((c) => (
                  <View key={c.clientId} style={styles.pickRow}>
                    <View style={{ flex: 1 }}>
                      <Text variant="titleSmall">{c.name}</Text>
                      <Text variant="bodySmall" style={styles.muted}>
                        {c.companyName ? `${c.companyName} · ` : ""}
                        {c.mobile}
                      </Text>
                    </View>
                    <Button compact onPress={() => pickClient(c)}>
                      Pick
                    </Button>
                  </View>
                ))
              )}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setClientPickerOpen(false)}>Close</Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog
          visible={presetPickerOpen}
          onDismiss={() => setPresetPickerOpen(false)}
        >
          <Dialog.Title>Pick from {preset.displayName}</Dialog.Title>
          <Dialog.ScrollArea style={styles.dialogScroll}>
            <ScrollView>
              {preset.sampleItems.map((p, i) => (
                <View key={i} style={styles.pickRow}>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium">{p.description}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {formatINR(p.rate)}
                      {p.discount ? ` · disc ${formatINR(p.discount)}` : ""}
                    </Text>
                  </View>
                  <Button compact onPress={() => addPreset(p)}>
                    Add
                  </Button>
                </View>
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setPresetPickerOpen(false)}>Close</Button>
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
    </KeyboardAvoidingView>
  );
}

function PreviewRow({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <View style={styles.previewRow}>
      <Text style={[{ flex: 1 }, bold && styles.bold]}>{label}</Text>
      <Text style={bold && styles.bold}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flex1: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 64 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", gap: 6, alignItems: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  itemBox: { gap: 4, padding: 8, backgroundColor: "#f9fafb", borderRadius: 6 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  unitRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  previewRow: { flexDirection: "row", paddingVertical: 4 },
  bold: { fontWeight: "700" },
  muted: { opacity: 0.65 },
  dialogScroll: { maxHeight: 400 },
  pickRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(0,0,0,0.08)",
  },
});
