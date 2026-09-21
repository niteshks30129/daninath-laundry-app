import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  HelperText,
  Modal,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  AttendanceDocSchema,
  EmployeeDocSchema,
  SalaryPaymentDocSchema,
  attendanceColor,
  attendanceShortLabel,
  computeMonthlyEarnedSalary,
  resolveSalaryConfig,
  salaryDueForMonth,
  type AttendanceDoc,
  type EmployeeDoc,
  type SalaryPaymentDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordSalaryPayment } from "@/lib/recordSalaryPayment";
import { sharePayslipPdf } from "@/lib/sharePayslip";
import { formatINR } from "@/lib/money";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Rt = RouteProp<AdminStackParamList, "EmployeeDetail">;
type Nav = NativeStackNavigationProp<AdminStackParamList, "EmployeeDetail">;

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthKeyFor(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Returns the last `count` months (most-recent first) as YYYY-MM keys,
 * clamped so we never go earlier than the month the employee joined —
 * salary for a month before joining is not meaningful.
 */
function buildMonthOptions(joinedAt: number, count = 6): string[] {
  const now = new Date();
  const joinedKey = monthKeyFor(new Date(joinedAt));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKeyFor(d);
    if (key < joinedKey) break;
    out.push(key);
  }
  return out;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

export function EmployeeDetailScreen() {
  const { params } = useRoute<Rt>();
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);

  const [employee, setEmployee] = useState<EmployeeDoc | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [payments, setPayments] = useState<SalaryPaymentDoc[]>([]);
  const [payOpen, setPayOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  useEffect(() => {
    const unsub = firestore()
      .doc(`employees/${params.employeeId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setLoadErr("Employee not found.");
            return;
          }
          const parsed = EmployeeDocSchema.safeParse(snap.data());
          if (!parsed.success) {
            setLoadErr("Employee record is malformed.");
            return;
          }
          setEmployee(parsed.data);
          setLoadErr(null);
        },
        (e) => setLoadErr(e.message),
      );
    return unsub;
  }, [params.employeeId]);

  useEffect(() => {
    const unsub = firestore()
      .collection(`employees/${params.employeeId}/salaryPayments`)
      .orderBy("at", "desc")
      .limit(50)
      .onSnapshot(
        (snap) =>
          setPayments(
            snap.docs
              .map((d) => SalaryPaymentDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : [])),
          ),
        () => setPayments([]),
      );
    return unsub;
  }, [params.employeeId]);

  /* -------- month selection (drives hero, attendance, payslip) -------- */
  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthKey());
  const monthOptions = useMemo(
    () => buildMonthOptions(employee?.joinedAt ?? Date.now(), 6),
    [employee?.joinedAt],
  );
  const isCurrentMonth = selectedMonth === currentMonthKey();

  /* -------- attendance for the SELECTED month -------- */
  const [attendance, setAttendance] = useState<Record<string, AttendanceDoc>>({});
  useEffect(() => {
    const unsub = firestore()
      .collection(`employees/${params.employeeId}/attendance`)
      .where(firestore.FieldPath.documentId(), ">=", `${selectedMonth}-01`)
      .where(firestore.FieldPath.documentId(), "<=", `${selectedMonth}-31`)
      .onSnapshot(
        (snap) => {
          const map: Record<string, AttendanceDoc> = {};
          for (const d of snap.docs) {
            const p = AttendanceDocSchema.safeParse(d.data());
            if (p.success) map[p.data.date] = p.data;
          }
          setAttendance(map);
        },
        () => setAttendance({}),
      );
    return unsub;
  }, [params.employeeId, selectedMonth]);

  const paidThisMonth = useMemo(
    () =>
      payments
        .filter((p) => p.forMonth === selectedMonth)
        .reduce((s, p) => s + p.amount, 0),
    [payments, selectedMonth],
  );

  /** Attendance-aware salary: baseSalary × paidDays / daysInMonth, where
   *  paidDays respects the per-employee salaryConfig (paid weekoffs /
   *  holidays / leaves). For employees without an explicit config the
   *  default (everything paid, Sunday weekoff) applies. */
  const monthly = useMemo(() => {
    if (!employee) return null;
    return computeMonthlyEarnedSalary(employee, attendance, selectedMonth);
  }, [employee, attendance, selectedMonth]);

  const due = employee && monthly
    ? salaryDueForMonth(employee, monthly.earnedSalary, paidThisMonth)
    : 0;

  const [payslipBusy, setPayslipBusy] = useState(false);
  const onSharePayslip = async () => {
    if (!employee || !monthly) return;
    setPayslipBusy(true);
    try {
      await sharePayslipPdf({
        employee,
        monthly,
        paidThisMonth,
        config: resolveSalaryConfig(employee),
      });
    } finally {
      setPayslipBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!employee) return;
    setStatusBusy(true);
    try {
      await firestore().doc(`employees/${employee.employeeId}`).update({
        isActive: !employee.isActive,
        updatedAt: Date.now(),
      });
    } finally {
      setStatusBusy(false);
    }
  };

  if (loadErr) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{loadErr}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (!employee) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title
            title={employee.name}
            subtitle={`${employee.role}${employee.plantId ? ` · plant ${employee.plantId}` : ""}`}
            right={() => (
              <View style={{ paddingRight: 16 }}>
                <Chip
                  compact
                  icon={employee.isActive ? "check-circle" : "pause-circle"}
                >
                  {employee.isActive ? "Active" : "Inactive"}
                </Chip>
              </View>
            )}
          />
          <Card.Content style={{ gap: 4 }}>
            <Row label="Base salary" value={formatINR(employee.baseSalary)} />
            <Row
              label="Joined"
              value={new Date(employee.joinedAt).toLocaleDateString()}
            />
            {employee.linkedUid ? (
              <Row label="Linked uid" value={employee.linkedUid} />
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Salary month" />
          <Card.Content>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chips}>
                {monthOptions.map((m) => (
                  <Chip
                    key={m}
                    selected={selectedMonth === m}
                    onPress={() => setSelectedMonth(m)}
                    compact
                  >
                    {formatMonthLabel(m)}
                  </Chip>
                ))}
              </View>
            </ScrollView>
          </Card.Content>
        </Card>

        <Card style={styles.heroCard}>
          <Card.Content style={{ gap: 4 }}>
            <Text variant="labelLarge" style={styles.heroLabel}>
              {formatMonthLabel(selectedMonth)}
              {isCurrentMonth ? " · Iss month" : ""}
            </Text>
            <Text variant="displaySmall" style={styles.heroAmount}>
              {due > 0 ? formatINR(due) : "Paid"}
            </Text>
            <Text variant="bodySmall" style={styles.heroSub}>
              Earned {formatINR(monthly?.earnedSalary ?? 0)}
              {monthly
                ? ` · ${monthly.paidDays}/${monthly.daysInMonth} paid days`
                : ""}{" "}
              · paid {formatINR(paidThisMonth)} of{" "}
              {formatINR(employee.baseSalary)} base
            </Text>
          </Card.Content>
        </Card>

        <View style={styles.actionRow}>
          <Button
            mode="contained"
            icon="cash-multiple"
            onPress={() => setPayOpen(true)}
            disabled={!employee.isActive || !profile || profile.role !== "admin"}
            style={{ flex: 1 }}
          >
            Pay salary
          </Button>
          <Button
            mode="outlined"
            icon="file-pdf-box"
            onPress={onSharePayslip}
            loading={payslipBusy}
            disabled={payslipBusy || !monthly}
          >
            Payslip
          </Button>
          <Button
            mode="outlined"
            icon="pencil"
            onPress={() =>
              nav.navigate("EditEmployee", { employeeId: employee.employeeId })
            }
            disabled={!profile || profile.role !== "admin"}
          >
            Edit
          </Button>
          <Button
            mode="outlined"
            icon={employee.isActive ? "pause" : "play"}
            onPress={toggleActive}
            loading={statusBusy}
            disabled={statusBusy || !profile || profile.role !== "admin"}
          >
            {employee.isActive ? "Deactivate" : "Activate"}
          </Button>
        </View>

        <AttendanceMonthCard
          monthPrefix={selectedMonth}
          attendance={attendance}
        />

        <Card>
          <Card.Title
            title="Payment history"
            subtitle={`${payments.length} entries`}
          />
          <Card.Content style={{ gap: 4 }}>
            {payments.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                Abhi tak koi salary payment record nahi.
              </Text>
            ) : (
              payments.map((p, idx) => (
                <View key={p.salaryPaymentId}>
                  {idx > 0 ? <Divider /> : null}
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text variant="titleSmall">
                        {p.forMonth} · {p.method}
                      </Text>
                      <Text variant="bodySmall" style={styles.muted}>
                        {new Date(p.at).toLocaleString()}
                        {p.remarks ? ` · ${p.remarks}` : ""}
                      </Text>
                    </View>
                    <Text style={styles.amountCol}>{formatINR(p.amount)}</Text>
                  </View>
                </View>
              ))
            )}
          </Card.Content>
        </Card>
      </ScrollView>

      <PaySalaryModal
        open={payOpen}
        employee={employee}
        defaultAmount={due > 0 ? due : employee.baseSalary}
        defaultMonth={selectedMonth}
        onDismiss={() => setPayOpen(false)}
        onSuccess={(amount) => {
          setSuccess(`Recorded ${formatINR(amount)}`);
          setPayOpen(false);
        }}
      />

      <Snackbar
        visible={!!success}
        onDismiss={() => setSuccess(null)}
        duration={2500}
      >
        {success ?? ""}
      </Snackbar>
    </View>
  );
}

interface PaySalaryModalProps {
  open: boolean;
  employee: EmployeeDoc;
  defaultAmount: number;
  defaultMonth: string;
  onDismiss: () => void;
  onSuccess: (amount: number) => void;
}

function PaySalaryModal({
  open,
  employee,
  defaultAmount,
  defaultMonth,
  onDismiss,
  onSuccess,
}: PaySalaryModalProps) {
  const profile = useSession((s) => s.profile);
  const [amount, setAmount] = useState(defaultAmount.toFixed(2));
  const [forMonth, setForMonth] = useState(defaultMonth);
  const [method, setMethod] = useState<"cash" | "bank">("cash");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAmount(defaultAmount.toFixed(2));
    setForMonth(defaultMonth);
    setRemarks("");
    setError(null);
  }, [defaultAmount, defaultMonth, open]);

  const onSubmit = async () => {
    if (!profile || profile.role !== "admin") {
      setError("Admin login required.");
      return;
    }
    const amountNum = Number(amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError("Amount valid hona chahiye.");
      return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(forMonth)) {
      setError("Month format YYYY-MM hona chahiye.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recordSalaryPayment({
        caller: { uid: profile.uid, role: "admin", name: profile.name },
        employeeId: employee.employeeId,
        amount: amountNum,
        forMonth,
        paidAt: Date.now(),
        method,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      onSuccess(amountNum);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Portal>
      <Modal
        visible={open}
        onDismiss={() => {
          if (!submitting) onDismiss();
        }}
        contentContainerStyle={styles.modal}
      >
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text variant="titleMedium">Pay salary — {employee.name}</Text>
          <TextInput
            label="Amount"
            value={amount}
            onChangeText={(v) =>
              setAmount(
                v
                  .replace(/[^0-9.]/g, "")
                  .replace(/^(\d*\.\d{0,2}).*$/, "$1")
                  .replace(/^\.(\d*)/, "0.$1"),
              )
            }
            keyboardType="decimal-pad"
            mode="outlined"
            right={<TextInput.Affix text="₹" />}
            disabled={submitting}
            style={{ marginTop: 12 }}
          />
          <TextInput
            label="For month (YYYY-MM)"
            value={forMonth}
            onChangeText={setForMonth}
            mode="outlined"
            disabled={submitting}
            style={{ marginTop: 8 }}
          />
          <Text variant="bodySmall" style={[styles.muted, { marginTop: 12 }]}>
            Method
          </Text>
          <View style={styles.chips}>
            <Chip
              selected={method === "cash"}
              onPress={() => setMethod("cash")}
              compact
              disabled={submitting}
            >
              Cash
            </Chip>
            <Chip
              selected={method === "bank"}
              onPress={() => setMethod("bank")}
              compact
              disabled={submitting}
            >
              Bank
            </Chip>
          </View>
          <TextInput
            label="Remarks (optional)"
            value={remarks}
            onChangeText={setRemarks}
            mode="outlined"
            multiline
            disabled={submitting}
            style={{ marginTop: 8 }}
          />
          {error ? (
            <HelperText type="error" visible>
              {error}
            </HelperText>
          ) : null}
          <View style={styles.modalActions}>
            <Button onPress={onDismiss} disabled={submitting}>
              Cancel
            </Button>
            <Button mode="contained" onPress={onSubmit} loading={submitting}>
              Record
            </Button>
          </View>
        </ScrollView>
      </Modal>
    </Portal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={{ flex: 1, textAlign: "right" }}>{value}</Text>
    </View>
  );
}

interface AttendanceMonthCardProps {
  monthPrefix: string;
  attendance: Record<string, AttendanceDoc>;
}

/**
 * Calendar grid for the current month showing per-day attendance status
 * as a coloured P / A / H / L cell. Empty cells = unmarked day. Read-only
 * (admin uses the dedicated AttendanceListScreen to mark / override).
 */
function AttendanceMonthCard({
  monthPrefix,
  attendance,
}: AttendanceMonthCardProps) {
  const { year, monthIdx0 } = useMemo(() => {
    const parts = monthPrefix.split("-");
    const y = Number(parts[0] ?? 0);
    const m = Number(parts[1] ?? 1);
    return { year: y, monthIdx0: m - 1 };
  }, [monthPrefix]);

  const daysInMonth = new Date(year, monthIdx0 + 1, 0).getDate();
  const firstWeekday = new Date(year, monthIdx0, 1).getDay(); // 0 = Sun
  // Pad so Mon-start grid aligns:
  // JS Date getDay -> 0=Sun..6=Sat. Convert to Mon=0..Sun=6.
  const lead = (firstWeekday + 6) % 7;

  const counts = useMemo(() => {
    const out = { present: 0, halfDay: 0, leave: 0, absent: 0 };
    for (const a of Object.values(attendance)) {
      if (a.status === "present") out.present++;
      else if (a.status === "half-day") out.halfDay++;
      else if (a.status === "leave") out.leave++;
      else if (a.status === "absent") out.absent++;
    }
    return out;
  }, [attendance]);

  const cells: Array<{ day: number; key: string; doc?: AttendanceDoc } | null> = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${monthPrefix}-${String(day).padStart(2, "0")}`;
    cells.push({ day, key, doc: attendance[key] });
  }
  // Pad trailing to multiple of 7.
  while (cells.length % 7 !== 0) cells.push(null);
  const rows: typeof cells[] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));

  const weekdayLabels = ["M", "T", "W", "T", "F", "S", "S"];

  return (
    <Card>
      <Card.Title
        title="Attendance"
        subtitle={`${monthPrefix} · P ${counts.present} · A ${counts.absent} · H ${counts.halfDay} · L ${counts.leave}`}
      />
      <Card.Content style={{ gap: 6 }}>
        <View style={attnStyles.weekRow}>
          {weekdayLabels.map((w, i) => (
            <Text
              key={i}
              variant="bodySmall"
              style={attnStyles.weekHeader}
            >
              {w}
            </Text>
          ))}
        </View>
        {rows.map((row, ri) => (
          <View key={ri} style={attnStyles.gridRow}>
            {row.map((cell, ci) => {
              if (!cell) {
                return <View key={ci} style={attnStyles.emptyCell} />;
              }
              const doc = cell.doc;
              const bg = doc ? attendanceColor(doc.status) + "22" : "transparent";
              const fg = doc ? attendanceColor(doc.status) : "#9ca3af";
              return (
                <View
                  key={ci}
                  style={[attnStyles.cell, { backgroundColor: bg }]}
                >
                  <Text style={[attnStyles.cellDay, { color: fg }]}>
                    {cell.day}
                  </Text>
                  {doc ? (
                    <Text style={[attnStyles.cellTag, { color: fg }]}>
                      {attendanceShortLabel(doc.status)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
      </Card.Content>
    </Card>
  );
}

const attnStyles = StyleSheet.create({
  weekRow: { flexDirection: "row", justifyContent: "space-between" },
  weekHeader: {
    flex: 1,
    textAlign: "center",
    opacity: 0.5,
    fontSize: 10,
    letterSpacing: 1,
  },
  gridRow: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  cell: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCell: { flex: 1, aspectRatio: 1 },
  cellDay: { fontSize: 11, fontWeight: "700" },
  cellTag: { fontSize: 9, fontWeight: "800", marginTop: 1 },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  modal: {
    margin: 16,
    padding: 16,
    backgroundColor: "white",
    borderRadius: 12,
    maxHeight: "85%",
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 16,
  },
  heroCard: { backgroundColor: "#0d7d4e" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  heroSub: { color: "#E3F2FD", opacity: 0.85 },
  actionRow: { flexDirection: "row", gap: 8 },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 130, opacity: 0.7 },
  muted: { opacity: 0.65 },
});
