import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

type Digest = { date: string; digest: string; article_count: number; generated_at: string };

export default function DigestCard() {
  const [digest, setDigest] = useState<Digest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await api<{ digest: Digest }>("/digest/today");
      setDigest(res.digest);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

  return (
    <View style={styles.card} testID="digest-card">
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Feather name="sun" size={16} color={colors.onBrandPrimary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>What happened in AI today?</Text>
          <Text style={styles.date}>{dateLabel}</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.brand} size="small" />
          <Text style={styles.loadingText}>Generating your daily briefing…</Text>
        </View>
      ) : error ? (
        <Pressable testID="digest-retry" onPress={load} style={styles.retryRow}>
          <Feather name="refresh-cw" size={14} color={colors.brand} />
          <Text style={styles.retryText}>Couldn’t load today’s digest. Tap to retry.</Text>
        </Pressable>
      ) : (
        <>
          <Text testID="digest-text" style={styles.body} numberOfLines={expanded ? undefined : 4}>
            {digest?.digest}
          </Text>
          <View style={styles.footer}>
            <Pressable testID="digest-toggle" onPress={() => setExpanded((e) => !e)} hitSlop={8}>
              <Text style={styles.toggle}>{expanded ? "Show less" : "Read more"}</Text>
            </Pressable>
            <View style={styles.poweredRow}>
              <Feather name="zap" size={11} color={colors.muted} />
              <Text style={styles.powered}>AI summary of {digest?.article_count} stories</Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brand + "33",
  },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.md },
  iconWrap: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  title: { fontSize: fontSize.lg, fontFamily: fonts.display, fontWeight: "700", color: colors.onBrandTertiary },
  date: { fontSize: fontSize.sm, color: colors.onBrandTertiary, opacity: 0.75, marginTop: 1, fontFamily: fonts.text },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  loadingText: { fontSize: fontSize.base, color: colors.onBrandTertiary, fontFamily: fonts.text },
  retryRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  retryText: { fontSize: fontSize.base, color: colors.onBrandTertiary, fontFamily: fonts.text },
  body: { fontSize: fontSize.lg, lineHeight: 25, color: colors.onBrandTertiary, fontFamily: fonts.text },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.md },
  toggle: { fontSize: fontSize.base, fontWeight: "700", color: colors.brand, fontFamily: fonts.text },
  poweredRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  powered: { fontSize: fontSize.sm, color: colors.muted, fontFamily: fonts.text },
});
