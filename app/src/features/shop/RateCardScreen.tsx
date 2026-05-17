import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  Card,
  Chip,
  DataTable,
  Searchbar,
  Text,
} from "react-native-paper";
import {
  LAUNDRY_SERVICE_LABELS,
  RATE_CARD_CATEGORIES,
  type RateCardCategory,
  type RateCardItem,
} from "@laundry/shared";
import { formatINR } from "@/lib/money";
import { useRateCard } from "@/store/rateCard";

type Filter = RateCardCategory | "All";

const FILTERS: ReadonlyArray<Filter> = ["All", ...RATE_CARD_CATEGORIES];

export function RateCardScreen() {
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const catalog = useRateCard((s) => s.items);

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (it: RateCardItem) =>
      (filter === "All" || it.category === filter) &&
      (needle === "" || it.name.toLowerCase().includes(needle));
    const byCat = new Map<RateCardCategory, RateCardItem[]>();
    for (const it of catalog) {
      if (!matches(it)) continue;
      const arr = byCat.get(it.category) ?? [];
      arr.push(it);
      byCat.set(it.category, arr);
    }
    return RATE_CARD_CATEGORIES.flatMap((cat) => {
      const items = byCat.get(cat);
      return items && items.length > 0 ? [{ category: cat, items }] : [];
    });
  }, [filter, query, catalog]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title
          title="Rate card"
          subtitle="Prices in ₹ per unit. Tap an item to see details."
        />
        <Card.Content style={{ gap: 12 }}>
          <Searchbar
            placeholder="Search item"
            value={query}
            onChangeText={setQuery}
          />
          <View style={styles.chips}>
            {FILTERS.map((f) => (
              <Chip
                key={f}
                selected={filter === f}
                onPress={() => setFilter(f)}
                compact
              >
                {f}
              </Chip>
            ))}
          </View>
          <View style={styles.legend}>
            <Text variant="bodySmall" style={styles.muted}>
              I = {LAUNDRY_SERVICE_LABELS.ironingOnly} · W&amp;I ={" "}
              {LAUNDRY_SERVICE_LABELS.washingIroning} · DC ={" "}
              {LAUNDRY_SERVICE_LABELS.dryCleaning} · "—" = not offered
            </Text>
          </View>
        </Card.Content>
      </Card>

      {grouped.length === 0 ? (
        <Card>
          <Card.Content>
            <Text>No items match your search.</Text>
          </Card.Content>
        </Card>
      ) : (
        grouped.map(({ category, items }) => (
          <Card key={category}>
            <Card.Title title={category} subtitle={`${items.length} items`} />
            <Card.Content style={{ paddingHorizontal: 0 }}>
              <DataTable>
                <DataTable.Header>
                  <DataTable.Title style={styles.itemCol}>Item</DataTable.Title>
                  <DataTable.Title numeric style={styles.priceCol}>
                    I
                  </DataTable.Title>
                  <DataTable.Title numeric style={styles.priceCol}>
                    W&amp;I
                  </DataTable.Title>
                  <DataTable.Title numeric style={styles.priceCol}>
                    DC
                  </DataTable.Title>
                </DataTable.Header>
                {items.map((it) => (
                  <DataTable.Row key={it.itemType}>
                    <DataTable.Cell style={styles.itemCol}>
                      <View>
                        <Text variant="bodyMedium">{it.name}</Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          {it.unit}
                        </Text>
                      </View>
                    </DataTable.Cell>
                    <PriceCell value={it.ironingOnly} />
                    <PriceCell value={it.washingIroning} />
                    <PriceCell value={it.dryCleaning} />
                  </DataTable.Row>
                ))}
              </DataTable>
            </Card.Content>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

function PriceCell({ value }: { value: number | null }) {
  return (
    <DataTable.Cell numeric style={styles.priceCol}>
      {value == null ? "—" : formatINR(value)}
    </DataTable.Cell>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  legend: { paddingTop: 4 },
  muted: { opacity: 0.6 },
  itemCol: { flex: 2.2 },
  priceCol: { flex: 0.9, justifyContent: "flex-end" },
});
