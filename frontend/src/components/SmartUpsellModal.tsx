import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Modal, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { analytics, Events } from "@/src/utils/analytics";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

function parsePrice(p?: string): number | null {
  if (!p) return null;
  const n = parseFloat(p.replace(/[^0-9.]/g, ""));
  return isNaN(n) ? null : n;
}

const BENEFITS = [
  "Unlimited AI summaries",
  "No ads, ever",
  "Full daily AI digest",
];

export default function SmartUpsellModal({
  visible,
  onClose,
  onSubscribe,
}: {
  visible: boolean;
  onClose: () => void;
  onSubscribe: () => void;
}) {
  const [savings, setSavings] = useState<number>(26);

  useEffect(() => {
    if (!visible) return;
    analytics.track(Events.UPSELL_SHOWN, { trigger: "daily_ad_cap" });
    (async () => {
      try {
        const r = await api<{ pricing: any }>("/subscription/pricing", { auth: false });
        const m = parsePrice(r?.pricing?.monthly?.price);
        const a = parsePrice(r?.pricing?.annual?.price);
        if (m && a && m > 0) {
          const pct = Math.round((1 - a / (m * 12)) * 100);
          if (pct > 0 && pct < 90) setSavings(pct);
        }
      } catch {
        /* keep default */
      }
    })();
  }, [visible]);

  const accept = () => {
    analytics.track(Events.UPSELL_ACCEPTED, { trigger: "daily_ad_cap" });
    onSubscribe();
  };

  const dismiss = () => {
    analytics.track(Events.UPSELL_DISMISSED, { trigger: "daily_ad_cap" });
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dismiss}>
      <Pressable style={styles.backdrop} onPress={dismiss}>
        <Pressable style={styles.card} onPress={() => {}} testID="smart-upsell">
          <View style={styles.badge}>
            <Feather name="zap" size={13} color={colors.onBrandPrimary} />
            <Text style={styles.badgeText}>LIMITED-TIME OFFER</Text>
          </View>

          <Text style={styles.title}>Out of free unlocks for today</Text>
          <Text style={styles.subtitle}>
            Skip the ads and read every AI story instantly — start your 7-day free trial now.
          </Text>

          <View style={styles.benefits}>
            {BENEFITS.map((b) => (
              <View key={b} style={styles.benefitRow}>
                <Feather name="check-circle" size={16} color={colors.brand} />
                <Text style={styles.benefitText}>{b}</Text>
              </View>
            ))}
          </View>

          <View style={styles.valueTag}>
            <Feather name="tag" size={14} color={colors.brand} />
            <Text style={styles.valueText}>Best value — Annual saves {savings}%</Text>
          </View>

          <Pressable testID="upsell-subscribe" onPress={accept} style={styles.cta}>
            <Text style={styles.ctaText}>Start 7-Day Free Trial</Text>
          </Pressable>
          <Pressable testID="upsell-dismiss" onPress={dismiss} style={styles.dismiss}>
            <Text style={styles.dismissText}>Maybe later</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: spacing.xl },
  card: { width: "100%", maxWidth: 360, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.md },
  badge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, backgroundColor: colors.brand, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  badgeText: { color: colors.onBrandPrimary, fontSize: 11, fontWeight: "800", letterSpacing: 0.5, fontFamily: fonts.text },
  title: { fontSize: fontSize.xl, fontWeight: "800", color: colors.onSurface, fontFamily: fonts.display },
  subtitle: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, fontFamily: fonts.text, lineHeight: 20 },
  benefits: { gap: spacing.sm, marginTop: spacing.xs },
  benefitRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  benefitText: { fontSize: fontSize.base, color: colors.onSurface, fontFamily: fonts.text },
  valueTag: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: spacing.xs },
  valueText: { fontSize: fontSize.sm, color: colors.brand, fontWeight: "700", fontFamily: fonts.text },
  cta: { height: 52, borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: spacing.sm },
  ctaText: { color: colors.onBrandPrimary, fontSize: fontSize.lg, fontWeight: "800", fontFamily: fonts.text },
  dismiss: { alignItems: "center", paddingVertical: spacing.xs },
  dismissText: { color: colors.muted, fontSize: fontSize.base, fontFamily: fonts.text },
});
