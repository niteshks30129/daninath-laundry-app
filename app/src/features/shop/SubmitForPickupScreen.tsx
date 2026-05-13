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
import { useSession } from "@/store/session";
import { submitForPickup } from "@/lib/invoiceTransitions";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "SubmitForPickup">;
type Rt = RouteProp<ShopStackParamList, "SubmitForPickup">;

interface PickupOption {
  uid: string;
  name: string;
  email: string;
  isActive: boolean;
}

export function SubmitForPickupScreen() {
  const nav = useNavigation<Nav>();
  const { params } = useRoute<Rt>();
  const profile = useSession((s) => s.profile);

  const [options, setOptions] = useState<PickupOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PickupOption | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("users")
      .where("role", "==", "pickup")
      .onSnapshot(
        (snap) => {
          setOptions(snap.docs.map(toOption).filter((o): o is PickupOption => o != null));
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
    if (profile.role !== "shop") {
      setError("Only shop owners can submit invoices for pickup.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitForPickup({
        caller: { uid: profile.uid, role: "shop", name: profile.name },
        invoiceId: params.invoiceId,
        pickupBoy: { uid: selected.uid, name: selected.name },
      });
      setSuccess(`Assigned ${selected.name}`);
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
        data={options}
        keyExtractor={(o) => o.uid}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <Card style={styles.header}>
            <Card.Content>
              <Text variant="titleMedium">Pick a pickup boy</Text>
              <Text variant="bodySmall" style={styles.muted}>
                The chosen pickup boy will see this invoice on their list.
                Their assignment is locked once submitted.
              </Text>
            </Card.Content>
          </Card>
        }
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>
                {error ?? "No pickup users yet. Ask admin to create one."}
              </Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            style={[
              styles.row,
              !item.isActive && styles.inactive,
              selected?.uid === item.uid && styles.selected,
            ]}
            onPress={() => item.isActive && setSelected(item)}
          >
            <Card.Content>
              <Text variant="titleMedium">{item.name}</Text>
              <Text variant="bodySmall" style={styles.muted}>
                {item.email}
              </Text>
              {!item.isActive ? (
                <View style={{ marginTop: 6 }}>
                  <Chip compact icon="alert">
                    inactive
                  </Chip>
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
          {selected ? `Assign ${selected.name}` : "Pick a pickup boy"}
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

function toOption(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PickupOption | null {
  const d = doc.data();
  if (typeof d.email !== "string" || typeof d.name !== "string") return null;
  return {
    uid: doc.id,
    email: d.email,
    name: d.name,
    isActive: d.isActive === true,
  };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12, paddingBottom: 96 },
  header: { marginBottom: 4 },
  row: {},
  inactive: { opacity: 0.5 },
  selected: { borderWidth: 2, borderColor: "#1976D2" },
  muted: { opacity: 0.7 },
  errorText: { marginHorizontal: 16 },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: "#0001" },
});
