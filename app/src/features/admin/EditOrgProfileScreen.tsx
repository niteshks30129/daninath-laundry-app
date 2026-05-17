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
import firestore from "@react-native-firebase/firestore";
import { OrgProfileSchema, type OrgProfile } from "@laundry/shared";
import { useSession } from "@/store/session";
import { useOrgProfile } from "@/store/orgProfile";

/**
 * Admin editor for `/orgProfile/main` — the platform's GST identity
 * used on every GST tax invoice. If the doc doesn't exist yet, the
 * form pre-fills with the hard-coded bundled defaults from
 * `config/orgProfile.ts`, and the first save creates the doc.
 */

export function EditOrgProfileScreen() {
  const profile = useSession((s) => s.profile);
  const cachedProfile = useOrgProfile((s) => s.profile);
  const source = useOrgProfile((s) => s.source);

  const [draft, setDraft] = useState<OrgProfile>(cachedProfile);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Sync form when the Firestore listener delivers a different value
  useEffect(() => {
    setDraft(cachedProfile);
  }, [cachedProfile]);

  if (!profile || profile.role !== "admin") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Sirf admin org profile edit kar sakta hai.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  const update = (patch: Partial<OrgProfile>) =>
    setDraft((d) => ({ ...d, ...patch }));

  const onSave = async () => {
    const parsed = OrgProfileSchema.safeParse({
      ...draft,
      updatedAt: Date.now(),
    });
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0]?.toString() ?? "";
        if (k && !e[k]) e[k] = issue.message;
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setServerError(null);
    setSubmitting(true);
    try {
      await firestore().doc("orgProfile/main").set(parsed.data);
      setSuccess("Org profile saved.");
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
      <ScrollView contentContainerStyle={styles.container}>
        <Card>
          <Card.Title
            title="GST identity"
            subtitle={
              source === "firestore"
                ? "Saved in Firestore"
                : "Bundled default — first save will create the doc"
            }
          />
          <Card.Content style={{ gap: 8 }}>
            <TextInput
              label="Legal name"
              value={draft.legalName}
              onChangeText={(v) => update({ legalName: v })}
              mode="outlined"
              disabled={submitting}
              error={!!errors.legalName}
            />
            {errors.legalName ? (
              <HelperText type="error">{errors.legalName}</HelperText>
            ) : null}

            <TextInput
              label="Address"
              value={draft.address}
              onChangeText={(v) => update({ address: v })}
              mode="outlined"
              multiline
              disabled={submitting}
              error={!!errors.address}
            />
            {errors.address ? (
              <HelperText type="error">{errors.address}</HelperText>
            ) : null}

            <TextInput
              label="GSTIN (15 chars)"
              value={draft.gstin}
              onChangeText={(v) => update({ gstin: v.toUpperCase() })}
              autoCapitalize="characters"
              mode="outlined"
              disabled={submitting}
              error={!!errors.gstin}
            />
            {errors.gstin ? (
              <HelperText type="error">{errors.gstin}</HelperText>
            ) : null}

            <TextInput
              label="State code (e.g. 07 = DL, 27 = MH)"
              value={draft.stateCode}
              onChangeText={(v) =>
                update({ stateCode: v.replace(/[^0-9]/g, "").slice(0, 2) })
              }
              keyboardType="number-pad"
              mode="outlined"
              disabled={submitting}
              error={!!errors.stateCode}
            />
            {errors.stateCode ? (
              <HelperText type="error">{errors.stateCode}</HelperText>
            ) : null}

            <TextInput
              label="Default HSN / SAC code"
              value={draft.hsnDefault}
              onChangeText={(v) =>
                update({ hsnDefault: v.replace(/[^0-9]/g, "").slice(0, 8) })
              }
              keyboardType="number-pad"
              mode="outlined"
              disabled={submitting}
              error={!!errors.hsnDefault}
            />
            {errors.hsnDefault ? (
              <HelperText type="error">{errors.hsnDefault}</HelperText>
            ) : null}

            {serverError ? (
              <HelperText type="error" visible>
                {serverError}
              </HelperText>
            ) : null}

            <Button
              mode="contained"
              icon="content-save"
              onPress={onSave}
              loading={submitting}
              disabled={submitting}
              style={{ marginTop: 8 }}
            >
              Save
            </Button>
          </Card.Content>
        </Card>

        <Card>
          <Card.Title
            title="Promotional banner"
            subtitle="Har naye invoice PDF ke footer ke upar dikhega — credit-card-bill ke offers jaise."
          />
          <Card.Content style={{ gap: 8 }}>
            <TextInput
              label="Promo message (max 280 chars)"
              value={draft.promoMessage ?? ""}
              onChangeText={(v) =>
                update({ promoMessage: v.length === 0 ? undefined : v.slice(0, 280) })
              }
              mode="outlined"
              multiline
              numberOfLines={3}
              placeholder="e.g. Diwali offer: 5% off on orders above Rs 500. Valid till 31-Oct."
              disabled={submitting}
              error={!!errors.promoMessage}
            />
            <HelperText type="info" visible>
              {(draft.promoMessage?.length ?? 0)}/280 · Khaali chhodne se banner band ho jata hai.
            </HelperText>
            {errors.promoMessage ? (
              <HelperText type="error">{errors.promoMessage}</HelperText>
            ) : null}
          </Card.Content>
        </Card>

        <Card>
          <Card.Title title="Kahaan use hota hai?" />
          <Card.Content style={{ gap: 6 }}>
            <Text variant="bodySmall">
              · GST tax invoice ke "From / Seller" block mein
            </Text>
            <Text variant="bodySmall">
              · Intra-state vs inter-state ka decision state code se hota hai
            </Text>
            <Text variant="bodySmall">
              · Default HSN — new GST invoice form mein pre-fill ke liye
            </Text>
            <Text variant="bodySmall">
              · Promo message — har retail + GST invoice ke PDF par auto-print
            </Text>
          </Card.Content>
        </Card>

        {submitting ? <ActivityIndicator /> : null}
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
});
