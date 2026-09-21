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
  HelperText,
  Snackbar,
  Switch,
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
  DEFAULT_SALARY_CONFIG,
  EmployeeDocSchema,
  EmployeeRoleSchema,
  PlantDocSchema,
  type EmployeeDoc,
  type EmployeeRole,
  type PlantDoc,
  type SalaryConfig,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "EditEmployee">;
type Rt = RouteProp<AdminStackParamList, "EditEmployee">;

const ALL_ROLES = EmployeeRoleSchema.options;

/**
 * Admin-only edit screen for an employee. Mirror of the "Add employee"
 * modal in EmployeesListScreen except it operates on an existing doc.
 *
 * Editable: name, role, plantId, baseSalary, isActive.
 * Read-only: employeeId (doc id), joinedAt, linkedUid, createdBy.
 *
 * Role-change side effects: shop_staff / admin_staff don't carry a
 * plantId, so flipping role to/from those values updates the plant
 * field appropriately on save.
 */
export function EditEmployeeScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<Rt>();
  const profile = useSession((s) => s.profile);
  const { employeeId } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [original, setOriginal] = useState<EmployeeDoc | null>(null);

  const [name, setName] = useState("");
  const [role, setRole] = useState<EmployeeRole>("pickup");
  const [plantId, setPlantId] = useState("");
  const [baseSalary, setBaseSalary] = useState("");
  const [isActive, setIsActive] = useState(true);
  // Editable date-of-joining as YYYY-MM-DD. If admin enrolled the employee
  // in Sept but the person actually joined in Aug, admin corrects it here
  // — the month picker in EmployeeDetail clamps to joinedAt, so past
  // months (August) only appear as payslip options once joinedAt reflects
  // the true start date.
  const [joinedAtStr, setJoinedAtStr] = useState("");
  const [plants, setPlants] = useState<PlantDoc[]>([]);
  const [salaryConfig, setSalaryConfig] = useState<SalaryConfig>(
    DEFAULT_SALARY_CONFIG,
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  // Load the employee once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await firestore().doc(`employees/${employeeId}`).get();
        if (cancelled) return;
        if (!snap.exists) {
          setLoadError(`Employee ${employeeId} not found.`);
          setLoading(false);
          return;
        }
        const parsed = EmployeeDocSchema.safeParse(snap.data());
        if (!parsed.success) {
          setLoadError(`Employee ${employeeId} document is malformed.`);
          setLoading(false);
          return;
        }
        const e = parsed.data;
        setOriginal(e);
        setName(e.name);
        setRole(e.role);
        setPlantId(e.plantId ?? "");
        setBaseSalary(String(e.baseSalary));
        setIsActive(e.isActive);
        setJoinedAtStr(msToDateStr(e.joinedAt));
        setSalaryConfig(e.salaryConfig ?? DEFAULT_SALARY_CONFIG);
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : String(e));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [employeeId]);

  // Live plant list for the picker.
  useEffect(() => {
    const unsub = firestore()
      .collection("plants")
      .onSnapshot(
        (snap) =>
          setPlants(
            snap.docs
              .map((d) => PlantDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : []))
          ),
        () => setPlants([])
      );
    return unsub;
  }, []);

  const isPlantBound = role !== "shop_staff" && role !== "admin_staff";

  const dirty = useMemo(() => {
    if (!original) return false;
    const baseSalaryNum = Number(baseSalary);
    const origCfg = original.salaryConfig ?? DEFAULT_SALARY_CONFIG;
    const cfgDirty =
      salaryConfig.paidWeekoffs !== origCfg.paidWeekoffs ||
      salaryConfig.paidHolidays !== origCfg.paidHolidays ||
      salaryConfig.paidLeaves !== origCfg.paidLeaves ||
      salaryConfig.weekoffWeekdays.length !== origCfg.weekoffWeekdays.length ||
      salaryConfig.weekoffWeekdays.some((d, i) => d !== origCfg.weekoffWeekdays[i]);
    return (
      name.trim() !== original.name ||
      role !== original.role ||
      (isPlantBound ? plantId : "") !== (original.plantId ?? "") ||
      baseSalaryNum !== original.baseSalary ||
      isActive !== original.isActive ||
      joinedAtStr !== msToDateStr(original.joinedAt) ||
      cfgDirty
    );
  }, [name, role, plantId, baseSalary, isActive, joinedAtStr, isPlantBound, salaryConfig, original]);

  const onSave = async () => {
    if (!profile || profile.role !== "admin") {
      setServerError("Admin login required.");
      return;
    }
    if (!original) return;
    if (isPlantBound && !plantId) {
      setErrors({ plantId: "Plant select karein." });
      return;
    }
    const baseSalaryNum = Number(baseSalary);
    if (!Number.isFinite(baseSalaryNum) || baseSalaryNum < 0) {
      setErrors({ baseSalary: "Salary valid hona chahiye." });
      return;
    }
    const joinedAtMs = parseDateStrToMs(joinedAtStr);
    if (joinedAtMs === null) {
      setErrors({ joinedAt: "Date of joining YYYY-MM-DD format me daalein (e.g. 2026-08-12)." });
      return;
    }
    // Future joining-date is meaningless for payslip / attendance — reject.
    if (joinedAtMs > Date.now() + 86_400_000) {
      setErrors({ joinedAt: "Date of joining future me nahi ho sakti." });
      return;
    }

    const next: EmployeeDoc = {
      employeeId: original.employeeId,
      name: name.trim(),
      role,
      // Plant scope is dropped on non-plant roles; otherwise keep what
      // the admin picked.
      ...(isPlantBound && plantId ? { plantId } : {}),
      ...(original.shopId ? { shopId: original.shopId } : {}),
      baseSalary: baseSalaryNum,
      salaryConfig,
      joinedAt: joinedAtMs,
      isActive,
      ...(original.linkedUid ? { linkedUid: original.linkedUid } : {}),
      createdBy: original.createdBy,
      createdAt: original.createdAt,
      updatedAt: Date.now(),
    };

    const parsed = EmployeeDocSchema.safeParse(next);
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
      // `set` replaces the doc — this is intentional so the plantId
      // field actually drops out when admin switches to shop_staff /
      // admin_staff (an `update` would leave a stale field behind).
      await firestore().doc(`employees/${parsed.data.employeeId}`).set(parsed.data);
      setSuccess(`Saved ${parsed.data.name}`);
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setServerError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (loadError || !original) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{loadError ?? "Employee unavailable."}</Text>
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
            title="Employee details"
            subtitle={`ID: ${original.employeeId} · joined ${new Date(
              original.joinedAt
            ).toLocaleDateString()}`}
          />
          <Card.Content style={{ gap: 12 }}>
            <TextInput
              label="Name"
              value={name}
              onChangeText={setName}
              mode="outlined"
              disabled={submitting}
              error={!!errors["name"]}
            />
            {errors["name"] ? (
              <HelperText type="error">{errors["name"]}</HelperText>
            ) : null}

            <Text variant="bodySmall" style={styles.muted}>
              Role
            </Text>
            <View style={styles.chips}>
              {ALL_ROLES.map((r) => (
                <Chip
                  key={r}
                  selected={role === r}
                  onPress={() => setRole(r)}
                  compact
                  disabled={submitting}
                >
                  {labelForRole(r)}
                </Chip>
              ))}
            </View>

            {isPlantBound ? (
              <>
                <Text variant="bodySmall" style={styles.muted}>
                  Plant
                </Text>
                <View style={styles.chips}>
                  {plants.length === 0 ? (
                    <Text variant="bodySmall" style={styles.muted}>
                      No plants created yet.
                    </Text>
                  ) : (
                    plants.map((p) => (
                      <Chip
                        key={p.plantId}
                        selected={plantId === p.plantId}
                        onPress={() => setPlantId(p.plantId)}
                        compact
                        disabled={submitting}
                      >
                        {p.name}
                      </Chip>
                    ))
                  )}
                </View>
                {errors["plantId"] ? (
                  <HelperText type="error">{errors["plantId"]}</HelperText>
                ) : null}
              </>
            ) : null}

            <TextInput
              label="Base salary (monthly)"
              value={baseSalary}
              onChangeText={(v) =>
                setBaseSalary(
                  v
                    .replace(/[^0-9.]/g, "")
                    .replace(/^(\d*\.\d{0,2}).*$/, "$1")
                    .replace(/^\.(\d*)/, "0.$1")
                )
              }
              keyboardType="decimal-pad"
              mode="outlined"
              right={<TextInput.Affix text="₹" />}
              disabled={submitting}
              error={!!errors["baseSalary"]}
            />
            {errors["baseSalary"] ? (
              <HelperText type="error">{errors["baseSalary"]}</HelperText>
            ) : null}

            <TextInput
              label="Date of joining (YYYY-MM-DD)"
              value={joinedAtStr}
              onChangeText={setJoinedAtStr}
              placeholder="2026-08-12"
              mode="outlined"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
              disabled={submitting}
              error={!!errors["joinedAt"]}
            />
            <HelperText type={errors["joinedAt"] ? "error" : "info"}>
              {errors["joinedAt"] ??
                "Agar actual joining pehle ki thi (jaise Aug me), ise sahi karein — payslip month picker joining date se hi past months dikhaega."}
            </HelperText>

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">Active</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Inactive employees no longer accrue salary or appear in
                  cashier / operator pickers.
                </Text>
              </View>
              <Switch
                value={isActive}
                onValueChange={setIsActive}
                disabled={submitting}
              />
            </View>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Salary policy"
            subtitle="Kaunse din count honge paid salary me — toggle karein."
          />
          <Card.Content style={{ gap: 12 }}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">Weekoffs paid</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Off-days (Sunday, etc.) employee ko paid din count
                  honge. OFF = sirf working days par hi salary mile.
                </Text>
              </View>
              <Switch
                value={salaryConfig.paidWeekoffs}
                onValueChange={(v) =>
                  setSalaryConfig((c) => ({ ...c, paidWeekoffs: v }))
                }
                disabled={submitting}
              />
            </View>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">Holidays paid</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Admin/plant ne jin dinon ko "holiday" mark kiya hai woh
                  paid count honge.
                </Text>
              </View>
              <Switch
                value={salaryConfig.paidHolidays}
                onValueChange={(v) =>
                  setSalaryConfig((c) => ({ ...c, paidHolidays: v }))
                }
                disabled={submitting}
              />
            </View>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">Leaves paid</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Approved leave (e.g. sick day) ko full paid count hoga.
                  OFF = leave bhi unpaid.
                </Text>
              </View>
              <Switch
                value={salaryConfig.paidLeaves}
                onValueChange={(v) =>
                  setSalaryConfig((c) => ({ ...c, paidLeaves: v }))
                }
                disabled={submitting}
              />
            </View>
            <Text variant="bodySmall" style={styles.muted}>
              Weekoff weekday(s) — unmarked days jo iss weekday pe aate
              hain automatically weekoff treat honge.
            </Text>
            <View style={styles.chips}>
              {[
                { idx: 0, label: "Sun" },
                { idx: 1, label: "Mon" },
                { idx: 2, label: "Tue" },
                { idx: 3, label: "Wed" },
                { idx: 4, label: "Thu" },
                { idx: 5, label: "Fri" },
                { idx: 6, label: "Sat" },
              ].map(({ idx, label }) => {
                const selected = salaryConfig.weekoffWeekdays.includes(idx);
                return (
                  <Chip
                    key={idx}
                    compact
                    selected={selected}
                    onPress={() =>
                      setSalaryConfig((c) => ({
                        ...c,
                        weekoffWeekdays: selected
                          ? c.weekoffWeekdays.filter((d) => d !== idx)
                          : [...c.weekoffWeekdays, idx].sort(),
                      }))
                    }
                    disabled={submitting}
                  >
                    {label}
                  </Chip>
                );
              })}
            </View>
          </Card.Content>
        </Card>

        {serverError ? (
          <HelperText type="error" visible>
            {serverError}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          onPress={onSave}
          loading={submitting}
          disabled={submitting || !dirty}
        >
          {dirty ? "Save changes" : "No changes"}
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

/** Format a ms timestamp as local YYYY-MM-DD (day-of-joining bucket). */
function msToDateStr(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Parse YYYY-MM-DD into ms at LOCAL start-of-day. Rejects malformed
 * input and calendar overflow (e.g. "2026-02-30"). Local-day (not UTC)
 * so a Sept 12 IST joining stays Sept 12 IST when read back.
 */
function parseDateStrToMs(s: string): number | null {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(y, mo, day, 0, 0, 0, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== y ||
    d.getMonth() !== mo ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d.getTime();
}

function labelForRole(r: EmployeeRole): string {
  switch (r) {
    case "pickup":
      return "Pickup boy";
    case "plant_manager":
      return "Plant manager";
    case "plant_supervisor":
      return "Plant supervisor";
    case "plant_cashier":
      return "Plant cashier";
    case "plant_delivery":
      return "Plant delivery";
    case "plant_ironing":
      return "Ironing";
    case "plant_washing":
      return "Washing";
    case "plant_other":
      return "Plant other";
    case "shop_staff":
      return "Shop staff";
    case "admin_staff":
      return "Admin staff";
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  muted: { opacity: 0.7 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
