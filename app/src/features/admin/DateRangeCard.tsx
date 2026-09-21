import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Card, Chip, HelperText, TextInput } from "react-native-paper";
import { RANGE_PRESETS, type RangePresetKey } from "@/lib/reports";

/**
 * Shared date-range picker used by AdminReportsScreen and
 * ShopBalanceReportScreen. Presets (Today / Last 7d / …) + a Custom option
 * with two YYYY-MM-DD text inputs.
 *
 * Emits a resolved {fromMs, toMs, label} on every interaction. Empty bounds
 * (both blank Custom fields, or "All time") map to undefined so the caller
 * can drop the corresponding where() clause.
 */

export interface DateRange {
  /** Inclusive lower bound (ms). Undefined = no lower bound. */
  fromMs?: number;
  /** Inclusive upper bound (ms). Undefined = no upper bound. */
  toMs?: number;
  /** Human label — used in PDF/CSV subtitles. */
  label: string;
}

type Selection = RangePresetKey | "custom";

/** Convenience initializer so parents don't repeat the preset lookup. */
export function initialDateRange(key: RangePresetKey = "last30"): DateRange {
  const p = RANGE_PRESETS.find((x) => x.key === key);
  if (!p) return { label: "All time" };
  return { ...p.resolve(), label: p.label };
}

export function DateRangeCard({
  onChange,
  initialKey = "last30",
}: {
  onChange: (r: DateRange) => void;
  initialKey?: RangePresetKey;
}) {
  const [selection, setSelection] = useState<Selection>(initialKey);
  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");

  const fromMs = parseDateToMs(fromText, "start");
  const toMs = parseDateToMs(toText, "end");
  const fromError = fromText.trim() !== "" && fromMs === null;
  const toError = toText.trim() !== "" && toMs === null;
  const rangeError =
    fromMs !== null && toMs !== null && fromMs > toMs;

  const emit = (sel: Selection, from: string, to: string) => {
    if (sel === "custom") {
      const f = parseDateToMs(from, "start");
      const t = parseDateToMs(to, "end");
      // Only include bounds that parsed cleanly. A one-sided range (only
      // "from" filled) is valid — behaves like ">= from with no upper limit".
      onChange({
        fromMs: f ?? undefined,
        toMs: t ?? undefined,
        label: formatCustomLabel(from, to),
      });
      return;
    }
    const p = RANGE_PRESETS.find((x) => x.key === sel);
    if (p) onChange({ ...p.resolve(), label: p.label });
  };

  const onPresetPress = (key: RangePresetKey) => {
    setSelection(key);
    emit(key, fromText, toText);
  };
  const onCustomPress = () => {
    setSelection("custom");
    emit("custom", fromText, toText);
  };
  const onFromChange = (v: string) => {
    setFromText(v);
    if (selection === "custom") emit("custom", v, toText);
  };
  const onToChange = (v: string) => {
    setToText(v);
    if (selection === "custom") emit("custom", fromText, v);
  };

  return (
    <Card>
      <Card.Title title="Date range" />
      <Card.Content style={{ gap: 12 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipRow}>
            {RANGE_PRESETS.map((p) => (
              <Chip
                key={p.key}
                selected={selection === p.key}
                onPress={() => onPresetPress(p.key)}
                compact
              >
                {p.label}
              </Chip>
            ))}
            <Chip
              icon="calendar-range"
              selected={selection === "custom"}
              onPress={onCustomPress}
              compact
            >
              Custom
            </Chip>
          </View>
        </ScrollView>

        {selection === "custom" ? (
          <View style={{ gap: 6 }}>
            <View style={styles.dateRow}>
              <TextInput
                label="From"
                placeholder="YYYY-MM-DD"
                value={fromText}
                onChangeText={onFromChange}
                mode="outlined"
                dense
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                style={styles.dateInput}
                error={fromError}
              />
              <TextInput
                label="To"
                placeholder="YYYY-MM-DD"
                value={toText}
                onChangeText={onToChange}
                mode="outlined"
                dense
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                style={styles.dateInput}
                error={toError}
              />
            </View>
            {fromError || toError ? (
              <HelperText type="error" visible>
                Enter date as YYYY-MM-DD (e.g. 2026-06-15).
              </HelperText>
            ) : rangeError ? (
              <HelperText type="error" visible>
                "From" date cannot be after "To" date.
              </HelperText>
            ) : (
              <HelperText type="info" visible>
                Leave a field blank for a one-sided range. Both blank = all
                time.
              </HelperText>
            )}
          </View>
        ) : null}
      </Card.Content>
    </Card>
  );
}

/**
 * Parses YYYY-MM-DD into ms at start-of-day or end-of-day in the device's
 * local timezone (matches RANGE_PRESETS behaviour). Returns null for any
 * invalid input including calendar overflow (e.g. "2026-02-30").
 */
function parseDateToMs(s: string, kind: "start" | "end"): number | null {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const date = new Date(y, mo, d);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== y ||
    date.getMonth() !== mo ||
    date.getDate() !== d
  ) {
    return null;
  }
  if (kind === "start") date.setHours(0, 0, 0, 0);
  else date.setHours(23, 59, 59, 999);
  return date.getTime();
}

function formatCustomLabel(from: string, to: string): string {
  const f = from.trim();
  const t = to.trim();
  if (f && t) return `${f} → ${t}`;
  if (f) return `From ${f}`;
  if (t) return `Until ${t}`;
  return "All time";
}

const styles = StyleSheet.create({
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  dateRow: { flexDirection: "row", gap: 8 },
  dateInput: { flex: 1 },
});
