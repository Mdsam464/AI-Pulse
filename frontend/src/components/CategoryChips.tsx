import React from "react";
import { ScrollView, Pressable, Text, StyleSheet } from "react-native";
import { colors, radius, spacing, fontSize, fonts } from "@/src/theme";

type Cat = { slug: string; name: string };

export default function CategoryChips({
  categories,
  selected,
  onSelect,
}: {
  categories: Cat[];
  selected: string;
  onSelect: (slug: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.row}
      contentContainerStyle={styles.content}
    >
      {categories.map((c) => {
        const active = c.slug === selected;
        return (
          <Pressable
            key={c.slug}
            testID={`category-chip-${c.slug}`}
            onPress={() => onSelect(c.slug)}
            style={[styles.chip, active ? styles.chipActive : styles.chipInactive]}
          >
            <Text style={[styles.label, active ? styles.labelActive : styles.labelInactive]}>{c.name}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { height: 56, flexGrow: 0 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: "center" },
  chip: {
    height: 36,
    flexShrink: 0,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  chipActive: { backgroundColor: colors.surfaceInverse, borderColor: colors.surfaceInverse },
  chipInactive: { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
  label: { fontSize: fontSize.base, fontFamily: fonts.text, fontWeight: "600" },
  labelActive: { color: colors.onSurfaceInverse },
  labelInactive: { color: colors.onSurfaceSecondary },
});
