import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Button, Card, Text } from "react-native-paper";
import { useSession } from "@/store/session";
import { signOut } from "@/auth/actions";

/**
 * Shown when the user is signed in but no /users/{uid} profile doc exists
 * yet. On Spark we cannot auto-provision the profile from the client
 * (rules forbid non-admin creates). The user shares their UID with an
 * admin, who fills in their role from the admin app.
 */
export function PendingScreen() {
  const uid = useSession((s) => s.uid);
  const email = useSession((s) => s.email);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title title="Account pending activation" />
        <Card.Content style={{ gap: 12 }}>
          <Text variant="bodyMedium">
            Your account was created but a role hasn't been assigned yet.
            Share the details below with your administrator to be activated.
          </Text>
          <View style={styles.detail}>
            <Text variant="labelMedium">Email</Text>
            <Text selectable variant="bodyMedium">
              {email ?? "—"}
            </Text>
          </View>
          <View style={styles.detail}>
            <Text variant="labelMedium">User ID</Text>
            <Text selectable variant="bodyMedium" style={styles.mono}>
              {uid ?? "—"}
            </Text>
          </View>
        </Card.Content>
        <Card.Actions>
          <Button onPress={() => signOut()}>Sign out</Button>
        </Card.Actions>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingTop: 48, gap: 16 },
  detail: { gap: 2 },
  mono: { fontFamily: "monospace" },
});
