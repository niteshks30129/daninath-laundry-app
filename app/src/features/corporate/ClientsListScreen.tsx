import React, { useEffect, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  FAB,
  IconButton,
  Searchbar,
  Snackbar,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import { ClientDocSchema, type ClientDoc } from "@laundry/shared";
import type { AdminStackParamList } from "@/navigation/AdminStack";
import { setClientActive } from "@/lib/recordClient";

type Nav = NativeStackNavigationProp<AdminStackParamList, "ClientsList">;

/**
 * Admin corporate-client directory. Tap a row → edit. FAB → new client.
 * Activation toggle controls whether the client appears in CreateQuotation
 * picker (soft-delete pattern).
 */
export function ClientsListScreen() {
  const nav = useNavigation<Nav>();

  const [rows, setRows] = useState<ClientDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [snack, setSnack] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("clients")
      .orderBy("name")
      .onSnapshot(
        (snap) => {
          const out: ClientDoc[] = [];
          for (const d of snap.docs) {
            const parsed = ClientDocSchema.safeParse(d.data());
            if (parsed.success) out.push(parsed.data);
          }
          setRows(out);
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, []);

  const filtered = rows.filter((c) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      c.name.toLowerCase().includes(needle) ||
      c.companyName?.toLowerCase().includes(needle) ||
      c.mobile.includes(needle)
    );
  });

  const toggleActive = async (c: ClientDoc) => {
    setBusyId(c.clientId);
    try {
      await setClientActive(c.clientId, !c.isActive);
      setSnack(c.isActive ? "Client deactivated" : "Client activated");
    } catch (e) {
      setSnack(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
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
      <View style={styles.searchWrap}>
        <Searchbar
          placeholder="Search by name / company / mobile"
          value={query}
          onChangeText={setQuery}
        />
      </View>
      <FlatList
        data={filtered}
        keyExtractor={(c) => c.clientId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>
                {error ??
                  (rows.length === 0
                    ? "Koi client nahi hai. + tap karke first client add karein."
                    : "Search se koi client match nahi hua.")}
              </Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            style={[styles.row, !item.isActive && styles.inactive]}
            onPress={() =>
              nav.navigate("EditClient", { clientId: item.clientId })
            }
          >
            <Card.Content>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium">{item.name}</Text>
                  {item.companyName ? (
                    <Text variant="bodySmall" style={styles.muted}>
                      {item.companyName}
                    </Text>
                  ) : null}
                  <Text variant="bodySmall" style={styles.muted}>
                    {item.mobile}
                    {item.email ? ` · ${item.email}` : ""}
                  </Text>
                </View>
                <IconButton
                  icon={item.isActive ? "account-cancel" : "account-check"}
                  loading={busyId === item.clientId}
                  disabled={busyId === item.clientId}
                  onPress={() => toggleActive(item)}
                  accessibilityLabel={
                    item.isActive ? "Deactivate" : "Activate"
                  }
                />
              </View>
              <View style={styles.chips}>
                {item.gstin ? <Chip compact icon="identifier">GST</Chip> : null}
                {item.stateCode ? (
                  <Chip compact icon="map-marker">State {item.stateCode}</Chip>
                ) : null}
                {!item.isActive ? (
                  <Chip compact icon="alert">inactive</Chip>
                ) : null}
              </View>
            </Card.Content>
          </Card>
        )}
      />
      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => nav.navigate("EditClient", {})}
        label="New client"
      />
      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={2200}
      >
        {snack ?? ""}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  searchWrap: { padding: 12, paddingBottom: 0 },
  list: { padding: 12, gap: 10, paddingBottom: 96 },
  row: {},
  rowTop: { flexDirection: "row", alignItems: "center" },
  inactive: { opacity: 0.55 },
  muted: { opacity: 0.65 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  fab: { position: "absolute", right: 16, bottom: 24 },
});
