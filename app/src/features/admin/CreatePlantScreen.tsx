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
import { PlantDocSchema } from "@laundry/shared";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "CreatePlant">;

interface PlantOwnerOption {
  uid: string;
  name: string;
  email: string;
  plantId?: string;
}

export function CreatePlantScreen() {
  const nav = useNavigation<Nav>();

  const [plantId, setPlantId] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [ownerUid, setOwnerUid] = useState("");
  const [owners, setOwners] = useState<PlantOwnerOption[]>([]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsub = firestore()
      .collection("users")
      .where("role", "==", "plant")
      .onSnapshot(
        (snap) =>
          setOwners(
            snap.docs.map(toOwner).filter((o): o is PlantOwnerOption => o != null)
          ),
        () => setOwners([])
      );
    return unsub;
  }, []);

  const onSubmit = async () => {
    const payload = {
      plantId: plantId.trim(),
      name: name.trim(),
      ...(code.trim() ? { code: code.trim().toUpperCase() } : {}),
      ...(address.trim() ? { address: address.trim() } : {}),
      isActive: true,
      createdAt: Date.now(),
    };
    const parsed = PlantDocSchema.safeParse(payload);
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
      // Mirror the plantId onto the chosen owner's user doc, if any. This
      // second write is best-effort; admin can fix it manually.
      if (ownerUid.trim()) {
        try {
          await firestore().doc(`users/${ownerUid.trim()}`).update({
            plantId: parsed.data.plantId,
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
          <Card.Title title="Plant details" />
          <Card.Content style={{ gap: 12 }}>
            <Field
              label="Plant ID (e.g. P1, andheri-east)"
              value={plantId}
              onChange={setPlantId}
              autoCapitalize="none"
              error={errors["plantId"]}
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
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Operator (optional)" />
          <Card.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.muted}>
              Optional: pick a user with role=plant. Their plantId will be
              set to the plant you create here.
            </Text>
            {owners.length === 0 ? (
              <Text>No plant users yet.</Text>
            ) : (
              <View style={{ gap: 6 }}>
                {owners.map((o) => (
                  <Button
                    key={o.uid}
                    mode={o.uid === ownerUid ? "contained" : "outlined"}
                    onPress={() => setOwnerUid(o.uid === ownerUid ? "" : o.uid)}
                    disabled={submitting}
                  >
                    {o.name} · {o.email}
                    {o.plantId ? ` (already on ${o.plantId})` : ""}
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
          onPress={onSubmit}
          loading={submitting}
          disabled={submitting}
        >
          Create plant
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

function toOwner(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PlantOwnerOption | null {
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
  muted: { opacity: 0.7 },
});
