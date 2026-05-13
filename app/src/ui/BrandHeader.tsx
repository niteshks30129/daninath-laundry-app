import React from "react";
import { Image, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";

/**
 * Branded header used on each role's home screen. Renders the Lush-Linen
 * logo to the left of the title text. The icon asset is the same PNG
 * shipped as the app launcher icon, so we only ship it once.
 */
interface Props {
  /** Role-specific suffix shown after "Lush-Linen · " (e.g. "Admin", "Shop"). */
  subtitle: string;
}

export function BrandHeader({ subtitle }: Props) {
  return (
    <View style={styles.row}>
      <Image
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source={require("../../assets/icon.png")}
        style={styles.icon}
        resizeMode="contain"
      />
      <Text variant="titleMedium" style={styles.text}>
        Lush-Linen · {subtitle}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  icon: { width: 32, height: 32 },
  text: { fontWeight: "700" },
});
