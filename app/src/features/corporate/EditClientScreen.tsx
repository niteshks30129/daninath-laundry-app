import React, { useEffect, useState } from "react";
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
  Text,
  TextInput,
} from "react-native-paper";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  ClientDocSchema,
  CreateClientInputSchema,
  type ClientDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { createClient, updateClient } from "@/lib/recordClient";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "EditClient">;
type Rt = RouteProp<AdminStackParamList, "EditClient">;

/**
 * Combined create + edit form for a corporate client. Used both as
 * "/clients/new" (no clientId param) and "/clients/{id}/edit" (with).
 */
export function EditClientScreen() {
  const nav = useNavigation<Nav>();
  const { params } = useRoute<Rt>();
  const editingId = params?.clientId;
  const profile = useSession((s) => s.profile);
  const adminUid = profile?.uid;

  const [loading, setLoading] = useState(!!editingId);
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [gstin, setGstin] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [address, setAddress] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [snack, setSnack] = useState<string | null>(null);

  useEffect(() => {
    if (!editingId) return;
    let cancel = false;
    void (async () => {
      try {
        const snap = await firestore().doc(`clients/${editingId}`).get();
        if (cancel) return;
        if (!snap.exists) {
          setSnack("Client not found");
          return;
        }
        const parsed = ClientDocSchema.safeParse(snap.data());
        if (!parsed.success) {
          setSnack("Client record is malformed");
          return;
        }
        const c: ClientDoc = parsed.data;
        setName(c.name);
        setCompanyName(c.companyName ?? "");
        setGstin(c.gstin ?? "");
        setStateCode(c.stateCode ?? "");
        setAddress(c.address ?? "");
        setMobile(c.mobile);
        setEmail(c.email ?? "");
        setNotes(c.notes ?? "");
      } catch (e) {
        if (!cancel) setSnack(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [editingId]);

  const onSave = async () => {
    if (!adminUid) {
      setErrors({ form: "Admin session lost. Sign in again." });
      return;
    }
    const payload = {
      name: name.trim(),
      companyName: companyName.trim() || undefined,
      gstin: gstin.trim() || undefined,
      stateCode: stateCode.trim() || undefined,
      address: address.trim() || undefined,
      mobile: mobile.trim(),
      email: email.trim() || undefined,
      notes: notes.trim() || undefined,
    };
    const parsed = CreateClientInputSchema.safeParse(payload);
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0]?.toString() ?? "form";
        if (!e[k]) e[k] = issue.message;
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      if (editingId) {
        await updateClient(editingId, parsed.data);
        setSnack("Client updated");
      } else {
        await createClient({ caller: { uid: adminUid }, input: parsed.data });
        setSnack("Client created");
      }
      setTimeout(() => nav.goBack(), 600);
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  if (!profile || profile.role !== "admin") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Sirf admin clients manage kar sakta hai.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title
            title={editingId ? "Edit client" : "New corporate client"}
            subtitle="Contact + GST details — reused on quotations & invoices."
          />
          <Card.Content style={{ gap: 8 }}>
            <Field
              label="Contact name *"
              value={name}
              onChange={setName}
              error={errors.name}
              disabled={submitting}
            />
            <Field
              label="Company name (optional)"
              value={companyName}
              onChange={setCompanyName}
              error={errors.companyName}
              disabled={submitting}
            />
            <Field
              label="Mobile *"
              value={mobile}
              onChange={(v) => setMobile(v.replace(/[^+0-9]/g, ""))}
              keyboardType="phone-pad"
              error={errors.mobile}
              disabled={submitting}
            />
            <Field
              label="Email (optional)"
              value={email}
              onChange={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              error={errors.email}
              disabled={submitting}
            />
            <Field
              label="GSTIN (15 chars, optional)"
              value={gstin}
              onChange={(v) => setGstin(v.toUpperCase())}
              autoCapitalize="characters"
              error={errors.gstin}
              disabled={submitting}
            />
            <Field
              label="State code (e.g. 07 = DL, 27 = MH)"
              value={stateCode}
              onChange={(v) =>
                setStateCode(v.replace(/[^0-9]/g, "").slice(0, 2))
              }
              keyboardType="number-pad"
              error={errors.stateCode}
              disabled={submitting}
            />
            <Field
              label="Address (optional)"
              value={address}
              onChange={setAddress}
              error={errors.address}
              disabled={submitting}
              multiline
              numberOfLines={3}
            />
            <Field
              label="Notes (optional)"
              value={notes}
              onChange={setNotes}
              error={errors.notes}
              disabled={submitting}
              multiline
              numberOfLines={2}
            />
            {errors.form ? (
              <HelperText type="error" visible>
                {errors.form}
              </HelperText>
            ) : null}
            <Button
              mode="contained"
              onPress={onSave}
              loading={submitting}
              disabled={submitting}
              icon="content-save"
              style={{ marginTop: 8 }}
            >
              {editingId ? "Save changes" : "Create client"}
            </Button>
          </Card.Content>
        </Card>
      </ScrollView>
      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={2200}
      >
        {snack ?? ""}
      </Snackbar>
    </KeyboardAvoidingView>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  disabled?: boolean;
  multiline?: boolean;
  numberOfLines?: number;
  keyboardType?: "default" | "phone-pad" | "email-address" | "number-pad";
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
}

function Field(props: FieldProps) {
  return (
    <View>
      <TextInput
        label={props.label}
        value={props.value}
        onChangeText={props.onChange}
        autoCorrect={false}
        autoCapitalize={props.autoCapitalize ?? "sentences"}
        keyboardType={props.keyboardType ?? "default"}
        mode="outlined"
        disabled={props.disabled}
        error={!!props.error}
        multiline={props.multiline}
        numberOfLines={props.numberOfLines}
      />
      {props.error ? <HelperText type="error">{props.error}</HelperText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
});
