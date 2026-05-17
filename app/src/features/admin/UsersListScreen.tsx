import React, { useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  FAB,
  IconButton,
  Portal,
  Snackbar,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { PlantDocSchema, Role, RoleSchema } from "@laundry/shared";
import { sendPasswordReset } from "@/auth/actions";
import type { AdminStackParamList } from "@/navigation/AdminStack";

interface UserRow {
  uid: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  shopId?: string;
  plantId?: string;
}

interface PlantOption {
  plantId: string;
  name: string;
}

type Nav = NativeStackNavigationProp<AdminStackParamList, "UsersList">;

const ROLE_COLOR: Record<Role, string> = {
  admin: "#6A1B9A",
  shop: "#1565C0",
  pickup: "#2E7D32",
  plant: "#EF6C00",
};

export function UsersListScreen() {
  const nav = useNavigation<Nav>();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetSending, setResetSending] = useState(false);

  // Plant-assignment dialog (Fix: pickup users were created without plantId,
  // which blocked the Deposit-at-plant flow. Admin can now set/change it
  // from this list without re-creating the user.)
  const [plantTarget, setPlantTarget] = useState<UserRow | null>(null);
  const [plantPick, setPlantPick] = useState<string>("");
  const [plantSaving, setPlantSaving] = useState(false);
  const [plants, setPlants] = useState<PlantOption[]>([]);

  useEffect(() => {
    const unsub = firestore()
      .collection("users")
      .orderBy("name")
      .onSnapshot(
        (snap) => {
          setRows(snap.docs.map(toRow).filter((r): r is UserRow => r != null));
          setLoading(false);
        },
        (err) => {
          setError(err.message);
          setLoading(false);
        }
      );
    return unsub;
  }, []);

  useEffect(() => {
    const unsub = firestore()
      .collection("plants")
      .onSnapshot(
        (snap) =>
          setPlants(
            snap.docs
              .map(toPlant)
              .filter((p): p is PlantOption => p != null)
              .sort((a, b) => a.name.localeCompare(b.name))
          ),
        () => setPlants([])
      );
    return unsub;
  }, []);

  const setActive = async (uid: string, isActive: boolean) => {
    setBusy(uid);
    try {
      await firestore().doc(`users/${uid}`).update({
        isActive,
        updatedAt: Date.now(),
      });
      setSnack(isActive ? "User activated" : "User deactivated");
    } catch (e) {
      setSnack(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const confirmReset = async () => {
    if (!resetTarget) return;
    setResetSending(true);
    try {
      await sendPasswordReset(resetTarget.email);
      setSnack(`Reset link sent to ${resetTarget.email}`);
      setResetTarget(null);
    } catch (e) {
      setSnack(e instanceof Error ? e.message : String(e));
    } finally {
      setResetSending(false);
    }
  };

  const openPlantDialog = (user: UserRow) => {
    setPlantTarget(user);
    setPlantPick(user.plantId ?? "");
  };

  const confirmPlant = async () => {
    if (!plantTarget) return;
    if (!plantPick) {
      setSnack("Pehle plant pick karein");
      return;
    }
    setPlantSaving(true);
    try {
      await firestore().doc(`users/${plantTarget.uid}`).update({
        plantId: plantPick,
        updatedAt: Date.now(),
      });
      setSnack(`Plant ${plantPick} assigned to ${plantTarget.name}`);
      setPlantTarget(null);
    } catch (e) {
      setSnack(e instanceof Error ? e.message : String(e));
    } finally {
      setPlantSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.uid}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={() => undefined} />
        }
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>{error ?? "No users yet. Tap + to create one."}</Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card style={[styles.row, !item.isActive && styles.inactive]}>
            <Card.Content>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium">{item.name}</Text>
                  <Text variant="bodySmall" style={styles.email}>
                    {item.email}
                  </Text>
                </View>
                {item.role === "pickup" || item.role === "plant" ? (
                  <IconButton
                    icon="factory"
                    onPress={() => openPlantDialog(item)}
                    accessibilityLabel={`Assign plant for ${item.name}`}
                  />
                ) : null}
                <IconButton
                  icon="lock-reset"
                  onPress={() => setResetTarget(item)}
                  accessibilityLabel={`Send password reset email to ${item.name}`}
                />
                <IconButton
                  icon={item.isActive ? "account-cancel" : "account-check"}
                  loading={busy === item.uid}
                  disabled={busy === item.uid}
                  onPress={() => setActive(item.uid, !item.isActive)}
                  accessibilityLabel={
                    item.isActive ? "Deactivate user" : "Activate user"
                  }
                />
              </View>
              <View style={styles.chips}>
                <Chip
                  compact
                  style={{ backgroundColor: ROLE_COLOR[item.role] + "22" }}
                  textStyle={{ color: ROLE_COLOR[item.role] }}
                >
                  {item.role}
                </Chip>
                {item.shopId ? (
                  <Chip compact icon="store">
                    {item.shopId}
                  </Chip>
                ) : null}
                {item.plantId ? (
                  <Chip compact icon="factory">
                    {item.plantId}
                  </Chip>
                ) : null}
                {!item.isActive ? (
                  <Chip compact icon="alert">
                    inactive
                  </Chip>
                ) : null}
              </View>
            </Card.Content>
          </Card>
        )}
      />
      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => nav.navigate("CreateUser")}
        label="New user"
      />
      <Portal>
        <Dialog
          visible={!!resetTarget}
          onDismiss={() => (resetSending ? undefined : setResetTarget(null))}
        >
          <Dialog.Title>Send password reset email?</Dialog.Title>
          <Dialog.Content>
            <Text>
              An email with a link to choose a new password will be sent to{" "}
              <Text style={{ fontWeight: "700" }}>
                {resetTarget?.email}
              </Text>
              . You will not see or set the new password.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setResetTarget(null)} disabled={resetSending}>
              Cancel
            </Button>
            <Button
              mode="contained"
              onPress={confirmReset}
              loading={resetSending}
              disabled={resetSending}
            >
              Send link
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog
          visible={!!plantTarget}
          onDismiss={() => (plantSaving ? undefined : setPlantTarget(null))}
        >
          <Dialog.Title>
            {plantTarget?.role === "pickup"
              ? "Assign home plant"
              : "Assign plant"}
          </Dialog.Title>
          <Dialog.Content>
            <Text style={styles.dialogIntro}>
              {plantTarget?.name} ko jis plant se link karna hai wo pick karein.
              {plantTarget?.role === "pickup"
                ? " Pickup boy is plant ke shops pe jaayega aur waapas yahin deposit karega."
                : ""}
            </Text>
            {plants.length === 0 ? (
              <Text>No plants yet. Create one in Manage plants first.</Text>
            ) : (
              <View style={styles.chips}>
                {plants.map((p) => (
                  <Chip
                    key={p.plantId}
                    selected={plantPick === p.plantId}
                    onPress={() => setPlantPick(p.plantId)}
                    disabled={plantSaving}
                    icon="factory"
                  >
                    {p.name} · {p.plantId}
                  </Chip>
                ))}
              </View>
            )}
          </Dialog.Content>
          <Dialog.Actions>
            <Button
              onPress={() => setPlantTarget(null)}
              disabled={plantSaving}
            >
              Cancel
            </Button>
            <Button
              mode="contained"
              onPress={confirmPlant}
              loading={plantSaving}
              disabled={plantSaving || !plantPick || plants.length === 0}
            >
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={3500}
      >
        {snack ?? ""}
      </Snackbar>
    </View>
  );
}

function toRow(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): UserRow | null {
  const d = doc.data();
  const role = RoleSchema.safeParse(d.role);
  if (!role.success || typeof d.email !== "string" || typeof d.name !== "string") {
    return null;
  }
  return {
    uid: doc.id,
    email: d.email,
    name: d.name,
    role: role.data,
    isActive: d.isActive === true,
    shopId: typeof d.shopId === "string" ? d.shopId : undefined,
    plantId: typeof d.plantId === "string" ? d.plantId : undefined,
  };
}

function toPlant(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PlantOption | null {
  const parsed = PlantDocSchema.safeParse(doc.data());
  if (!parsed.success || !parsed.data.isActive) return null;
  return { plantId: parsed.data.plantId, name: parsed.data.name };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12, paddingBottom: 96 },
  row: {},
  rowTop: { flexDirection: "row", alignItems: "center" },
  inactive: { opacity: 0.55 },
  email: { opacity: 0.7 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  fab: { position: "absolute", right: 16, bottom: 24 },
  dialogIntro: { marginBottom: 12, opacity: 0.8 },
});
