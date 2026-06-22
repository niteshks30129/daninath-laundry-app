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
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { PlantDocSchema, type PlantDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "EditPlant">;
type Rt = RouteProp<AdminStackParamList, "EditPlant">;

interface PlantOperatorOption {
  uid: string;
  name: string;
  email: string;
  plantId?: string;
}

/**
 * Admin-only edit screen for a plant. Mirror of CreatePlantScreen except:
 *   - plantId is read-only (doc id).
 *   - isActive toggle exposed.
 *   - Operator picker re-maps the user.plantId in a best-effort second
 *     write. Old operator gets plantId cleared, new operator gets it set.
 */
export function EditPlantScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<Rt>();
  const adminUid = useSession((s) => s.uid);
  const { plantId } = route.params;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [original, setOriginal] = useState<PlantDoc | null>(null);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [operatorUid, setOperatorUid] = useState("");
  const [originalOperatorUid, setOriginalOperatorUid] = useState("");
  const [operators, setOperators] = useState<PlantOperatorOption[]>([]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await firestore().doc(`plants/${plantId}`).get();
        if (cancelled) return;
        if (!snap.exists) {
          setLoadError(`Plant ${plantId} not found.`);
          setLoading(false);
          return;
        }
        const parsed = PlantDocSchema.safeParse(snap.data());
        if (!parsed.success) {
          setLoadError(`Plant ${plantId} document is malformed.`);
          setLoading(false);
          return;
        }
        const p = parsed.data;
        setOriginal(p);
        setName(p.name);
        setCode(p.code ?? "");
        setAddress(p.address ?? "");
        setIsActive(p.isActive);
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
  }, [plantId]);

  // Operators: live list of plant-role users; also pick the existing
  // operator (if any) currently assigned to this plant so the form's
  // initial selection matches.
  useEffect(() => {
    const unsub = firestore()
      .collection("users")
      .where("role", "==", "plant")
      .onSnapshot(
        (snap) => {
          const list = snap.docs
            .map(toOperator)
            .filter((o): o is PlantOperatorOption => o != null);
          setOperators(list);
          const existing = list.find((o) => o.plantId === plantId);
          if (existing) {
            setOperatorUid((prev) => (prev === "" ? existing.uid : prev));
            setOriginalOperatorUid(existing.uid);
          }
        },
        () => setOperators([])
      );
    return unsub;
  }, [plantId]);

  const dirty = useMemo(() => {
    if (!original) return false;
    return (
      name.trim() !== original.name ||
      code.trim().toUpperCase() !== (original.code ?? "") ||
      address.trim() !== (original.address ?? "") ||
      isActive !== original.isActive ||
      operatorUid !== originalOperatorUid
    );
  }, [name, code, address, isActive, operatorUid, originalOperatorUid, original]);

  const onSave = async () => {
    if (!adminUid) {
      setServerError("Admin session lost. Sign in again.");
      return;
    }
    if (!original) return;

    const next: PlantDoc = {
      plantId: original.plantId,
      name: name.trim(),
      ...(code.trim() ? { code: code.trim().toUpperCase() } : {}),
      ...(address.trim() ? { address: address.trim() } : {}),
      isActive,
      createdAt: original.createdAt,
      updatedAt: Date.now(),
    };

    const parsed = PlantDocSchema.safeParse(next);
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
      await firestore().doc(`plants/${parsed.data.plantId}`).set(parsed.data);

      // Operator re-mapping (best-effort, mirrors EditShop's owner flow).
      if (operatorUid !== originalOperatorUid) {
        try {
          const now = Date.now();
          if (originalOperatorUid) {
            await firestore().doc(`users/${originalOperatorUid}`).update({
              plantId: firestore.FieldValue.delete(),
              updatedAt: now,
            });
          }
          if (operatorUid) {
            await firestore().doc(`users/${operatorUid}`).update({
              plantId: parsed.data.plantId,
              updatedAt: now,
            });
          }
        } catch {
          // ignore — admin can fix from Manage users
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
            <Text>{loadError ?? "Plant unavailable."}</Text>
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
            title="Plant details"
            subtitle={`ID: ${original.plantId} · cannot be changed`}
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
              label="Code (optional, 2-8 uppercase)"
              value={code}
              onChange={(v) => setCode(v.toUpperCase())}
              autoCapitalize="characters"
              error={errors["code"]}
              disabled={submitting}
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
                  Inactive plants don't appear in the pickup boy's plant picker.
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
          <Card.Title title="Operator (optional)" />
          <Card.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Re-assign the plant operator. Old operator's user.plantId is
              cleared and the new operator's user.plantId is stamped.
            </Text>
            {operators.length === 0 ? (
              <Text>No plant users yet.</Text>
            ) : (
              <View style={{ gap: 6 }}>
                {operatorUid ? (
                  <Button
                    mode="text"
                    onPress={() => setOperatorUid("")}
                    disabled={submitting}
                    compact
                  >
                    Clear operator
                  </Button>
                ) : null}
                {operators.map((o) => (
                  <Button
                    key={o.uid}
                    mode={o.uid === operatorUid ? "contained" : "outlined"}
                    onPress={() =>
                      setOperatorUid(o.uid === operatorUid ? "" : o.uid)
                    }
                    disabled={submitting}
                  >
                    {o.name} · {o.email}
                    {o.plantId && o.plantId !== original.plantId
                      ? ` (already on ${o.plantId})`
                      : ""}
                  </Button>
                ))}
              </View>
            )}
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
  error?: string;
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
        mode="outlined"
        disabled={props.disabled}
        error={!!props.error}
      />
      {props.error ? <HelperText type="error">{props.error}</HelperText> : null}
    </View>
  );
}

function toOperator(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PlantOperatorOption | null {
  const d = doc.data();
  if (typeof d.email !== "string" || typeof d.name !== "string") return null;
  return {
    uid: doc.id,
    email: d.email,
    name: d.name,
    plantId: typeof d.plantId === "string" ? d.plantId : undefined,
  };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  muted: { opacity: 0.7 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
