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
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from "react-native-paper";
import { z } from "zod";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  ALL_ROLES,
  CommissionPercentSchema,
  PhoneSchema,
  PlantDocSchema,
  Role,
  RoleSchema,
  ShopDocSchema,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { getSecondaryApp } from "@/auth/secondaryApp";

interface ShopOption {
  shopId: string;
  name: string;
}
interface PlantOption {
  plantId: string;
  name: string;
}

const NewShopFormSchema = z.object({
  newShopId: z.string().trim().min(1).max(80),
  newShopName: z.string().trim().min(1).max(120),
  newShopCode: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{2,8}$/u, "Code must be 2-8 uppercase letters/digits"),
  newShopAddress: z.string().trim().max(240).optional(),
  newShopCommissionPercent: CommissionPercentSchema,
});

const FormSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email"),
    tempPassword: z.string().min(8, "Min 8 characters"),
    name: z.string().trim().min(1, "Name is required").max(80),
    phone: z.union([z.literal(""), PhoneSchema]).optional(),
    role: RoleSchema,
    shopId: z.string().trim().max(80).optional(),
    plantId: z.string().trim().max(80).optional(),
    shopMode: z.enum(["existing", "new"]).optional(),
    newShop: NewShopFormSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === "shop") {
      if (data.shopMode === "new") {
        if (!data.newShop) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["newShop"],
            message: "Fill in the new shop fields",
          });
        }
      } else if (!data.shopId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shopId"],
          message: "shopId is required for role=shop",
        });
      }
    }
    if ((data.role === "plant" || data.role === "pickup") && !data.plantId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plantId"],
        message:
          data.role === "plant"
            ? "plantId is required for role=plant"
            : "Pickup boy ko home plant assign karna zaroori hai",
      });
    }
  });

type FormValues = z.infer<typeof FormSchema>;
type FieldErrors = Partial<
  Record<
    keyof FormValues | "server" | "newShopId" | "newShopName" | "newShopCode" | "newShopCommissionPercent",
    string
  >
>;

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

  // New-shop inline creation (Module 1 / commission fix). Admin can now
  // create the shop AND its owner user in one flow without bouncing back
  // to Manage shops.
  const [shopMode, setShopMode] = useState<"existing" | "new">("existing");
  const [newShopId, setNewShopId] = useState("");
  const [newShopName, setNewShopName] = useState("");
  const [newShopCode, setNewShopCode] = useState("");
  const [newShopAddress, setNewShopAddress] = useState("");
  const [newShopCommissionPercent, setNewShopCommissionPercent] = useState("");

  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const [shops, setShops] = useState<ShopOption[]>([]);
  const [plants, setPlants] = useState<PlantOption[]>([]);

  const showShop = role === "shop";
  // Pickup boys ka home plant bhi yahin set hota hai (deposit at plant flow
  // me wahi plantId chahiye). Without it the deposit screen blocks them.
  const showPlant = role === "plant" || role === "pickup";

  // Live-subscribe to /shops and /plants so the admin can only attach a new
  // user to a real, existing entity. Free-text plantId/shopId used to be
  // possible and produced orphan users whose listing queries returned 0.
  useEffect(() => {
    const unsubShops = firestore()
      .collection("shops")
      .onSnapshot(
        (snap) =>
          setShops(
            snap.docs
              .map(toShop)
              .filter((s): s is ShopOption => s != null)
              .sort((a, b) => a.name.localeCompare(b.name))
          ),
        () => setShops([])
      );
    const unsubPlants = firestore()
      .collection("plants")
      .onSnapshot(
        (snap) =>
          setPlants(
            snap.docs
              .map(toPlant)
              .filter((p): p is PlantOption => p != null)
              .sort((a, b) => a.name.localeCompare(b.name))
          ),
        () => setPlants([])
      );
    return () => {
      unsubShops();
      unsubPlants();
    };
  }, []);

  const reset = () => {
    setEmail("");
    setTempPassword("");
    setName("");
    setPhone("");
    setShopId("");
    setPlantId("");
    setShopMode("existing");
    setNewShopId("");
    setNewShopName("");
    setNewShopCode("");
    setNewShopAddress("");
    setNewShopCommissionPercent("");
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
      shopMode: role === "shop" ? shopMode : undefined,
      newShop:
        role === "shop" && shopMode === "new"
          ? {
              newShopId: newShopId.trim(),
              newShopName: newShopName.trim(),
              newShopCode: newShopCode.trim().toUpperCase(),
              newShopAddress: newShopAddress.trim() || undefined,
              newShopCommissionPercent: Number(newShopCommissionPercent),
            }
          : undefined,
    });
    if (!parsed.success) {
      const e: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const top = issue.path[0] as keyof FieldErrors | undefined;
        const nested = issue.path[1] as keyof FieldErrors | undefined;
        // Nested newShop.* errors → map onto the flat field-error keys.
        const key = top === "newShop" && nested ? nested : top;
        if (key && !e[key]) e[key] = issue.message;
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setSubmitting(true);

    let createdUid: string | null = null;
    try {
      // STEP 1 (only for new-shop mode): create the shop FIRST, with
      // ownerUid omitted — we'll attach it after we know the user's uid.
      // Doing this before auth.createUser means: if the shop create fails,
      // no orphan auth user. If the user step fails AFTER this, the shop
      // exists without an owner, which is a recoverable state (admin can
      // retry user creation by picking the now-existing shop).
      let resolvedShopId = parsed.data.shopId;
      if (parsed.data.role === "shop" && parsed.data.shopMode === "new" && parsed.data.newShop) {
        const s = parsed.data.newShop;
        const now0 = Date.now();
        const shopDoc = ShopDocSchema.parse({
          shopId: s.newShopId,
          name: s.newShopName,
          code: s.newShopCode,
          ...(s.newShopAddress ? { address: s.newShopAddress } : {}),
          commissionPercent: s.newShopCommissionPercent,
          isActive: true,
          createdAt: now0,
        });
        await firestore().doc(`shops/${shopDoc.shopId}`).set(shopDoc);
        resolvedShopId = shopDoc.shopId;
      }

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
      if (parsed.data.role === "shop" && resolvedShopId) {
        doc.shopId = resolvedShopId;
      }
      if (
        (parsed.data.role === "plant" || parsed.data.role === "pickup") &&
        parsed.data.plantId
      ) {
        doc.plantId = parsed.data.plantId;
      }

      // Written using the *primary* (admin) auth context so rules see isAdmin().
      await firestore().doc(`users/${createdUid}`).set(doc);

      // STEP 3: For new-shop mode, attach the now-known ownerUid to the shop.
      // Best-effort: failure here doesn't roll back the user — admin can fix
      // the owner link via Manage shops if needed.
      if (
        parsed.data.role === "shop" &&
        parsed.data.shopMode === "new" &&
        resolvedShopId
      ) {
        try {
          await firestore().doc(`shops/${resolvedShopId}`).update({
            ownerUid: createdUid,
            updatedAt: Date.now(),
          });
        } catch {
          // ignore — shop and user both exist; ownerUid can be patched later.
        }
      }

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
              <View style={{ gap: 8 }}>
                <Text variant="labelLarge">Shop</Text>
                <SegmentedButtons
                  value={shopMode}
                  onValueChange={(v) =>
                    setShopMode(v as "existing" | "new")
                  }
                  buttons={[
                    {
                      value: "existing",
                      label: "Use existing",
                      disabled: shops.length === 0,
                    },
                    { value: "new", label: "Create new shop" },
                  ]}
                  density="medium"
                />

                {shopMode === "existing" ? (
                  shops.length === 0 ? (
                    <Text style={styles.note}>
                      No shops yet. Switch to "Create new shop" above to add
                      one with commission % inline.
                    </Text>
                  ) : (
                    <View style={{ gap: 6 }}>
                      {shops.map((s) => (
                        <Button
                          key={s.shopId}
                          mode={shopId === s.shopId ? "contained" : "outlined"}
                          onPress={() => setShopId(s.shopId)}
                          disabled={submitting}
                        >
                          {s.name} · {s.shopId}
                        </Button>
                      ))}
                    </View>
                  )
                ) : (
                  <View style={{ gap: 8 }}>
                    <Text variant="bodySmall" style={styles.note}>
                      Naya shop create karein. Shop owner ko commission %
                      yahan set kar do — har invoice pe shop ka apna cut
                      lock ho jata hai.
                    </Text>
                    <Field
                      label="Shop ID (e.g. S1, andheri-east)"
                      value={newShopId}
                      onChange={setNewShopId}
                      autoCapitalize="none"
                      error={errors.newShopId}
                      disabled={submitting}
                    />
                    <Field
                      label="Display name"
                      value={newShopName}
                      onChange={setNewShopName}
                      error={errors.newShopName}
                      disabled={submitting}
                    />
                    <Field
                      label="Code (2-8 uppercase, e.g. DNL01)"
                      value={newShopCode}
                      onChange={(v) => setNewShopCode(v.toUpperCase())}
                      autoCapitalize="characters"
                      error={errors.newShopCode}
                      helper="Used in invoice numbers like DNL01-2026-000123"
                      disabled={submitting}
                    />
                    <Field
                      label="Address (optional)"
                      value={newShopAddress}
                      onChange={setNewShopAddress}
                      disabled={submitting}
                    />
                    <Field
                      label="Shop commission (%)"
                      value={newShopCommissionPercent}
                      onChange={(v) =>
                        setNewShopCommissionPercent(v.replace(/[^0-9.]/g, ""))
                      }
                      keyboardType="phone-pad"
                      error={errors.newShopCommissionPercent}
                      helper="0 – 100  · shop keeps this %; platform gets the rest"
                      disabled={submitting}
                    />
                    <CommissionPreview value={newShopCommissionPercent} />
                  </View>
                )}

                {errors.shopId ? (
                  <HelperText type="error">{errors.shopId}</HelperText>
                ) : null}
              </View>
            ) : null}

            {showPlant ? (
              <View style={{ gap: 6 }}>
                <Text variant="labelLarge">
                  {role === "pickup" ? "Home plant" : "Plant"}
                </Text>
                {role === "pickup" ? (
                  <Text variant="bodySmall" style={styles.note}>
                    Pickup boy yahin se shops me jata hai aur deposit bhi yahin
                    karta hai. Required.
                  </Text>
                ) : null}
                {plants.length === 0 ? (
                  <Text style={styles.note}>
                    No plants yet. Create one in Manage plants first.
                  </Text>
                ) : (
                  <View style={{ gap: 6 }}>
                    {plants.map((p) => (
                      <Button
                        key={p.plantId}
                        mode={plantId === p.plantId ? "contained" : "outlined"}
                        onPress={() => setPlantId(p.plantId)}
                        disabled={submitting}
                      >
                        {p.name} · {p.plantId}
                      </Button>
                    ))}
                  </View>
                )}
                {errors.plantId ? (
                  <HelperText type="error">{errors.plantId}</HelperText>
                ) : null}
              </View>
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

function CommissionPreview({ value }: { value: string }) {
  const pct = Number(value);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  const sample = 1000;
  const shopCut = Math.round(((sample * pct) / 100) * 100) / 100;
  const platformCut = Math.round((sample - shopCut) * 100) / 100;
  return (
    <View style={styles.previewBox}>
      <Text variant="bodySmall" style={styles.note}>
        On a ₹1,000 invoice:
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

function toShop(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): ShopOption | null {
  const parsed = ShopDocSchema.safeParse(doc.data());
  if (!parsed.success || !parsed.data.isActive) return null;
  return { shopId: parsed.data.shopId, name: parsed.data.name };
}

function toPlant(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): PlantOption | null {
  const parsed = PlantDocSchema.safeParse(doc.data());
  if (!parsed.success || !parsed.data.isActive) return null;
  return { plantId: parsed.data.plantId, name: parsed.data.name };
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
  previewBox: {
    backgroundColor: "#F1F8F4",
    borderRadius: 8,
    padding: 12,
    gap: 4,
  },
  previewRow: { flexDirection: "row", justifyContent: "space-between" },
});
