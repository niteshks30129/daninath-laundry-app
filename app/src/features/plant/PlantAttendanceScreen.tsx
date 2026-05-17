import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  HelperText,
  IconButton,
  Searchbar,
  Snackbar,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  AttendanceDocSchema,
  EmployeeDocSchema,
  attendanceColor,
  attendanceDateKey,
  type AttendanceDoc,
  type AttendanceStatus,
  type EmployeeDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { markAttendance } from "@/lib/recordAttendance";
import type { PlantStackParamList } from "@/navigation/PlantStack";

type Nav = NativeStackNavigationProp<PlantStackParamList, "Attendance">;

const STATUSES: ReadonlyArray<{ key: AttendanceStatus; label: string }> = [
  { key: "present", label: "Present" },
  { key: "half-day", label: "Half-day" },
  { key: "leave", label: "Leave" },
  { key: "absent", label: "Absent" },
];

/**
 * Plant manager's daily attendance screen. Lists every active employee
 * scoped to the manager's plant; each row has chips to mark today's
 * status. Already-marked status is highlighted; tapping a different
 * chip overwrites the day's record (idempotent).
 */
export function PlantAttendanceScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);
  const uid = profile?.uid;
  const plantId = profile?.plantId;

  const [employees, setEmployees] = useState<EmployeeDoc[]>([]);
  const [today, setToday] = useState<Record<string, AttendanceDoc>>({});
  const [loading, setLoading] = useState(true);
  const [busyEmployeeId, setBusyEmployeeId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const todayKey = useMemo(() => attendanceDateKey(), []);

  /* -------- plant employees -------- */
  useEffect(() => {
    if (!plantId) return;
    const unsub = firestore()
      .collection("employees")
      .where("plantId", "==", plantId)
      .where("isActive", "==", true)
      .onSnapshot(
        (snap) => {
          const rows: EmployeeDoc[] = [];
          for (const d of snap.docs) {
            const parsed = EmployeeDocSchema.safeParse(d.data());
            if (parsed.success) rows.push(parsed.data);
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
  }, [plantId]);

  /* -------- today's attendance for each visible employee -------- */
  useEffect(() => {
    if (employees.length === 0) {
      setToday({});
      return;
    }
    const unsubs = employees.map((emp) =>
      firestore()
        .doc(`employees/${emp.employeeId}/attendance/${todayKey}`)
        .onSnapshot(
          (snap) => {
            if (!snap.exists) {
              setToday((cur) => {
                const { [emp.employeeId]: _, ...rest } = cur;
                return rest;
              });
              return;
            }
            const parsed = AttendanceDocSchema.safeParse(snap.data());
            if (parsed.success) {
              setToday((cur) => ({ ...cur, [emp.employeeId]: parsed.data }));
            }
          },
          () => undefined,
        ),
    );
    return () => {
      for (const u of unsubs) u();
    };
  }, [employees, todayKey]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return employees;
    return employees.filter((e) => e.name.toLowerCase().includes(needle));
  }, [employees, query]);

  const mark = async (emp: EmployeeDoc, status: AttendanceStatus) => {
    if (!uid) return;
    setBusyEmployeeId(emp.employeeId);
    setError(null);
    try {
      await markAttendance({
        employeeId: emp.employeeId,
        status,
        markedBy: uid,
        markedByRole: "plant",
      });
      setSnack(`${emp.name} → ${status}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyEmployeeId(null);
    }
  };

  if (!profile || profile.role !== "plant") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Sirf plant manager attendance mark kar sakte hain.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (!plantId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>
              Aapka plant assignment nahi hai. Admin se contact karein.
            </Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const present = Object.values(today).filter((a) => a.status === "present")
    .length;
  const halfDay = Object.values(today).filter((a) => a.status === "half-day")
    .length;
  const leave = Object.values(today).filter((a) => a.status === "leave").length;
  const absent = Object.values(today).filter((a) => a.status === "absent")
    .length;
  const unmarked = employees.length - present - halfDay - leave - absent;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title title="Today — Attendance" subtitle={todayKey} />
        <Card.Content style={{ gap: 8 }}>
          <View style={styles.summary}>
            <SummaryChip count={present} label="Present" color="#16a34a" />
            <SummaryChip count={halfDay} label="Half-day" color="#d97706" />
            <SummaryChip count={leave} label="Leave" color="#2563eb" />
            <SummaryChip count={absent} label="Absent" color="#dc2626" />
            <SummaryChip count={unmarked} label="Unmarked" color="#6b7280" />
          </View>
          <Searchbar
            placeholder="Search employee"
            value={query}
            onChangeText={setQuery}
          />
        </Card.Content>
      </Card>

      {filtered.length === 0 ? (
        <Card>
          <Card.Content>
            <Text>
              {employees.length === 0
                ? "Is plant me koi active employee nahi hai. Admin se add karwayein."
                : "Search se koi employee match nahi hua."}
            </Text>
          </Card.Content>
        </Card>
      ) : (
        filtered.map((emp) => {
          const cur = today[emp.employeeId];
          const busy = busyEmployeeId === emp.employeeId;
          return (
            <Card key={emp.employeeId}>
              <Card.Content style={{ gap: 8 }}>
                <View style={styles.empHeader}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleMedium">{emp.name}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {emp.role.replace(/_/g, " ")}
                      {emp.linkedUid ? " · linked" : ""}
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
                        employeeId: emp.employeeId,
                      })
                    }
                    accessibilityLabel={`Open monthly attendance for ${emp.name}`}
                  />
                </View>
                <View style={styles.chips}>
                  {STATUSES.map((s) => {
                    const selected = cur?.status === s.key;
                    return (
                      <Chip
                        key={s.key}
                        selected={selected}
                        onPress={() => mark(emp, s.key)}
                        disabled={busy}
                        style={
                          selected
                            ? { backgroundColor: attendanceColor(s.key) + "22" }
                            : undefined
                        }
                        textStyle={
                          selected
                            ? { color: attendanceColor(s.key), fontWeight: "700" }
                            : undefined
                        }
                      >
                        {s.label}
                      </Chip>
                    );
                  })}
                </View>
                {cur?.markedByRole === "self" ? (
                  <HelperText type="info" visible>
                    Self check-in
                  </HelperText>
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
