import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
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
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "Attendance">;
import {
  AttendanceDocSchema,
  EmployeeDocSchema,
  PlantDocSchema,
  attendanceColor,
  attendanceDateKey,
  type AttendanceDoc,
  type AttendanceStatus,
  type EmployeeDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { markAttendance } from "@/lib/recordAttendance";

interface PlantOpt {
  plantId: string;
  name: string;
}

interface Row {
  employee: EmployeeDoc;
  attendance: AttendanceDoc | null;
}

const STATUSES: ReadonlyArray<AttendanceStatus> = [
  "present",
  "half-day",
  "leave",
  "absent",
  "weekoff",
  "holiday",
];

/** YYYY-MM-DD pattern for the manual date input. */
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u;

function nDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Admin daily attendance view. Date defaults to today; admin can step
 * day-by-day backward / forward (no future dates). Plant filter chips
 * scope the employee list. Admin can also mark/override any row inline.
 */
export function AttendanceListScreen() {
  const nav = useNavigation<Nav>();
  const adminUid = useSession((s) => s.uid);

  const [date, setDate] = useState(attendanceDateKey());
  const [dateInput, setDateInput] = useState(attendanceDateKey());
  const [plantFilter, setPlantFilter] = useState<string | "All">("All");
  // Default hidden — daily attendance is normally an "active only" view.
  // Toggling this shows deactivated employees too, so admin can review
  // their past attendance / retroactively fix a missing day before final
  // payslip. Query is unfiltered when this is true (safer than two
  // subscriptions).
  const [showInactive, setShowInactive] = useState(false);
  const [plants, setPlants] = useState<PlantOpt[]>([]);
  const [employees, setEmployees] = useState<EmployeeDoc[]>([]);
  const [attendance, setAttendance] = useState<Record<string, AttendanceDoc>>(
    {},
  );
  const [loading, setLoading] = useState(true);
  const [busyEmployeeId, setBusyEmployeeId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [snack, setSnack] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("plants")
      .onSnapshot(
        (snap) => {
          const rows: PlantOpt[] = [];
          for (const d of snap.docs) {
            const p = PlantDocSchema.safeParse(d.data());
            if (p.success && p.data.isActive) {
              rows.push({ plantId: p.data.plantId, name: p.data.name });
            }
          }
          rows.sort((a, b) => a.name.localeCompare(b.name));
          setPlants(rows);
        },
        () => setPlants([]),
      );
    return unsub;
  }, []);

  useEffect(() => {
    // When admin flips "show inactive too", drop the server-side filter
    // so historic employees are included. The rule for /employees read
    // (admin only) already permits the unfiltered list.
    let q: FirebaseFirestoreTypes.Query = firestore().collection("employees");
    if (!showInactive) q = q.where("isActive", "==", true);
    const unsub = q.onSnapshot(
      (snap) => {
        const rows: EmployeeDoc[] = [];
        for (const d of snap.docs) {
          const p = EmployeeDocSchema.safeParse(d.data());
          if (p.success) rows.push(p.data);
        }
        rows.sort((a, b) => a.name.localeCompare(b.name));
        setEmployees(rows);
        setLoading(false);
      },
      (e) => {
        setError(e.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [showInactive]);

  // Per-(employee, date) attendance subscription.
  useEffect(() => {
    if (employees.length === 0) {
      setAttendance({});
      return;
    }
    setAttendance({});
    const unsubs = employees.map((emp) =>
      firestore()
        .doc(`employees/${emp.employeeId}/attendance/${date}`)
        .onSnapshot(
          (snap) => {
            if (!snap.exists) {
              setAttendance((cur) => {
                const { [emp.employeeId]: _, ...rest } = cur;
                return rest;
              });
              return;
            }
            const parsed = AttendanceDocSchema.safeParse(snap.data());
            if (parsed.success) {
              setAttendance((cur) => ({
                ...cur,
                [emp.employeeId]: parsed.data,
              }));
            }
          },
          () => undefined,
        ),
    );
    return () => {
      for (const u of unsubs) u();
    };
  }, [employees, date]);

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    return employees
      .filter((e) =>
        plantFilter === "All" ? true : e.plantId === plantFilter,
      )
      .filter((e) => (needle ? e.name.toLowerCase().includes(needle) : true))
      .map((e) => ({ employee: e, attendance: attendance[e.employeeId] ?? null }));
  }, [employees, attendance, plantFilter, query]);

  const shiftDate = (deltaDays: number) => {
    const d = new Date(date + "T00:00:00");
    d.setDate(d.getDate() + deltaDays);
    const next = attendanceDateKey(d);
    setDate(next);
    setDateInput(next);
  };

  /** Jump directly to an arbitrary YYYY-MM-DD typed in the date input. */
  const onJumpToDate = () => {
    const t = dateInput.trim();
    if (!DATE_RE.test(t)) {
      setError("Date YYYY-MM-DD format me hona chahiye (e.g. 2026-05-15).");
      return;
    }
    if (t > today) {
      setError("Future date select nahi kar sakte.");
      return;
    }
    setError(null);
    setDate(t);
  };

  /** Quick shortcut: jump to a relative date and update both states. */
  const setDateTo = (key: string) => {
    setDate(key);
    setDateInput(key);
    setError(null);
  };

  const today = attendanceDateKey();
  const canStepForward = date < today;

  const mark = async (emp: EmployeeDoc, status: AttendanceStatus) => {
    if (!adminUid) return;
    setBusyEmployeeId(emp.employeeId);
    setError(null);
    try {
      await markAttendance({
        employeeId: emp.employeeId,
        status,
        date,
        markedBy: adminUid,
        markedByRole: "admin",
      });
      setSnack(`${emp.name} → ${status}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyEmployeeId(null);
    }
  };

  const counts = useMemo(() => {
    const out = { present: 0, halfDay: 0, leave: 0, absent: 0, unmarked: 0 };
    for (const r of rows) {
      const s = r.attendance?.status;
      if (s === "present") out.present++;
      else if (s === "half-day") out.halfDay++;
      else if (s === "leave") out.leave++;
      else if (s === "absent") out.absent++;
      else out.unmarked++;
    }
    return out;
  }, [rows]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title title="Attendance" subtitle={date} />
        <Card.Content style={{ gap: 10 }}>
          <View style={styles.dateRow}>
            <Button
              icon="chevron-left"
              mode="text"
              onPress={() => shiftDate(-1)}
              compact
            >
              {""}
            </Button>
            <Text variant="titleMedium" style={{ flex: 1, textAlign: "center" }}>
              {date}
            </Text>
            <Button
              icon="chevron-right"
              mode="text"
              onPress={() => shiftDate(1)}
              compact
              disabled={!canStepForward}
            >
              {""}
            </Button>
          </View>

          <View style={styles.jumpRow}>
            <TextInput
              label="Jump to date"
              value={dateInput}
              onChangeText={setDateInput}
              mode="outlined"
              dense
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="YYYY-MM-DD"
              style={{ flex: 1 }}
            />
            <Button mode="contained-tonal" icon="calendar" onPress={onJumpToDate}>
              Go
            </Button>
          </View>
          <View style={styles.chips}>
            <Chip compact icon="calendar-today" onPress={() => setDateTo(today)}>
              Today
            </Chip>
            <Chip compact onPress={() => setDateTo(nDaysAgo(1))}>
              Yesterday
            </Chip>
            <Chip compact onPress={() => setDateTo(nDaysAgo(7))}>
              −7 days
            </Chip>
            <Chip compact onPress={() => setDateTo(nDaysAgo(30))}>
              −30 days
            </Chip>
          </View>

          <View style={styles.summary}>
            <SummaryChip count={counts.present} label="Present" color="#16a34a" />
            <SummaryChip count={counts.halfDay} label="Half" color="#d97706" />
            <SummaryChip count={counts.leave} label="Leave" color="#2563eb" />
            <SummaryChip count={counts.absent} label="Absent" color="#dc2626" />
            <SummaryChip
              count={counts.unmarked}
              label="Unmarked"
              color="#6b7280"
            />
          </View>

          <Text variant="bodySmall" style={styles.muted}>
            Plant filter
          </Text>
          <View style={styles.chips}>
            <Chip
              compact
              selected={plantFilter === "All"}
              onPress={() => setPlantFilter("All")}
            >
              All
            </Chip>
            {plants.map((p) => (
              <Chip
                key={p.plantId}
                compact
                selected={plantFilter === p.plantId}
                onPress={() => setPlantFilter(p.plantId)}
                icon="factory"
              >
                {p.name}
              </Chip>
            ))}
          </View>

          <View style={styles.chips}>
            <Chip
              compact
              selected={showInactive}
              onPress={() => setShowInactive((x) => !x)}
              icon={showInactive ? "check" : "eye-off-outline"}
            >
              {showInactive ? "Inactive bhi dikhao" : "Active only"}
            </Chip>
          </View>

          <Searchbar
            placeholder="Search employee"
            value={query}
            onChangeText={setQuery}
          />
        </Card.Content>
      </Card>

      {rows.length === 0 ? (
        <Card>
          <Card.Content>
            <Text>No employees match this filter.</Text>
          </Card.Content>
        </Card>
      ) : (
        rows.map((row) => {
          const cur = row.attendance;
          const busy = busyEmployeeId === row.employee.employeeId;
          return (
            <Card key={row.employee.employeeId}>
              <Card.Content style={{ gap: 8 }}>
                <View style={styles.empHeader}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleMedium">
                      {row.employee.name}
                      {!row.employee.isActive ? "  (inactive)" : ""}
                    </Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {row.employee.role.replace(/_/g, " ")}
                      {row.employee.plantId ? ` · ${row.employee.plantId}` : ""}
                    </Text>
                  </View>
                  {cur ? (
                    <Chip
                      compact
                      style={{ backgroundColor: attendanceColor(cur.status) + "22" }}
                      textStyle={{ color: attendanceColor(cur.status), fontWeight: "700" }}
                    >
                      {cur.status}
                    </Chip>
                  ) : (
                    <Chip compact icon="circle-outline">
                      unmarked
                    </Chip>
                  )}
                  <IconButton
                    icon="calendar-month"
                    size={20}
                    onPress={() =>
                      nav.navigate("EmployeeAttendanceMonth", {
                        employeeId: row.employee.employeeId,
                      })
                    }
                    accessibilityLabel={`Open monthly attendance for ${row.employee.name}`}
                  />
                </View>
                <View style={styles.chips}>
                  {STATUSES.map((s) => {
                    const selected = cur?.status === s;
                    return (
                      <Chip
                        key={s}
                        selected={selected}
                        onPress={() => mark(row.employee, s)}
                        disabled={busy}
                        style={
                          selected
                            ? { backgroundColor: attendanceColor(s) + "22" }
                            : undefined
                        }
                      >
                        {s}
                      </Chip>
                    );
                  })}
                </View>
                {cur ? (
                  <Text variant="bodySmall" style={styles.muted}>
                    by {cur.markedByRole} · {new Date(cur.markedAt).toLocaleTimeString()}
                  </Text>
                ) : null}
              </Card.Content>
            </Card>
          );
        })
      )}

      {error ? (
        <HelperText type="error" visible>
          {error}
        </HelperText>
      ) : null}

      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={1800}
      >
        {snack ?? ""}
      </Snackbar>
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

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  jumpRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  empHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sumChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    minWidth: 56,
    alignItems: "center",
  },
  muted: { opacity: 0.65 },
});
