import React, { useEffect, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  FAB,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { ShopDocSchema, type ShopDoc } from "@laundry/shared";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "ShopsList">;

export function ShopsListScreen() {
  const nav = useNavigation<Nav>();
  const [rows, setRows] = useState<ShopDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("shops")
      .orderBy("name")
      .onSnapshot(
        (snap) => {
          setRows(snap.docs.map(toShop).filter((r): r is ShopDoc => r != null));
          setLoading(false);
        },
        (err) => {
          setError(err.message);
          setLoading(false);
        }
      );
    return unsub;
  }, []);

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
        keyExtractor={(s) => s.shopId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>{error ?? "No shops yet. Tap + to create one."}</Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            style={[styles.row, !item.isActive && styles.inactive]}
            onPress={() => nav.navigate("EditShop", { shopId: item.shopId })}
          >
            <Card.Content>
              <Text variant="titleMedium">{item.name}</Text>
              <Text variant="bodySmall" style={styles.muted}>
                {item.shopId} · code {item.code}
              </Text>
              <View style={styles.chips}>
                <Chip compact icon="percent">
                  {item.commissionPercent}% shop cut
                </Chip>
                {!item.isActive ? (
                  <Chip compact icon="alert">
                    inactive
                  </Chip>
                ) : null}
                <Chip compact icon="pencil">
                  Edit
                </Chip>
              </View>
            </Card.Content>
          </Card>
        )}
      />
      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => nav.navigate("CreateShop")}
        label="New shop"
      />
    </View>
  );
}

function toShop(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): ShopDoc | null {
  const parsed = ShopDocSchema.safeParse(doc.data());
  return parsed.success ? parsed.data : null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12, paddingBottom: 96 },
  row: {},
  inactive: { opacity: 0.55 },
  muted: { opacity: 0.7 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  fab: { position: "absolute", right: 16, bottom: 24 },
});
