import React, { useEffect, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  HelperText,
  Snackbar,
  Text,
} from "react-native-paper";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { PlantDocSchema, type PlantDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import { startTransitToPlant } from "@/lib/invoiceTransitions";
import type { PickupStackParamList } from "@/navigation/PickupStack";

type Nav = NativeStackNavigationProp<PickupStackParamList, "PickPlant">;
type Rt = RouteProp<PickupStackParamList, "PickPlant">;

export function PickPlantScreen() {
  const nav = useNavigation<Nav>();
  const { params } = useRoute<Rt>();
  const profile = useSession((s) => s.profile);

  const [plants, setPlants] = useState<PlantDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PlantDoc | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("plants")
      .orderBy("name")
      .onSnapshot(
        (snap) => {
          setPlants(
            snap.docs
              .map(toPlant)
              .filter((p): p is PlantDoc => p != null && p.isActive)
          );
          setLoading(false);
        },
        (err) => {
          setError(err.message);
          setLoading(false);
        }
      );
    return unsub;
  }, []);

  const onSubmit = async () => {
    if (!profile || !selected) return;
    if (profile.role !== "pickup") {
      setError("Only pickup users can assign a plant.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await startTransitToPlant({
        caller: { uid: profile.uid, role: "pickup", name: profile.name },
        invoiceId: params.invoiceId,
        plant: { plantId: selected.plantId, name: selected.name },
      });
      setSuccess(`Heading to ${selected.name}`);
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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

  return (
    <View style={styles.flex}>
      <FlatList
        data={plants}
        keyExtractor={(p) => p.plantId}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <Card style={styles.header}>
            <Card.Content>
              <Text variant="titleMedium">Pick a destination plant</Text>
              <Text variant="bodySmall" style={styles.muted}>
                The plant assignment is locked once you confirm. The plant
                team will see this invoice on their inbox.
              </Text>
            </Card.Content>
          </Card>
        }
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>
                {error ?? "No plants available. Ask admin to add one."}
              </Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            style={[styles.row, selected?.plantId === item.plantId && styles.selected]}
            onPress={() => setSelected(item)}
          >
            <Card.Content>
              <Text variant="titleMedium">{item.name}</Text>
              {item.address ? (
                <Text variant="bodySmall" style={styles.muted}>
                  {item.address}
                </Text>
              ) : null}
              {item.code ? (
                <View style={{ marginTop: 6 }}>
                  <Chip compact>{item.code}</Chip>
                </View>
              ) : null}
            </Card.Content>
          </Card>
        )}
      />
      {error ? (
        <HelperText type="error" visible style={styles.errorText}>
          {error}
        </HelperText>
      ) : null}
      <View style={styles.footer}>
        <Button
          mode="contained"
          disabled={!selected || submitting}
          loading={submitting}
          onPress={onSubmit}
        >
          {selected ? `Send to ${selected.name}` : "Pick a plant"}
        </Button>
      </View>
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

function toPlant(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PlantDoc | null {
  const parsed = PlantDocSchema.safeParse(doc.data());
  return parsed.success ? parsed.data : null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12, paddingBottom: 96 },
  header: { marginBottom: 4 },
  row: {},
  selected: { borderWidth: 2, borderColor: "#1976D2" },
  muted: { opacity: 0.7 },
  errorText: { marginHorizontal: 16 },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: "#0001" },
});
