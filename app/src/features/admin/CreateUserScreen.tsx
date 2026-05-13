import React, { useMemo, useState } from "react";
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
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { z } from "zod";
import firestore from "@react-native-firebase/firestore";
import {
  ALL_ROLES,
  PhoneSchema,
  Role,
  RoleSchema,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { getSecondaryApp } from "@/auth/secondaryApp";

const FormSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email"),
    tempPassword: z.string().min(8, "Min 8 characters"),
    name: z.string().trim().min(1, "Name is required").max(80),
    phone: z.union([z.literal(""), PhoneSchema]).optional(),
    role: RoleSchema,
    shopId: z.string().trim().max(80).optional(),
    plantId: z.string().trim().max(80).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === "shop" && !data.shopId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shopId"],
        message: "shopId is required for role=shop",
      });
    }
    if (data.role === "plant" && !data.plantId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plantId"],
        message: "plantId is required for role=plant",
      });
    }
  });

type FormValues = z.infer<typeof FormSchema>;
type FieldErrors = Partial<Record<keyof FormValues | "server", string>>;

const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  shop: "Shop owner",
  pickup: "Pickup boy",
  plant: "Plant",
};

export function CreateUserScreen() {
  const adminUid = useSession((s) => s.uid);

  const [email, setEmail] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<Role>("shop");
  const [shopId, setShopId] = useState("");
  const [plantId, setPlantId] = useState("");

  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const showShop = role === "shop";
  const showPlant = role === "plant";

  const reset = () => {
    setEmail("");
    setTempPassword("");
    setName("");
    setPhone("");
    setShopId("");
    setPlantId("");
    setErrors({});
  };

  const onSubmit = async () => {
    if (!adminUid) {
      setErrors({ server: "Admin session lost. Sign in again." });
      return;
    }
    const parsed = FormSchema.safeParse({
      email,
      tempPassword,
      name,
      phone: phone === "" ? undefined : phone,
      role,
      shopId: shopId.trim() || undefined,
      plantId: plantId.trim() || undefined,
    });
    if (!parsed.success) {
      const e: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        if (key && !e[key]) e[key] = issue.message;
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setSubmitting(true);

    let createdUid: string | null = null;
    try {
      const secondary = await getSecondaryApp();
      const cred = await secondary
        .auth()
        .createUserWithEmailAndPassword(parsed.data.email, parsed.data.tempPassword);
      createdUid = cred.user.uid;

      // Sign the secondary app's session out before writing the profile so
      // we never leave a stale session in memory.
      await secondary.auth().signOut();

      const now = Date.now();
      const doc: Record<string, unknown> = {
        uid: createdUid,
        email: parsed.data.email,
        name: parsed.data.name,
        role: parsed.data.role,
        isActive: true,
        fcmTokens: [],
        createdAt: now,
        updatedAt: now,
        createdBy: adminUid,
      };
      if (parsed.data.phone) doc.phone = parsed.data.phone;
      if (parsed.data.role === "shop" && parsed.data.shopId) {
        doc.shopId = parsed.data.shopId;
      }
      if (parsed.data.role === "plant" && parsed.data.plantId) {
        doc.plantId = parsed.data.plantId;
      }

      // Written using the *primary* (admin) auth context so rules see isAdmin().
      await firestore().doc(`users/${createdUid}`).set(doc);

      setSuccess(`Created ${ROLE_LABEL[parsed.data.role]} ${parsed.data.email}`);
      reset();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrors({ server: humanise(msg) });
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
          <Card.Title title="Create user" />
          <Card.Content style={{ gap: 12 }}>
            <Text variant="bodySmall" style={styles.note}>
              The new user can sign in immediately with the email and
              temporary password you set here. Ask them to change the
              password on first login.
            </Text>

            <Field
              label="Email"
              value={email}
              onChange={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              error={errors.email}
              disabled={submitting}
            />
            <Field
              label="Temporary password"
              value={tempPassword}
              onChange={setTempPassword}
              secure
              error={errors.tempPassword}
              disabled={submitting}
            />
            <Field
              label="Full name"
              value={name}
              onChange={setName}
              error={errors.name}
              disabled={submitting}
            />
            <Field
              label="Phone (optional)"
              value={phone}
              onChange={setPhone}
              keyboardType="phone-pad"
              error={errors.phone}
              disabled={submitting}
            />

            <View style={{ gap: 6 }}>
              <Text variant="labelLarge">Role</Text>
              <SegmentedButtons
                value={role}
                onValueChange={(v) => setRole(v as Role)}
                buttons={ALL_ROLES.map((r) => ({
                  value: r,
                  label: ROLE_LABEL[r],
                }))}
                density="medium"
              />
            </View>

            {showShop ? (
              <Field
                label="Shop ID"
                value={shopId}
                onChange={setShopId}
                autoCapitalize="none"
                error={errors.shopId}
                disabled={submitting}
                helper="Phase 3 will let you pick from existing shops."
              />
            ) : null}

            {showPlant ? (
              <Field
                label="Plant ID"
                value={plantId}
                onChange={setPlantId}
                autoCapitalize="none"
                error={errors.plantId}
                disabled={submitting}
                helper="Phase 3 will let you pick from existing plants."
              />
            ) : null}

            {errors.server ? (
              <HelperText type="error" visible>
                {errors.server}
              </HelperText>
            ) : null}

            <Button
              mode="contained"
              onPress={onSubmit}
              loading={submitting}
              disabled={submitting}
            >
              Create user
            </Button>
          </Card.Content>
        </Card>
      </ScrollView>

      <Snackbar
        visible={!!success}
        onDismiss={() => setSuccess(null)}
        duration={3000}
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
  secure?: boolean;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  keyboardType?: "default" | "email-address" | "phone-pad";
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
        secureTextEntry={!!props.secure}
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

function humanise(raw: string): string {
  const m = raw.match(/\[auth\/([a-z\-]+)\]/);
  switch (m?.[1]) {
    case "email-already-in-use":
      return "An account with this email already exists.";
    case "invalid-email":
      return "Email is not valid.";
    case "weak-password":
      return "Password is too weak (min 8 characters).";
    case "network-request-failed":
      return "Network error. Check your connection.";
    default:
      return raw;
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, gap: 16 },
  note: { opacity: 0.7 },
});
