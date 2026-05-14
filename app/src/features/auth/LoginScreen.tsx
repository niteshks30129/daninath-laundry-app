import React, { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  Button,
  Card,
  Dialog,
  HelperText,
  Portal,
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { z } from "zod";
import { sendPasswordReset, signIn, signUp } from "@/auth/actions";

const CredsSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "Min 8 characters"),
});

type Mode = "signin" | "signup";

interface FieldErrors {
  email?: string;
  password?: string;
  server?: string;
}

const ResetEmailSchema = z.string().trim().email("Enter a valid email");

export function LoginScreen() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetErr, setResetErr] = useState<string | null>(null);
  const [resetSending, setResetSending] = useState(false);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const openReset = () => {
    setResetEmail(email);
    setResetErr(null);
    setResetOpen(true);
  };

  const sendReset = async () => {
    const parsed = ResetEmailSchema.safeParse(resetEmail);
    if (!parsed.success) {
      setResetErr(parsed.error.issues[0]?.message ?? "Invalid email");
      return;
    }
    setResetErr(null);
    setResetSending(true);
    try {
      await sendPasswordReset(parsed.data);
      setResetOpen(false);
      setResetSuccess(`Reset link sent to ${parsed.data}`);
    } catch (e) {
      setResetErr(friendlyAuthError(e instanceof Error ? e.message : String(e)));
    } finally {
      setResetSending(false);
    }
  };

  const onSubmit = async () => {
    const parsed = CredsSchema.safeParse({ email, password });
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
    try {
      if (mode === "signin") {
        await signIn(parsed.data.email, parsed.data.password);
      } else {
        await signUp(parsed.data.email, parsed.data.password);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrors({ server: friendlyAuthError(msg) });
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
        <View style={styles.header}>
          <Image
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            source={require("../../../assets/login-banner.png")}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text variant="headlineMedium" style={styles.brand}>
            Lush-Linen
          </Text>
          <Text variant="bodyMedium" style={styles.tagline}>
            Specially designed for laundry services
          </Text>
          <Text variant="bodySmall" style={styles.taglineHi}>
            समस्या आपकी, समाधान हमारा
          </Text>
        </View>

        <Card>
          <Card.Content style={{ gap: 12 }}>
            <SegmentedButtons
              value={mode}
              onValueChange={(v) => {
                setMode(v as Mode);
                setErrors({});
              }}
              buttons={[
                { value: "signin", label: "Sign in" },
                { value: "signup", label: "Sign up" },
              ]}
            />

            <View>
              <TextInput
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                mode="outlined"
                disabled={submitting}
                error={!!errors.email}
              />
              {errors.email ? (
                <HelperText type="error">{errors.email}</HelperText>
              ) : null}
            </View>

            <View>
              <TextInput
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType={
                  mode === "signin" ? "password" : "newPassword"
                }
                mode="outlined"
                disabled={submitting}
                error={!!errors.password}
                right={
                  <TextInput.Icon
                    icon={showPassword ? "eye-off" : "eye"}
                    onPress={() => setShowPassword((s) => !s)}
                  />
                }
              />
              {errors.password ? (
                <HelperText type="error">{errors.password}</HelperText>
              ) : null}
            </View>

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
              style={styles.submit}
            >
              {mode === "signin" ? "Sign in" : "Create account"}
            </Button>

            {mode === "signin" ? (
              <Button
                mode="text"
                onPress={openReset}
                disabled={submitting}
                compact
                style={styles.forgot}
              >
                Forgot password?
              </Button>
            ) : null}

            {mode === "signup" ? (
              <Text variant="bodySmall" style={styles.note}>
                After sign-up your account is inactive until an admin assigns
                a role.
              </Text>
            ) : null}
          </Card.Content>
        </Card>
      </ScrollView>

      <Portal>
        <Dialog
          visible={resetOpen}
          onDismiss={() => (resetSending ? undefined : setResetOpen(false))}
        >
          <Dialog.Title>Reset password</Dialog.Title>
          <Dialog.Content style={{ gap: 8 }}>
            <Text variant="bodySmall" style={styles.note}>
              We'll email you a link to set a new password.
            </Text>
            <TextInput
              label="Email"
              value={resetEmail}
              onChangeText={setResetEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              mode="outlined"
              disabled={resetSending}
              error={!!resetErr}
            />
            {resetErr ? (
              <HelperText type="error" visible>
                {resetErr}
              </HelperText>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setResetOpen(false)} disabled={resetSending}>
              Cancel
            </Button>
            <Button
              mode="contained"
              onPress={sendReset}
              loading={resetSending}
              disabled={resetSending}
            >
              Send link
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar
        visible={!!resetSuccess}
        onDismiss={() => setResetSuccess(null)}
        duration={3500}
      >
        {resetSuccess ?? ""}
      </Snackbar>
    </KeyboardAvoidingView>
  );
}

function friendlyAuthError(raw: string): string {
  const m = raw.match(/\[auth\/([a-z\-]+)\]/);
  const code = m?.[1];
  switch (code) {
    case "invalid-email":
      return "Email is not valid.";
    case "user-disabled":
      return "This account is disabled. Contact your admin.";
    case "user-not-found":
    case "wrong-password":
    case "invalid-credential":
      return "Email or password is incorrect.";
    case "email-already-in-use":
      return "An account with this email already exists.";
    case "weak-password":
      return "Password is too weak (min 8 characters).";
    case "network-request-failed":
      return "Network error. Check your connection.";
    case "too-many-requests":
      return "Too many attempts. Try again in a minute.";
    default:
      return raw;
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 16, paddingTop: 48, gap: 24 },
  header: { alignItems: "center", gap: 4 },
  logo: { width: 220, height: 160, marginBottom: 4 },
  brand: { fontWeight: "600", color: "#1E40AF" },
  tagline: { opacity: 0.7 },
  taglineHi: { opacity: 0.6, color: "#EA580C", marginTop: 2 },
  submit: { marginTop: 4 },
  forgot: { alignSelf: "center" },
  note: { opacity: 0.7, textAlign: "center" },
});
