import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Button, Card, Chip, Divider, Text } from "react-native-paper";
import { useSession } from "@/store/session";
import { signOut } from "@/auth/actions";

interface ActionItem {
  label: string;
  description?: string;
  onPress: () => void;
  icon?: string;
  disabled?: boolean;
}

interface Props {
  title: string;
  actions?: ActionItem[];
  body?: React.ReactNode;
}

/**
 * Shared role-home shell: greeting + scope chips + a list of action cards
 * + sign-out. Each role-specific dashboard composes this.
 */
export function RoleHome({ title, actions = [], body }: Props) {
  const profile = useSession((s) => s.profile);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Content style={{ gap: 6 }}>
          <Text variant="labelMedium" style={styles.eyebrow}>
            {title}
          </Text>
          <Text variant="headlineSmall">Hi {profile?.name ?? ""}</Text>
          <View style={styles.chips}>
            {profile?.role ? <Chip compact>{profile.role}</Chip> : null}
            {profile?.shopId ? (
              <Chip compact icon="store">
                {profile.shopId}
              </Chip>
            ) : null}
            {profile?.plantId ? (
              <Chip compact icon="factory">
                {profile.plantId}
              </Chip>
            ) : null}
          </View>
        </Card.Content>
      </Card>

      {actions.length > 0 ? (
        <Card>
          <Card.Content style={{ gap: 12 }}>
            <Text variant="titleMedium">Quick actions</Text>
            <Divider />
            {actions.map((a, i) => (
              <View key={i}>
                <Button
                  mode="contained-tonal"
                  icon={a.icon}
                  onPress={a.onPress}
                  disabled={a.disabled}
                  contentStyle={styles.actionContent}
                >
                  {a.label}
                </Button>
                {a.description ? (
                  <Text variant="bodySmall" style={styles.actionDesc}>
                    {a.description}
                  </Text>
                ) : null}
              </View>
            ))}
          </Card.Content>
        </Card>
      ) : null}

      {body}

      <Button mode="text" onPress={() => signOut()} style={styles.signOut}>
        Sign out
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16 },
  eyebrow: { opacity: 0.6, textTransform: "uppercase", letterSpacing: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  actionContent: { justifyContent: "flex-start" },
  actionDesc: { opacity: 0.6, marginTop: 4, marginLeft: 8 },
  signOut: { marginTop: 16, marginBottom: 32 },
});
