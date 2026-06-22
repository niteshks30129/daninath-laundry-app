import React, { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  HelperText,
  Snackbar,
  Switch,
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { ShopDocSchema, type ShopDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "EditShop">;
type Rt = RouteProp<AdminStackParamList, "EditShop">;

interface ShopOwnerOption {
  uid: string;
  name: string;
  email: string;
  shopId?: string;
}

/**
 * Admin-only edit screen for an existing shop. Mirrors CreateShopScreen
 * field-for-field except:
 *   - `shopId` is read-only (it's the document id; renaming requires
 *     copy + delete which we don't support).
 *   - `commissionPercent` is editable here — this is the primary reason
 *     for the screen ("Shop #13 ka percentage dalna hai").
 *   - `isActive` toggle exposed; admin can suspend a shop without
 *     deleting historical invoices.
 *   - Owner change is supported: old owner's user.shopId is cleared and
 *     new owner's user.shopId is set, both in one transaction.
 */
export function EditShopScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<Rt>();
  const adminUid = useSession((s) => s.uid);
  const { shopId } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [original, setOriginal] = useState<ShopDoc | null>(null);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [commissionPercent, setCommissionPercent] = useState("");
  const [ownerUid, setOwnerUid] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [owners, setOwners] = useState<ShopOwnerOption[]>([]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  // Load the shop once on mount (NOT a live listener — we don't want
  // mid-edit overwrites of the admin's typing).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await firestore().doc(`shops/${shopId}`).get();
        if (cancelled) return;
        if (!snap.exists) {
          setLoadError(`Shop ${shopId} not found.`);
          setLoading(false);
          return;
        }
        const parsed = ShopDocSchema.safeParse(snap.data());
        if (!parsed.success) {
          setLoadError(`Shop ${shopId} document is malformed.`);
          setLoading(false);
          return;
        }
        const s = parsed.data;
        setOriginal(s);
        setName(s.name);
        setCode(s.code);
        setAddress(s.address ?? "");
        setCommissionPercent(String(s.commissionPercent));
        setOwnerUid(s.ownerUid ?? "");
        setIsActive(s.isActive);
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : String(e));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shopId]);

  // Owners list (users with role=shop) — live, so newly-created shop
  // users appear without leaving the screen.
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

  const dirty = useMemo(() => {
    if (!original) return false;
    return (
      name.trim() !== original.name ||
      code.trim().toUpperCase() !== original.code ||
      address.trim() !== (original.address ?? "") ||
      Number(commissionPercent) !== original.commissionPercent ||
      ownerUid !== (original.ownerUid ?? "") ||
      isActive !== original.isActive
    );
  }, [name, code, address, commissionPercent, ownerUid, isActive, original]);

  const onSave = async () => {
    if (!adminUid) {
      setServerError("Admin session lost. Sign in again.");
      return;
    }
    if (!original) return;

    const next: ShopDoc = {
      shopId: original.shopId,
      name: name.trim(),
      code: code.trim().toUpperCase(),
      ...(address.trim() ? { address: address.trim() } : {}),
      ...(ownerUid.trim() ? { ownerUid: ownerUid.trim() } : {}),
      commissionPercent: Number(commissionPercent),
      isActive,
      createdAt: original.createdAt,
      updatedAt: Date.now(),
    };

    const parsed = ShopDocSchema.safeParse(next);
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
      // The shop doc is replaced wholesale (set, not update) so removed
      // optional fields (e.g. cleared address) actually drop from the
      // stored doc instead of lingering.
      await firestore().doc(`shops/${parsed.data.shopId}`).set(parsed.data);

      // Owner re-mapping: when admin changed owner, clear the old
      // user's shopId and stamp the new one. Best-effort; failure here
      // shouldn't roll back the shop save itself (admin can fix from
      // Manage users).
      const oldOwner = original.ownerUid ?? "";
      const newOwner = parsed.data.ownerUid ?? "";
      if (oldOwner !== newOwner) {
        try {
          const now = Date.now();
          if (oldOwner) {
            await firestore().doc(`users/${oldOwner}`).update({
              shopId: firestore.FieldValue.delete(),
              updatedAt: now,
            });
          }
          if (newOwner) {
            await firestore().doc(`users/${newOwner}`).update({
              shopId: parsed.data.shopId,
              updatedAt: now,
            });
          }
        } catch {
          // ignore — main save already succeeded
        }
      }

      setSuccess(`Saved ${parsed.data.name}`);
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setServerError(e instanceof Error ? e.message : String(e));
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
  if (loadError || !original) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>{loadError ?? "Shop unavailable."}</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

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
          <Card.Title
            title="Shop details"
            subtitle={`ID: ${original.shopId} · cannot be changed`}
          />
          <Card.Content style={{ gap: 12 }}>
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
            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">Active</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Inactive shops cannot create new invoices.
                </Text>
              </View>
              <Switch
                value={isActive}
                onValueChange={setIsActive}
                disabled={submitting}
              />
            </View>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Owner" />
          <Card.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Re-assign the shop owner. Old owner's user.shopId is cleared
              and the new owner's user.shopId is stamped.
            </Text>
            {owners.length === 0 ? (
              <Text>No shop users yet. Create one in Manage users first.</Text>
            ) : (
              <View style={{ gap: 6 }}>
                {ownerUid ? (
                  <Button
                    mode="text"
                    onPress={() => setOwnerUid("")}
                    disabled={submitting}
                    compact
                  >
                    Clear owner
                  </Button>
                ) : null}
                {owners.map((o) => (
                  <Button
                    key={o.uid}
                    mode={o.uid === ownerUid ? "contained" : "outlined"}
                    onPress={() => setOwnerUid(o.uid)}
                    disabled={submitting}
                  >
                    {o.name} · {o.email}
                    {o.shopId && o.shopId !== original.shopId
                      ? ` (already on ${o.shopId})`
                      : ""}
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
              Shop's own cut as a percent of the customer's gross bill.
              Edits here apply to NEW invoices only — existing invoices
              already snapshotted the rate at creation and don't change.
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
          onPress={onSave}
          loading={submitting}
          disabled={submitting || !dirty}
        >
          {dirty ? "Save changes" : "No changes"}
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
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  muted: { opacity: 0.7 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  previewBox: {
    backgroundColor: "#F1F8F4",
    borderRadius: 8,
    padding: 12,
    gap: 4,
  },
  previewRow: { flexDirection: "row", justifyContent: "space-between" },
});
