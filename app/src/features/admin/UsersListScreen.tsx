import React, { useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  FAB,
  IconButton,
  Snackbar,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { Role, RoleSchema } from "@laundry/shared";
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
      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={2500}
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
});
