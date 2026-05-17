import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import firestore from "@react-native-firebase/firestore";
import {
  WalletDocSchema,
  WalletEntryDocSchema,
  WalletEntryReasonSchema,
  type WalletDoc,
  type WalletEntryDoc,
  type WalletEntryReason,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import {
  recordWalletEntry,
  normalisePhoneToWalletId,
} from "@/lib/recordWalletEntry";
import { formatINR, round2 } from "@/lib/money";

/**
 * Admin customer-wallet screen (BLUEPRINT_v2 §20).
 *
 * Look up by customer phone (digits only — normalised to walletId).
 * Shows current balance + entry history + lets admin record any
 * credit/debit/refund/adjustment. Customers don't see this directly;
 * shop-side wallet integration comes in a later slice.
 */

const REASONS = WalletEntryReasonSchema.options;

export function CustomerWalletScreen() {
  const profile = useSession((s) => s.profile);
  const [phone, setPhone] = useState("");
  const [walletId, setWalletId] = useState<string | null>(null);
  const [wallet, setWallet] = useState<WalletDoc | null>(null);
  const [entries, setEntries] = useState<WalletEntryDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  /* live wallet doc + entries when walletId is set */
  useEffect(() => {
    if (!walletId) {
      setWallet(null);
      setEntries([]);
      setNotFound(false);
      return;
    }
    setLoading(true);
    const unsubWallet = firestore()
      .doc(`wallets/${walletId}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setWallet(null);
            setNotFound(true);
          } else {
            const parsed = WalletDocSchema.safeParse(snap.data());
            setWallet(parsed.success ? parsed.data : null);
            setNotFound(false);
          }
          setLoading(false);
        },
        (e) => {
          setErr(e.message);
          setLoading(false);
        },
      );
    const unsubEntries = firestore()
      .collection(`wallets/${walletId}/entries`)
      .orderBy("at", "desc")
      .limit(50)
      .onSnapshot(
        (snap) =>
          setEntries(
            snap.docs
              .map((d) => WalletEntryDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : [])),
          ),
        () => setEntries([]),
      );
    return () => {
      unsubWallet();
      unsubEntries();
    };
  }, [walletId]);

  const onLookup = () => {
    const id = normalisePhoneToWalletId(phone);
    if (id.length < 7) {
      setErr("Phone digits kam hain.");
      return;
    }
    setErr(null);
    setWalletId(id);
  };

  if (!profile || profile.role !== "admin") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Wallet admin se manage hota hai.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title
          title="Customer wallet"
          subtitle="Phone se lookup karein (digits only)"
        />
        <Card.Content style={{ gap: 8 }}>
          <TextInput
            label="Phone (or wallet id)"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            mode="outlined"
          />
          <Button mode="contained" icon="magnify" onPress={onLookup}>
            Lookup
          </Button>
          {walletId ? (
            <Text variant="bodySmall" style={styles.muted}>
              Wallet id: {walletId}
            </Text>
          ) : null}
          {err ? (
            <HelperText type="error" visible>
              {err}
            </HelperText>
          ) : null}
        </Card.Content>
      </Card>

      {loading ? <ActivityIndicator /> : null}

      {walletId && !loading ? (
        <>
          <Card style={[styles.heroCard, balanceColor(wallet?.balance ?? 0)]}>
            <Card.Content style={{ gap: 4 }}>
              <Text variant="labelLarge" style={styles.heroLabel}>
                Current balance
              </Text>
              <Text variant="displaySmall" style={styles.heroAmount}>
                {formatINR(wallet?.balance ?? 0)}
              </Text>
              <Text variant="bodySmall" style={styles.heroSub}>
                {(wallet?.balance ?? 0) > 0
                  ? "Store credit (customer ke favour mein)"
                  : (wallet?.balance ?? 0) < 0
                    ? "Customer dues (customer owes)"
                    : "Zero balance"}
                {notFound ? "  ·  New wallet — first entry will create it" : ""}
              </Text>
            </Card.Content>
          </Card>

          <AdjustForm
            walletId={walletId}
            onSuccess={() => undefined}
          />

          <Card>
            <Card.Title
              title="Entries"
              subtitle={`${entries.length} most-recent`}
            />
            <Card.Content style={{ gap: 4 }}>
              {entries.length === 0 ? (
                <Text variant="bodySmall" style={styles.muted}>
                  Koi entry nahi.
                </Text>
              ) : (
                entries.map((e, idx) => (
                  <View key={e.entryId}>
                    {idx > 0 ? <Divider /> : null}
                    <View style={styles.row}>
                      <View style={{ flex: 1 }}>
                        <Text variant="titleSmall">
                          {labelForReason(e.reason)}
                        </Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          {new Date(e.at).toLocaleString()} · balance after{" "}
                          {formatINR(e.balanceAfter)}
                          {e.remarks ? `\n${e.remarks}` : ""}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.amountCol,
                          e.delta > 0 ? styles.deltaPos : styles.deltaNeg,
                        ]}
                      >
                        {e.delta > 0 ? "+" : ""}
                        {formatINR(e.delta)}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </Card.Content>
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

interface AdjustFormProps {
  walletId: string;
  onSuccess: () => void;
}

function AdjustForm({ walletId, onSuccess }: AdjustFormProps) {
  const profile = useSession((s) => s.profile);
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<WalletEntryReason>("topup");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onSubmit = async () => {
    if (!profile || profile.role !== "admin") {
      setError("Admin login required.");
      return;
    }
    const raw = Number(amount);
    if (!Number.isFinite(raw) || raw <= 0) {
      setError("Amount valid hona chahiye.");
      return;
    }
    const delta = direction === "credit" ? round2(raw) : round2(-raw);
    setSubmitting(true);
    setError(null);
    try {
      const result = await recordWalletEntry({
        caller: { uid: profile.uid, role: "admin", name: profile.name },
        customerId: walletId,
        delta,
        reason,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      setSuccess(`Updated. New balance: ${formatINR(result.newBalance)}`);
      setAmount("");
      setRemarks("");
      onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <Card.Title title="Adjust wallet" />
      <Card.Content style={{ gap: 8 }}>
        <View style={styles.chips}>
          <Chip
            selected={direction === "credit"}
            onPress={() => setDirection("credit")}
            compact
            icon="plus"
            disabled={submitting}
          >
            Credit
          </Chip>
          <Chip
            selected={direction === "debit"}
            onPress={() => setDirection("debit")}
            compact
            icon="minus"
            disabled={submitting}
          >
            Debit
          </Chip>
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
        />
        <Text variant="bodySmall" style={styles.muted}>
          Reason
        </Text>
        <View style={styles.chips}>
          {REASONS.map((r) => (
            <Chip
              key={r}
              selected={reason === r}
              onPress={() => setReason(r)}
              compact
              disabled={submitting}
            >
              {labelForReason(r)}
            </Chip>
          ))}
        </View>
        <TextInput
          label="Remarks (optional)"
          value={remarks}
          onChangeText={setRemarks}
          mode="outlined"
          multiline
          disabled={submitting}
        />
        {error ? (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        ) : null}
        <Button
          mode="contained"
          onPress={onSubmit}
          loading={submitting}
          disabled={submitting || !amount}
        >
          {direction === "credit" ? "Credit wallet" : "Debit wallet"}
        </Button>
      </Card.Content>
      <Snackbar
        visible={!!success}
        onDismiss={() => setSuccess(null)}
        duration={2500}
      >
        {success ?? ""}
      </Snackbar>
    </Card>
  );
}

function labelForReason(r: WalletEntryReason): string {
  switch (r) {
    case "topup":
      return "Top-up";
    case "invoice_payment":
      return "Invoice payment";
    case "refund":
      return "Refund";
    case "manual_adjust":
      return "Manual adjust";
    case "loyalty_bonus":
      return "Loyalty bonus";
  }
}

function balanceColor(balance: number) {
  if (balance > 0) return { backgroundColor: "#0d7d4e" };
  if (balance < 0) return { backgroundColor: "#B23A3A" };
  return { backgroundColor: "#555" };
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  deltaPos: { color: "#0d7d4e" },
  deltaNeg: { color: "#B23A3A" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  heroCard: { backgroundColor: "#555" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  heroSub: { color: "#E3F2FD", opacity: 0.85 },
  muted: { opacity: 0.65 },
});
