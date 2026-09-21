import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  FAB,
  HelperText,
  Modal,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  EmployeeDocSchema,
  EmployeeRoleSchema,
  PlantDocSchema,
  type EmployeeDoc,
  type EmployeeRole,
  type PlantDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordEmployee } from "@/lib/recordEmployee";
import { formatINR } from "@/lib/money";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "Employees">;

const ALL_ROLES = EmployeeRoleSchema.options;

export function EmployeesListScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);

  const [rows, setRows] = useState<EmployeeDoc[]>([]);
  const [plants, setPlants] = useState<PlantDoc[]>([]);
  const [filterRole, setFilterRole] = useState<EmployeeRole | "all">("all");
  const [filterPlant, setFilterPlant] = useState<string | "all">("all");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  /* employees live list */
  useEffect(() => {
    const unsub = firestore()
      .collection("employees")
      .orderBy("createdAt", "desc")
      .limit(200)
      .onSnapshot(
        (snap) => {
          setRows(
            snap.docs
              .map((d) => EmployeeDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : [])),
          );
          setLoading(false);
        },
        (e) => {
          setErr(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, []);

  /* plants for picker */
  useEffect(() => {
    const unsub = firestore()
      .collection("plants")
      .onSnapshot(
        (snap) =>
          setPlants(
            snap.docs
              .map((d) => PlantDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : [])),
          ),
        () => setPlants([]),
      );
    return unsub;
  }, []);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (!showInactive && !r.isActive) return false;
        if (filterRole !== "all" && r.role !== filterRole) return false;
        if (filterPlant !== "all" && r.plantId !== filterPlant) return false;
        return true;
      }),
    [rows, filterRole, filterPlant, showInactive],
  );

  // Count of inactive employees that MATCH the other filters but are being
  // hidden because showInactive is false. Surfacing this count on the chip
  // is the fix for "deactivated employee kahan gaya" — the user now sees
  // that N inactive records exist and are one tap away.
  const hiddenInactiveCount = useMemo(
    () =>
      rows.filter((r) => {
        if (r.isActive) return false;
        if (filterRole !== "all" && r.role !== filterRole) return false;
        if (filterPlant !== "all" && r.plantId !== filterPlant) return false;
        return true;
      }).length,
    [rows, filterRole, filterPlant],
  );

  if (!profile || profile.role !== "admin") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Employees admin se manage hote hain.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title title="Filters" />
          <Card.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Role
            </Text>
            <View style={styles.chips}>
              <Chip
                selected={filterRole === "all"}
                onPress={() => setFilterRole("all")}
                compact
              >
                All
              </Chip>
              {ALL_ROLES.map((r) => (
                <Chip
                  key={r}
                  selected={filterRole === r}
                  onPress={() => setFilterRole(r)}
                  compact
                >
                  {labelForRole(r)}
                </Chip>
              ))}
            </View>
            <Text variant="bodySmall" style={styles.muted}>
              Plant
            </Text>
            <View style={styles.chips}>
              <Chip
                selected={filterPlant === "all"}
                onPress={() => setFilterPlant("all")}
                compact
              >
                All
              </Chip>
              {plants.map((p) => (
                <Chip
                  key={p.plantId}
                  selected={filterPlant === p.plantId}
                  onPress={() => setFilterPlant(p.plantId)}
                  compact
                >
                  {p.name}
                </Chip>
              ))}
            </View>
            <View style={styles.chips}>
              <Chip
                selected={showInactive}
                onPress={() => setShowInactive((x) => !x)}
                compact
                icon={showInactive ? "check" : "eye-off-outline"}
              >
                {showInactive
                  ? "Showing inactive too"
                  : hiddenInactiveCount > 0
                  ? `Active only (${hiddenInactiveCount} inactive chhupe)`
                  : "Active only"}
              </Chip>
            </View>
          </Card.Content>
        </Card>

        {loading ? (
          <ActivityIndicator />
        ) : err ? (
          <HelperText type="error" visible>
            {err}
          </HelperText>
        ) : (
          <Card>
            <Card.Title
              title="Employees"
              subtitle={`${filtered.length} of ${rows.length}`}
            />
            <Card.Content style={{ gap: 4 }}>
              {filtered.length === 0 ? (
                <Text variant="bodySmall" style={styles.muted}>
                  No employees match the filters.
                </Text>
              ) : (
                filtered.map((emp, idx) => (
                  <View key={emp.employeeId}>
                    {idx > 0 ? <Divider /> : null}
                    <View
                      style={styles.row}
                      onTouchEnd={() =>
                        nav.navigate("EmployeeDetail", {
                          employeeId: emp.employeeId,
                        })
                      }
                    >
                      <View style={{ flex: 1 }}>
                        <Text variant="titleSmall">
                          {emp.name}
                          {!emp.isActive ? "  (inactive)" : ""}
                        </Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          {labelForRole(emp.role)}
                          {emp.plantId
                            ? ` · ${plantName(emp.plantId, plants)}`
                            : ""}
                        </Text>
                      </View>
                      <Text style={styles.amountCol}>
                        {formatINR(emp.baseSalary)}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </Card.Content>
          </Card>
        )}
      </ScrollView>

      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => setModalOpen(true)}
        label="Add employee"
      />

      <AddEmployeeModal
        open={modalOpen}
        plants={plants}
        onDismiss={() => setModalOpen(false)}
        onSuccess={(name) => {
          setSuccess(`Added ${name}`);
          setModalOpen(false);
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

interface AddEmployeeModalProps {
  open: boolean;
  plants: PlantDoc[];
  onDismiss: () => void;
  onSuccess: (name: string) => void;
}

function AddEmployeeModal({
  open,
  plants,
  onDismiss,
  onSuccess,
}: AddEmployeeModalProps) {
  const profile = useSession((s) => s.profile);
  const [name, setName] = useState("");
  const [role, setRole] = useState<EmployeeRole>("pickup");
  const [plantId, setPlantId] = useState<string>("");
  const [baseSalary, setBaseSalary] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPlantBound = role !== "shop_staff" && role !== "admin_staff";

  const reset = () => {
    setName("");
    setRole("pickup");
    setPlantId("");
    setBaseSalary("");
    setError(null);
  };

  const onSubmit = async () => {
    if (!profile || profile.role !== "admin") {
      setError("Admin login required.");
      return;
    }
    if (!name.trim()) {
      setError("Naam zaroori hai.");
      return;
    }
    if (isPlantBound && !plantId) {
      setError("Plant select karein.");
      return;
    }
    const baseSalaryNum = Number(baseSalary);
    if (!Number.isFinite(baseSalaryNum) || baseSalaryNum < 0) {
      setError("Salary valid hona chahiye.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await recordEmployee({
        caller: { uid: profile.uid, role: "admin", name: profile.name },
        input: {
          name: name.trim(),
          role,
          ...(isPlantBound && plantId ? { plantId } : {}),
          baseSalary: baseSalaryNum,
          joinedAt: Date.now(),
          isActive: true,
        },
      });
      onSuccess(name.trim());
      reset();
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
          if (!submitting) {
            reset();
            onDismiss();
          }
        }}
        contentContainerStyle={styles.modal}
      >
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text variant="titleMedium">Add employee</Text>

          <TextInput
            label="Name"
            value={name}
            onChangeText={setName}
            mode="outlined"
            disabled={submitting}
            style={{ marginTop: 12 }}
          />

          <Text variant="bodySmall" style={[styles.muted, { marginTop: 12 }]}>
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
              <Text variant="bodySmall" style={[styles.muted, { marginTop: 12 }]}>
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
                  .replace(/^\.(\d*)/, "0.$1"),
              )
            }
            keyboardType="decimal-pad"
            mode="outlined"
            right={<TextInput.Affix text="₹" />}
            disabled={submitting}
            style={{ marginTop: 12 }}
          />

          {error ? (
            <HelperText type="error" visible>
              {error}
            </HelperText>
          ) : null}

          <View style={styles.modalActions}>
            <Button
              onPress={() => {
                if (!submitting) {
                  reset();
                  onDismiss();
                }
              }}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              mode="contained"
              onPress={onSubmit}
              loading={submitting}
              disabled={submitting}
            >
              Add
            </Button>
          </View>
        </ScrollView>
      </Modal>
    </Portal>
  );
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

function plantName(plantId: string, plants: PlantDoc[]): string {
  return plants.find((p) => p.plantId === plantId)?.name ?? plantId;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 96 },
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
  fab: { position: "absolute", right: 16, bottom: 16 },
  muted: { opacity: 0.65 },
});
