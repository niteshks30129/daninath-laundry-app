import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  HelperText,
  Text,
} from "react-native-paper";
import { useRoute, type RouteProp } from "@react-navigation/native";
import firestore from "@react-native-firebase/firestore";
import {
  AttendanceDocSchema,
  EmployeeDocSchema,
  attendanceColor,
  attendanceDateKey,
  attendanceMonthKey,
  attendanceShortLabel,
  type AttendanceDoc,
  type AttendanceStatus,
  type EmployeeDoc,
} from "@laundry/shared";

/**
 * Monthly attendance grid for a single employee.
 *
 * Read by:
 *   - admin (any employee)
 *   - plant manager (employees on their plant)
 *   - the linked user themselves
 *
 * Rules enforce the access; this screen is just the renderer.
 *
 * Route param: { employeeId }
 */

type Rt = RouteProp<{ params: { employeeId: string } }, "params">;

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function daysInMonth(year: number, monthIdx: number): number {
  return new Date(year, monthIdx + 1, 0).getDate();
}

function parseMonthKey(monthKey: string): { year: number; monthIdx: number } {
  const parts = monthKey.split("-");
  const y = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 1);
  return { year: y, monthIdx: m - 1 };
}

function previousMonthKey(monthKey: string): string {
  const { year, monthIdx } = parseMonthKey(monthKey);
  const d = new Date(year, monthIdx, 1);
  d.setMonth(d.getMonth() - 1);
  return attendanceMonthKey(d);
}

function nextMonthKey(monthKey: string): string {
  const { year, monthIdx } = parseMonthKey(monthKey);
  const d = new Date(year, monthIdx, 1);
  d.setMonth(d.getMonth() + 1);
  return attendanceMonthKey(d);
}

export function EmployeeAttendanceMonthScreen() {
  const { params } = useRoute<Rt>();
  const employeeId = params.employeeId;

  const [employee, setEmployee] = useState<EmployeeDoc | null>(null);
  const [monthKey, setMonthKey] = useState(attendanceMonthKey());
  const [records, setRecords] = useState<Record<string, AttendanceDoc>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* -------- employee header -------- */
  useEffect(() => {
    const unsub = firestore()
      .doc(`employees/${employeeId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setError("Employee not found.");
            setEmployee(null);
            return;
          }
          const parsed = EmployeeDocSchema.safeParse(snap.data());
          if (parsed.success) {
            setEmployee(parsed.data);
            setError(null);
          } else {
            setError("Employee record is malformed.");
          }
        },
        (e) => setError(e.message),
      );
    return unsub;
  }, [employeeId]);

  /* -------- attendance for the selected month -------- */
  useEffect(() => {
    setLoading(true);
    const unsub = firestore()
      .collection(`employees/${employeeId}/attendance`)
      .where("date", ">=", `${monthKey}-01`)
      .where("date", "<=", `${monthKey}-31`)
      .onSnapshot(
        (snap) => {
          const out: Record<string, AttendanceDoc> = {};
          for (const d of snap.docs) {
            const parsed = AttendanceDocSchema.safeParse(d.data());
            if (parsed.success) {
              out[parsed.data.date] = parsed.data;
            }
          }
          setRecords(out);
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, [employeeId, monthKey]);

  const { year, monthIdx } = useMemo(() => parseMonthKey(monthKey), [monthKey]);

  // Days laid out with leading blanks for the first DOW.
  const cells = useMemo(() => {
    const first = new Date(year, monthIdx, 1);
    const leadingBlanks = first.getDay();
    const days = daysInMonth(year, monthIdx);
    const out: Array<{ day: number | null; key: string | null }> = [];
    for (let i = 0; i < leadingBlanks; i++) out.push({ day: null, key: null });
    for (let day = 1; day <= days; day++) {
      const key = `${monthKey}-${String(day).padStart(2, "0")}`;
      out.push({ day, key });
    }
    // pad to multiple of 7 for clean rows
    while (out.length % 7 !== 0) out.push({ day: null, key: null });
    return out;
  }, [year, monthIdx, monthKey]);

  const counts = useMemo(() => {
    const c: Record<AttendanceStatus, number> = {
      present: 0,
      absent: 0,
      "half-day": 0,
      leave: 0,
      weekoff: 0,
      holiday: 0,
    };
    for (const r of Object.values(records)) c[r.status]++;
    return c;
  }, [records]);

  const today = attendanceDateKey();
  const isCurrentOrFuture = monthKey >= today.slice(0, 7);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title
          title={employee?.name ?? "Employee"}
          subtitle={
            employee
              ? `${employee.role.replace(/_/g, " ")}${
                  employee.plantId ? " · " + employee.plantId : ""
                }`
              : employeeId
          }
        />
        <Card.Content style={{ gap: 8 }}>
          <View style={styles.monthNav}>
            <Button
              mode="text"
              compact
              icon="chevron-left"
              onPress={() => setMonthKey(previousMonthKey(monthKey))}
            >
              {""}
            </Button>
            <Text variant="titleMedium" style={{ flex: 1, textAlign: "center" }}>
              {new Date(year, monthIdx, 1).toLocaleString("en-IN", {
                month: "long",
                year: "numeric",
              })}
            </Text>
            <Button
              mode="text"
              compact
              icon="chevron-right"
              onPress={() => setMonthKey(nextMonthKey(monthKey))}
              disabled={isCurrentOrFuture}
            >
              {""}
            </Button>
          </View>

          <View style={styles.summary}>
            <SummaryChip count={counts.present} label="Present" color="#16a34a" />
            <SummaryChip count={counts["half-day"]} label="Half" color="#d97706" />
            <SummaryChip count={counts.leave} label="Leave" color="#2563eb" />
            <SummaryChip count={counts.absent} label="Absent" color="#dc2626" />
          </View>
        </Card.Content>
      </Card>

      <Card>
        <Card.Title title="Calendar" />
        <Card.Content>
          {loading ? (
            <ActivityIndicator />
          ) : (
            <>
              <View style={styles.gridRow}>
                {DOW.map((d) => (
                  <View key={d} style={styles.dowCell}>
                    <Text variant="bodySmall" style={styles.muted}>
                      {d}
                    </Text>
                  </View>
                ))}
              </View>
              <View style={styles.grid}>
                {cells.map((c, i) => {
                  if (c.day == null) {
                    return <View key={`b${i}`} style={styles.cell} />;
                  }
                  const rec = c.key ? records[c.key] : undefined;
                  const color = rec ? attendanceColor(rec.status) : "#e5e7eb";
                  const text = rec ? attendanceShortLabel(rec.status) : "";
                  const isToday = c.key === today;
                  return (
                    <View
                      key={c.key}
                      style={[
                        styles.cell,
                        {
                          backgroundColor: color + (rec ? "1F" : "55"),
                          borderColor: isToday ? "#0d7d4e" : "transparent",
                        },
                      ]}
                    >
                      <Text style={styles.cellDay}>{c.day}</Text>
                      <Text
                        style={[
                          styles.cellStatus,
                          { color: rec ? color : "#9ca3af" },
                        ]}
                      >
                        {text || "·"}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </>
          )}
        </Card.Content>
      </Card>

      <Card>
        <Card.Title title="Legend" />
        <Card.Content style={styles.legend}>
          <Chip
            compact
            style={{ backgroundColor: "#16a34a22" }}
            textStyle={{ color: "#16a34a", fontWeight: "700" }}
          >
            P — Present
          </Chip>
          <Chip
            compact
            style={{ backgroundColor: "#d9770622" }}
            textStyle={{ color: "#d97706", fontWeight: "700" }}
          >
            H — Half-day
          </Chip>
          <Chip
            compact
            style={{ backgroundColor: "#2563eb22" }}
            textStyle={{ color: "#2563eb", fontWeight: "700" }}
          >
            L — Leave
          </Chip>
          <Chip
            compact
            style={{ backgroundColor: "#dc262622" }}
            textStyle={{ color: "#dc2626", fontWeight: "700" }}
          >
            A — Absent
          </Chip>
        </Card.Content>
      </Card>

      {error ? (
        <HelperText type="error" visible>
          {error}
        </HelperText>
      ) : null}
    </ScrollView>
  );
}

function SummaryChip({
  count,
  label,
  color,
}: {
  count: number;
  label: string;
  color: string;
}) {
  return (
    <View style={[styles.sumChip, { backgroundColor: color + "1A" }]}>
      <Text style={{ color, fontWeight: "800" }}>{count}</Text>
      <Text style={{ color, fontSize: 10, letterSpacing: 0.5 }}>{label}</Text>
    </View>
  );
}

const CELL_GAP = 4;

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 48 },
  monthNav: { flexDirection: "row", alignItems: "center" },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sumChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    minWidth: 56,
    alignItems: "center",
  },
  gridRow: { flexDirection: "row" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  dowCell: {
    flexBasis: `${100 / 7}%`,
    paddingVertical: 4,
    alignItems: "center",
  },
  cell: {
    flexBasis: `${100 / 7}%`,
    aspectRatio: 1,
    padding: CELL_GAP,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 1.5,
    marginBottom: 2,
  },
  cellDay: { fontWeight: "700", fontSize: 13 },
  cellStatus: { fontSize: 12, fontWeight: "800" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  muted: { opacity: 0.65 },
});
