import React, { useMemo, useState } from "react";
import {
  Alert,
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
  HelperText,
  IconButton,
  Searchbar,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import firestore from "@react-native-firebase/firestore";
import {
  RATE_CARD,
  RATE_CARD_CATEGORIES,
  RateCardDocSchema,
  type LaundryService,
  type RateCardCategory,
  type RateCardItem,
  type RateCardUnit,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { useRateCard } from "@/store/rateCard";

type Filter = RateCardCategory | "All";
const FILTERS: ReadonlyArray<Filter> = ["All", ...RATE_CARD_CATEGORIES];
const UNITS: ReadonlyArray<RateCardUnit> = ["Per Pcs.", "Per Set.", "Per pair"];

interface DraftPrices {
  ironingOnly: string;
  washingIroning: string;
  dryCleaning: string;
}

const numToStr = (n: number | null): string => (n == null ? "" : String(n));
const strToNum = (s: string): number | null => {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

/**
 * Slugify an item name + category to a stable `itemType` key. Collisions
 * with existing types get a numeric suffix so the catalog stays unique.
 */
function deriveItemType(
  name: string,
  category: RateCardCategory,
  takenTypes: ReadonlySet<string>
): string {
  const catPrefix = category.toLowerCase().replace(/[^a-z]/g, "") || "item";
  const namePart = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const base = namePart ? `${catPrefix}-${namePart}` : `${catPrefix}-item`;
  if (!takenTypes.has(base)) return base;
  let i = 2;
  while (takenTypes.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

/**
 * Admin-only screen to edit the central rate card.
 *   - Prices: in-place edit on every existing row (saved as a whole doc).
 *   - Add new item: form at the top of the screen — name, category, unit,
 *     and up to three service prices. Newly-added rows live only in local
 *     state until the admin taps "Save rate card", at which point the
 *     whole merged catalog is written to /system/rateCard.
 *   - Remove: only newly-added (unsaved) rows can be removed inline.
 *     Existing items aren't deletable to keep historical invoices
 *     referenceable by `itemType`.
 */
export function EditRateCardScreen() {
  const adminUid = useSession((s) => s.uid);
  const catalog = useRateCard((s) => s.items);

  const [newItems, setNewItems] = useState<RateCardItem[]>([]);

  const [drafts, setDrafts] = useState<Record<string, DraftPrices>>(() =>
    Object.fromEntries(
      catalog.map((it) => [
        it.itemType,
        {
          ironingOnly: numToStr(it.ironingOnly),
          washingIroning: numToStr(it.washingIroning),
          dryCleaning: numToStr(it.dryCleaning),
        },
      ])
    )
  );
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // ---- Add-item form ----
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState<RateCardCategory>("Male");
  const [newUnit, setNewUnit] = useState<RateCardUnit>("Per Pcs.");
  const [newIroning, setNewIroning] = useState("");
  const [newWashing, setNewWashing] = useState("");
  const [newDry, setNewDry] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const mergedCatalog = useMemo(
    () => [...catalog, ...newItems],
    [catalog, newItems]
  );

  const newItemTypes = useMemo(
    () => new Set(newItems.map((it) => it.itemType)),
    [newItems]
  );

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (it: RateCardItem) =>
      (filter === "All" || it.category === filter) &&
      (needle === "" || it.name.toLowerCase().includes(needle));
    return RATE_CARD_CATEGORIES.flatMap((cat) => {
      const items = mergedCatalog.filter(
        (it) => it.category === cat && matches(it)
      );
      return items.length > 0 ? [{ category: cat, items }] : [];
    });
  }, [filter, query, mergedCatalog]);

  const updatePrice = (
    itemType: string,
    service: LaundryService,
    raw: string
  ) => {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    setDrafts((prev) => ({
      ...prev,
      [itemType]: {
        ...(prev[itemType] ?? {
          ironingOnly: "",
          washingIroning: "",
          dryCleaning: "",
        }),
        [service]: cleaned,
      },
    }));
  };

  const onAddItem = () => {
    setAddError(null);
    const name = newName.trim();
    if (!name) {
      setAddError("Item ka naam zaroori hai");
      return;
    }
    if (name.length > 120) {
      setAddError("Naam 120 chars se zyada nahi ho sakta");
      return;
    }
    const ir = strToNum(newIroning);
    const wi = strToNum(newWashing);
    const dc = strToNum(newDry);
    if (Number.isNaN(ir) || Number.isNaN(wi) || Number.isNaN(dc)) {
      setAddError("Prices positive number ya khaali honi chahiye");
      return;
    }
    if (ir === null && wi === null && dc === null) {
      setAddError("Kam se kam ek service ka price set karein");
      return;
    }

    const takenTypes = new Set(mergedCatalog.map((it) => it.itemType));
    const itemType = deriveItemType(name, newCategory, takenTypes);

    const item: RateCardItem = {
      itemType,
      category: newCategory,
      name,
      unit: newUnit,
      ironingOnly: ir,
      washingIroning: wi,
      dryCleaning: dc,
    };

    setNewItems((prev) => [...prev, item]);
    setDrafts((prev) => ({
      ...prev,
      [itemType]: {
        ironingOnly: numToStr(ir),
        washingIroning: numToStr(wi),
        dryCleaning: numToStr(dc),
      },
    }));

    // Reset name + prices; keep category + unit so the admin can add
    // multiple rows of the same kind without re-tapping chips.
    setNewName("");
    setNewIroning("");
    setNewWashing("");
    setNewDry("");
  };

  const removeNewItem = (itemType: string) => {
    setNewItems((prev) => prev.filter((it) => it.itemType !== itemType));
    setDrafts((prev) => {
      const { [itemType]: _gone, ...rest } = prev;
      return rest;
    });
  };

  /**
   * One-tap reset that overwrites /system/rateCard with the exact catalog
   * bundled in the app (the `RATE_CARD` constant from @laundry/shared).
   * Used after a paper-rate-card revision is reflected in the bundle and
   * we want Firestore to match — any pending Firestore-only edits or
   * draft additions are discarded.
   */
  const onResetToBundle = () => {
    if (!adminUid) {
      setError("Admin session lost. Sign in again.");
      return;
    }
    Alert.alert(
      "Reset rate card?",
      `Yeh /system/rateCard ko app bundle se overwrite kar dega (${RATE_CARD.length} items). Saari unsaved edits aur Firestore-only changes mit jayenge.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: async () => {
            setError(null);
            setSaving(true);
            try {
              const payload = RateCardDocSchema.parse({
                items: RATE_CARD as RateCardItem[],
                updatedAt: Date.now(),
                updatedBy: adminUid,
              });
              await firestore().doc("system/rateCard").set(payload);
              // Drop any local drafts that were in flight — listener will
              // re-seed `drafts` from the new catalog on the next render.
              setNewItems([]);
              setDrafts(
                Object.fromEntries(
                  RATE_CARD.map((it) => [
                    it.itemType,
                    {
                      ironingOnly: numToStr(it.ironingOnly),
                      washingIroning: numToStr(it.washingIroning),
                      dryCleaning: numToStr(it.dryCleaning),
                    },
                  ])
                )
              );
              setSuccess(`Rate card reset to bundle · ${RATE_CARD.length} items`);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  };

  const onSave = async () => {
    if (!adminUid) {
      setError("Admin session lost. Sign in again.");
      return;
    }
    setError(null);

    const next: RateCardItem[] = [];
    for (const it of mergedCatalog) {
      const d = drafts[it.itemType] ?? {
        ironingOnly: numToStr(it.ironingOnly),
        washingIroning: numToStr(it.washingIroning),
        dryCleaning: numToStr(it.dryCleaning),
      };
      const ir = strToNum(d.ironingOnly);
      const wi = strToNum(d.washingIroning);
      const dc = strToNum(d.dryCleaning);
      if (Number.isNaN(ir) || Number.isNaN(wi) || Number.isNaN(dc)) {
        setError(
          `Invalid price on "${it.name}" — must be a positive number or blank`
        );
        return;
      }
      next.push({
        ...it,
        ironingOnly: ir,
        washingIroning: wi,
        dryCleaning: dc,
      });
    }

    setSaving(true);
    try {
      const payload = RateCardDocSchema.parse({
        items: next,
        updatedAt: Date.now(),
        updatedBy: adminUid,
      });
      await firestore().doc("system/rateCard").set(payload);
      setNewItems([]);
      setSuccess(
        newItems.length > 0
          ? `Rate card updated · ${newItems.length} new item(s) added`
          : "Rate card updated"
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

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
            title="Add new item"
            subtitle="Name, category, unit aur kam se kam ek service ka price."
          />
          <Card.Content style={{ gap: 10 }}>
            <TextInput
              label="Item ka naam"
              value={newName}
              onChangeText={setNewName}
              mode="outlined"
              disabled={saving}
              placeholder="e.g. Designer Lehenga"
            />
            <Text variant="bodySmall" style={styles.muted}>
              Category
            </Text>
            <View style={styles.chips}>
              {RATE_CARD_CATEGORIES.map((c) => (
                <Chip
                  key={c}
                  compact
                  selected={newCategory === c}
                  onPress={() => setNewCategory(c)}
                  disabled={saving}
                >
                  {c}
                </Chip>
              ))}
            </View>
            <Text variant="bodySmall" style={styles.muted}>
              Unit
            </Text>
            <View style={styles.chips}>
              {UNITS.map((u) => (
                <Chip
                  key={u}
                  compact
                  selected={newUnit === u}
                  onPress={() => setNewUnit(u)}
                  disabled={saving}
                >
                  {u}
                </Chip>
              ))}
            </View>
            <View style={styles.priceRow}>
              <PriceInput
                label="Ironing"
                value={newIroning}
                onChange={setNewIroning}
                disabled={saving}
              />
              <PriceInput
                label="Wash + Iron"
                value={newWashing}
                onChange={setNewWashing}
                disabled={saving}
              />
              <PriceInput
                label="Dry clean"
                value={newDry}
                onChange={setNewDry}
                disabled={saving}
              />
            </View>
            {addError ? (
              <HelperText type="error" visible>
                {addError}
              </HelperText>
            ) : null}
            <Button
              mode="contained-tonal"
              icon="plus"
              onPress={onAddItem}
              disabled={saving}
            >
              Add to draft
            </Button>
            {newItems.length > 0 ? (
              <HelperText type="info" visible>
                {newItems.length} naya item draft me · "Save rate card" tap karke commit
              </HelperText>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Edit rate card"
            subtitle="Per-unit prices in ₹. Blank = service not offered."
          />
          <Card.Content style={{ gap: 12 }}>
            <Searchbar
              placeholder="Search item"
              value={query}
              onChangeText={setQuery}
            />
            <View style={styles.chips}>
              {FILTERS.map((f) => (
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
            <Text variant="bodySmall" style={styles.muted}>
              I = Ironing · W&amp;I = Washing+Ironing · DC = Dry Cleaning
            </Text>
          </Card.Content>
        </Card>

        {grouped.length === 0 ? (
          <Card>
            <Card.Content>
              <Text>No items match your search.</Text>
            </Card.Content>
          </Card>
        ) : (
          grouped.map(({ category, items }) => (
            <Card key={category}>
              <Card.Title title={category} subtitle={`${items.length} items`} />
              <Card.Content style={{ gap: 12 }}>
                {items.map((it) => {
                  const d = drafts[it.itemType] ?? {
                    ironingOnly: numToStr(it.ironingOnly),
                    washingIroning: numToStr(it.washingIroning),
                    dryCleaning: numToStr(it.dryCleaning),
                  };
                  const isNew = newItemTypes.has(it.itemType);
                  return (
                    <View key={it.itemType} style={styles.row}>
                      <View style={styles.nameCol}>
                        <View style={styles.nameRow}>
                          <Text variant="bodyMedium" style={styles.flex1}>
                            {it.name}
                          </Text>
                          {isNew ? (
                            <Chip
                              compact
                              mode="flat"
                              style={styles.newChip}
                              textStyle={styles.newChipText}
                            >
                              NEW
                            </Chip>
                          ) : null}
                        </View>
                        <Text variant="bodySmall" style={styles.muted}>
                          {it.unit}
                        </Text>
                      </View>
                      <PriceInput
                        label="I"
                        value={d.ironingOnly}
                        onChange={(v) =>
                          updatePrice(it.itemType, "ironingOnly", v)
                        }
                        disabled={saving}
                      />
                      <PriceInput
                        label="W+I"
                        value={d.washingIroning}
                        onChange={(v) =>
                          updatePrice(it.itemType, "washingIroning", v)
                        }
                        disabled={saving}
                      />
                      <PriceInput
                        label="DC"
                        value={d.dryCleaning}
                        onChange={(v) =>
                          updatePrice(it.itemType, "dryCleaning", v)
                        }
                        disabled={saving}
                      />
                      {isNew ? (
                        <IconButton
                          icon="close"
                          size={18}
                          onPress={() => removeNewItem(it.itemType)}
                          disabled={saving}
                          accessibilityLabel="Remove new item"
                        />
                      ) : null}
                    </View>
                  );
                })}
              </Card.Content>
            </Card>
          ))
        )}

        {error ? (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          onPress={onSave}
          loading={saving}
          disabled={saving}
          icon="content-save"
        >
          Save rate card
        </Button>

        <Button
          mode="outlined"
          onPress={onResetToBundle}
          disabled={saving}
          icon="refresh"
        >
          Reset to app bundle ({RATE_CARD.length} items)
        </Button>
        <HelperText type="info" visible style={styles.muted}>
          App ke saath jo rate card bundled hai use Firestore me push karega.
          Use this after a paper-rate-card revision is rolled into the app.
        </HelperText>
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

interface PriceInputProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}

function PriceInput({ label, value, onChange, disabled }: PriceInputProps) {
  return (
    <View style={styles.priceCol}>
      <TextInput
        label={label}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        mode="outlined"
        dense
        disabled={disabled}
        placeholder="—"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flex1: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  muted: { opacity: 0.7 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  nameCol: { flex: 2.2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  newChip: { backgroundColor: "#fef3c7", height: 22 },
  newChipText: { fontSize: 9, color: "#92400e", fontWeight: "700" },
  priceCol: { flex: 0.95 },
  priceRow: { flexDirection: "row", gap: 6 },
});
