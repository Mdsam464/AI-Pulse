import React from "react";
import { Pressable, Text, StyleSheet, ActivityIndicator, ViewStyle, View } from "react-native";
import { colors, radius, spacing, fontSize, fonts } from "@/src/theme";

type Props = {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "outline";
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  style?: ViewStyle;
  icon?: React.ReactNode;
};

export default function Button({ title, onPress, variant = "primary", loading, disabled, testID, style, icon }: Props) {
  const isPrimary = variant === "primary";
  const isOutline = variant === "outline";
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        isPrimary && styles.primary,
        variant === "secondary" && styles.secondary,
        isOutline && styles.outline,
        (disabled || loading) && { opacity: 0.55 },
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? colors.onBrandPrimary : colors.onSurface} />
      ) : (
        <View style={styles.row}>
          {icon}
          <Text
            style={[
              styles.text,
              isPrimary ? styles.textPrimary : styles.textDark,
              icon ? { marginLeft: spacing.sm } : null,
            ]}
          >
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 54,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  primary: { backgroundColor: colors.brandPrimary },
  secondary: { backgroundColor: colors.surfaceSecondary },
  outline: { backgroundColor: "transparent", borderWidth: 1.5, borderColor: colors.borderStrong },
  text: { fontSize: fontSize.lg, fontWeight: "700", fontFamily: fonts.text },
  textPrimary: { color: colors.onBrandPrimary },
  textDark: { color: colors.onSurface },
});
