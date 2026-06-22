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
import { PlantDocSchema, type PlantDoc } from "@laundry/shared";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "PlantsList">;

export function PlantsListScreen() {
  const nav = useNavigation<Nav>();
  const [rows, setRows] = useState<PlantDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("plants")
      .orderBy("name")
      .onSnapshot(
        (snap) => {
          setRows(snap.docs.map(toPlant).filter((r): r is PlantDoc => r != null));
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
        keyExtractor={(p) => p.plantId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>{error ?? "No plants yet. Tap + to create one."}</Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            style={[styles.row, !item.isActive && styles.inactive]}
            onPress={() => nav.navigate("EditPlant", { plantId: item.plantId })}
          >
            <Card.Content>
              <Text variant="titleMedium">{item.name}</Text>
              <Text variant="bodySmall" style={styles.muted}>
                {item.plantId}
                {item.code ? ` · ${item.code}` : ""}
              </Text>
              {item.address ? (
                <Text variant="bodySmall" style={styles.muted}>
                  {item.address}
                </Text>
              ) : null}
              <View style={styles.chips}>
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
        onPress={() => nav.navigate("CreatePlant")}
        label="New plant"
      />
    </View>
  );
}

function toPlant(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PlantDoc | null {
  const parsed = PlantDocSchema.safeParse(doc.data());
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
