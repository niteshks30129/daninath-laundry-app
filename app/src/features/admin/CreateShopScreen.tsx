import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  Button,
  Card,
  HelperText,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { ShopDocSchema } from "@laundry/shared";
import { useSession } from "@/store/session";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "CreateShop">;

interface ShopOwnerOption {
  uid: string;
  name: string;
  email: string;
  shopId?: string;
}

export function CreateShopScreen() {
  const nav = useNavigation<Nav>();
  const adminUid = useSession((s) => s.uid);

  const [shopId, setShopId] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [commissionPercent, setCommissionPercent] = useState("");
  const [ownerUid, setOwnerUid] = useState("");
  const [owners, setOwners] = useState<ShopOwnerOption[]>([]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("users")
      .where("role", "==", "shop")
      .onSnapshot(
        (snap) =>
          setOwners(
            snap.docs.map((d) => toOwner(d)).filter((o): o is ShopOwnerOption => o != null)
          ),
        () => setOwners([])
      );
    return unsub;
  }, []);

  const onSubmit = async () => {
    if (!adminUid) {
      setServerError("Admin session lost. Sign in again.");
      return;
    }

    const payload = {
      shopId: shopId.trim(),
      name: name.trim(),
      code: code.trim().toUpperCase(),
      ...(address.trim() ? { address: address.trim() } : {}),
      // Only include ownerUid when the admin picked one. Omitted = shop
      // created without an owner (assign later).
      ...(ownerUid.trim() ? { ownerUid: ownerUid.trim() } : {}),
      commissionPercent: Number(commissionPercent),
      isActive: true,
      createdAt: Date.now(),
    };

    const parsed = ShopDocSchema.safeParse(payload);
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (!e[key]) e[key] = issue.message;
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setServerError(null);
    setSubmitting(true);
    try {
      // Document id IS the shopId so rules can compare path == data.
      await firestore().doc(`shops/${parsed.data.shopId}`).set(parsed.data);
      // Mirror the shopId onto the chosen owner's user doc so the shop user
      // sees their shop in createInvoice. Skipped when no owner was set.
      if (parsed.data.ownerUid) {
        try {
          await firestore().doc(`users/${parsed.data.ownerUid}`).update({
            shopId: parsed.data.shopId,
            updatedAt: Date.now(),
          });
        } catch {
          // ignore — surfacing this would obscure the main success
        }
      }
      setSuccess(`Created ${parsed.data.name}`);
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setServerError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <Card>
          <Card.Title title="Shop details" />
          <Card.Content style={{ gap: 12 }}>
            <Field
              label="Shop ID (e.g. S1, andheri-east)"
              value={shopId}
              onChange={(v) => setShopId(v)}
              autoCapitalize="none"
              error={errors["shopId"]}
              disabled={submitting}
            />
            <Field
              label="Display name"
              value={name}
              onChange={setName}
              error={errors["name"]}
              disabled={submitting}
            />
            <Field
              label="Code (2-8 uppercase, e.g. DNL01)"
              value={code}
              onChange={(v) => setCode(v.toUpperCase())}
              autoCapitalize="characters"
              error={errors["code"]}
              disabled={submitting}
              helper="Used in invoice numbers like DNL01-2026-000123"
            />
            <Field
              label="Address (optional)"
              value={address}
              onChange={setAddress}
              error={errors["address"]}
              disabled={submitting}
            />
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Owner" />
          <Card.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Pick an existing user with role=shop. Their shopId will be set
              to the shop you create here.
            </Text>
            {owners.length === 0 ? (
              <Text>No shop users yet. Create one in Manage users first.</Text>
            ) : (
              <View style={{ gap: 6 }}>
                {owners.map((o) => (
                  <Button
                    key={o.uid}
                    mode={o.uid === ownerUid ? "contained" : "outlined"}
                    onPress={() => setOwnerUid(o.uid)}
                    disabled={submitting}
                  >
                    {o.name} · {o.email}
                    {o.shopId ? ` (already on ${o.shopId})` : ""}
                  </Button>
                ))}
              </View>
            )}
            {errors["ownerUid"] ? (
              <HelperText type="error">{errors["ownerUid"]}</HelperText>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Shop commission" />
          <Card.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Shop's own cut as a percent of the customer's gross bill. The
              platform receives the remainder. Example: 15% means on a
              ₹1000 bill the shop keeps ₹150 and ₹850 is owed to the
              platform. Locked-in on each invoice at creation time, so
              later edits won't retro-affect older invoices.
            </Text>
            <Field
              label="Shop commission (%)"
              value={commissionPercent}
              onChange={(v) => setCommissionPercent(v.replace(/[^0-9.]/g, ""))}
              keyboardType="decimal-pad"
              error={errors["commissionPercent"]}
              disabled={submitting}
              helper="0 – 100"
            />
            <CommissionPreview commissionPercent={commissionPercent} />
          </Card.Content>
        </Card>

        {serverError ? (
          <HelperText type="error" visible>
            {serverError}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          onPress={onSubmit}
          loading={submitting}
          disabled={submitting}
        >
          Create shop
        </Button>
      </ScrollView>

      <Snackbar
        visible={!!success}
        onDismiss={() => setSuccess(null)}
        duration={2500}
      >
        {success ?? ""}
      </Snackbar>
    </KeyboardAvoidingView>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  keyboardType?: "default" | "phone-pad" | "decimal-pad" | "number-pad";
  error?: string;
  helper?: string;
  disabled?: boolean;
}

function Field(props: FieldProps) {
  return (
    <View>
      <TextInput
        label={props.label}
        value={props.value}
        onChangeText={props.onChange}
        autoCapitalize={props.autoCapitalize ?? "sentences"}
        autoCorrect={false}
        keyboardType={props.keyboardType ?? "default"}
        mode="outlined"
        disabled={props.disabled}
        error={!!props.error}
      />
      {props.error ? (
        <HelperText type="error">{props.error}</HelperText>
      ) : props.helper ? (
        <HelperText type="info">{props.helper}</HelperText>
      ) : null}
    </View>
  );
}

function CommissionPreview({ commissionPercent }: { commissionPercent: string }) {
  const pct = Number(commissionPercent);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  const sample = 1000;
  const shopCut = Math.round(((sample * pct) / 100) * 100) / 100;
  const platformCut = Math.round((sample - shopCut) * 100) / 100;
  return (
    <View style={styles.previewBox}>
      <Text variant="bodySmall" style={styles.muted}>
        Example on ₹1,000 invoice:
      </Text>
      <View style={styles.previewRow}>
        <Text>Shop keeps</Text>
        <Text style={{ fontWeight: "700" }}>₹{shopCut}</Text>
      </View>
      <View style={styles.previewRow}>
        <Text>Platform receives</Text>
        <Text style={{ fontWeight: "700" }}>₹{platformCut}</Text>
      </View>
    </View>
  );
}

function toOwner(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): ShopOwnerOption | null {
  const d = doc.data();
  if (typeof d.email !== "string" || typeof d.name !== "string") return null;
  return {
    uid: doc.id,
    email: d.email,
    name: d.name,
    shopId: typeof d.shopId === "string" ? d.shopId : undefined,
  };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  muted: { opacity: 0.7 },
  previewBox: {
    backgroundColor: "#F1F8F4",
    borderRadius: 8,
    padding: 12,
    gap: 4,
  },
  previewRow: { flexDirection: "row", justifyContent: "space-between" },
});
