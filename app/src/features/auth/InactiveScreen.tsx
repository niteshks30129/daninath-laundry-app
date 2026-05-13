import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import { Button, Card, Text } from "react-native-paper";
import { signOut } from "@/auth/actions";

export function InactiveScreen() {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title title="Account deactivated" />
        <Card.Content>
          <Text variant="bodyMedium">
            Your account has been deactivated. Please contact your
            administrator if you believe this is in error.
          </Text>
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
});
