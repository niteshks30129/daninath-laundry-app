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
import firestore from "@react-native-firebase/firestore";
import {
  ExpenseCategorySchema,
  ExpenseDocSchema,
  RecordExpenseInputSchema,
  type ExpenseCategory,
  type ExpenseDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { recordExpense } from "@/lib/recordExpense";
import { formatINR, round2 } from "@/lib/money";

/**
 * Admin "Expenses" screen — BLUEPRINT_v2 §20, Phase 13.
 *
 * Two parts:
 *   - Top: list of recent expenses (read live).
 *   - FAB → modal: record a new expense.
 *
 * Plant manager / shop owner access broadens in a follow-up slice once
 * the EmployeeDoc workflow lands; for V1 this is admin-only by rule.
 */

const CATEGORIES = ExpenseCategorySchema.options;
const SCOPES: ReadonlyArray<"platform" | "shop" | "plant"> = [
  "platform",
  "shop",
  "plant",
];

export function ExpensesScreen() {
  const profile = useSession((s) => s.profile);
  const [expenses, setExpenses] = useState<ExpenseDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  /* Live list — admin sees everything per rule. */
  useEffect(() => {
    const unsub = firestore()
      .collection("expenses")
      .orderBy("paidAt", "desc")
      .limit(100)
      .onSnapshot(
        (snap) => {
          setExpenses(
            snap.docs
              .map((d) => ExpenseDocSchema.safeParse(d.data()))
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

  const total = useMemo(
    () => round2(expenses.reduce((s, e) => s + e.amount, 0)),
    [expenses],
  );

  if (!profile || profile.role !== "admin") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Expenses are admin-only.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title
            title="Recent expenses"
            subtitle={`${expenses.length} entries · Total ${formatINR(total)}`}
          />
          <Card.Content style={{ gap: 6 }}>
            {loading ? (
              <ActivityIndicator />
            ) : err ? (
              <HelperText type="error" visible>
                {err}
              </HelperText>
            ) : expenses.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                No expenses recorded yet.
              </Text>
            ) : (
              expenses.map((e, idx) => (
                <View key={e.expenseId}>
                  {idx > 0 ? <Divider /> : null}
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text variant="titleSmall">
                        {labelFor(e.category)} · {e.scope}
                      </Text>
                      <Text variant="bodySmall" style={styles.muted}>
                        {new Date(e.paidAt).toLocaleString()} · {e.method}
                        {e.note ? ` · ${e.note}` : ""}
                      </Text>
                    </View>
                    <Text style={styles.amountCol}>{formatINR(e.amount)}</Text>
                  </View>
                </View>
              ))
            )}
          </Card.Content>
        </Card>
      </ScrollView>

      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => setModalOpen(true)}
        label="Add expense"
      />

      <AddExpenseModal
        open={modalOpen}
        onDismiss={() => setModalOpen(false)}
        onSuccess={(amount) => {
          setSuccess(`Recorded ${formatINR(amount)}`);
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

/* -------------------------------------------------------------------------- */

interface AddExpenseModalProps {
  open: boolean;
  onDismiss: () => void;
  onSuccess: (amount: number) => void;
}

function AddExpenseModal({ open, onDismiss, onSuccess }: AddExpenseModalProps) {
  const profile = useSession((s) => s.profile);
  const [scope, setScope] = useState<"platform" | "shop" | "plant">("platform");
  const [category, setCategory] = useState<ExpenseCategory>("misc");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [shopId, setShopId] = useState("");
  const [plantId, setPlantId] = useState("");
  const [method, setMethod] = useState<"cash" | "bank">("cash");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setScope("platform");
    setCategory("misc");
    setAmount("");
    setNote("");
    setShopId("");
    setPlantId("");
    setMethod("cash");
    setError(null);
  };

  const onSubmit = async () => {
    if (!profile || profile.role !== "admin") {
      setError("Admin login required.");
      return;
    }
    const amountNum = Number(amount);
    const payload = {
      scope,
      category,
      amount: amountNum,
      paidAt: Date.now(),
      method,
      ...(scope === "shop" && shopId.trim() ? { shopId: shopId.trim() } : {}),
      ...(scope === "plant" && plantId.trim() ? { plantId: plantId.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const parsed = RecordExpenseInputSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recordExpense({
        caller: { uid: profile.uid, role: "admin", name: profile.name },
        ...parsed.data,
      });
      onSuccess(parsed.data.amount);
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
          <Text variant="titleMedium">Add expense</Text>

          <View style={{ marginTop: 12 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Scope
            </Text>
            <View style={styles.chips}>
              {SCOPES.map((s) => (
                <Chip
                  key={s}
                  selected={scope === s}
                  onPress={() => setScope(s)}
                  compact
                  disabled={submitting}
                >
                  {s}
                </Chip>
              ))}
            </View>
          </View>

          {scope === "shop" ? (
            <TextInput
              label="Shop ID"
              value={shopId}
              onChangeText={setShopId}
              mode="outlined"
              disabled={submitting}
              style={{ marginTop: 8 }}
            />
          ) : null}
          {scope === "plant" ? (
            <TextInput
              label="Plant ID"
              value={plantId}
              onChangeText={setPlantId}
              mode="outlined"
              disabled={submitting}
              style={{ marginTop: 8 }}
            />
          ) : null}

          <View style={{ marginTop: 12 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Category
            </Text>
            <View style={styles.chips}>
              {CATEGORIES.map((c) => (
                <Chip
                  key={c}
                  selected={category === c}
                  onPress={() => setCategory(c)}
                  compact
                  disabled={submitting}
                >
                  {labelFor(c)}
                </Chip>
              ))}
            </View>
          </View>

          <TextInput
            label="Amount"
            value={amount}
            onChangeText={(v) =>
              setAmount(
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
            style={{ marginTop: 8 }}
          />

          <View style={{ marginTop: 12 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Method
            </Text>
            <View style={styles.chips}>
              <Chip
                selected={method === "cash"}
                onPress={() => setMethod("cash")}
                compact
                disabled={submitting}
              >
                Cash
              </Chip>
              <Chip
                selected={method === "bank"}
                onPress={() => setMethod("bank")}
                compact
                disabled={submitting}
              >
                Bank
              </Chip>
            </View>
          </View>

          <TextInput
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            mode="outlined"
            multiline
            disabled={submitting}
            style={{ marginTop: 8 }}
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
              disabled={submitting || !amount}
            >
              Record
            </Button>
          </View>
        </ScrollView>
      </Modal>
    </Portal>
  );
}

function labelFor(c: ExpenseCategory): string {
  switch (c) {
    case "rent":
      return "Rent";
    case "utilities":
      return "Utilities";
    case "fuel":
      return "Fuel";
    case "supplies":
      return "Supplies";
    case "salary":
      return "Salary";
    case "misc":
      return "Misc";
    case "other":
      return "Other";
  }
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
