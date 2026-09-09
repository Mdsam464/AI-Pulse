import React, { useCallback, useEffect, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, ScrollView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import Button from "@/src/components/Button";
import { useAuth } from "@/src/context/AuthContext";
import { api } from "@/src/lib/api";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

const FEATURES = [
  { icon: "zap", title: "Unlimited AI summaries", desc: "Instant takeaways on every article, no caps." },
  { icon: "trending-up", title: "Trending & early alerts", desc: "Get breaking AI stories before everyone else." },
  { icon: "sliders", title: "Advanced personalization", desc: "Smarter recommendations tuned to your interests." },
  { icon: "coffee", title: "Premium daily digest", desc: "A curated briefing delivered just for you." },
  { icon: "folder", title: "Bookmark collections", desc: "Organize saved stories into topic folders." },
];

export default function Premium() {
  useScreenView("Premium");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, refresh } = useAuth();
  const isPremium = user?.is_premium;
  const [pricing, setPricing] = useState<any>(null);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  useEffect(() => {
    (async () => {
      try {
        const r = await api<{ pricing: any }>("/subscription/pricing", { auth: false });
        setPricing(r.pricing);
      } catch {
        /* ignore — defaults shown */
      }
    })();
  }, []);

  const trialEnds = user?.subscription?.expires_at ? new Date(user.subscription.expires_at).toLocaleDateString() : null;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingTop: insets.top + spacing.sm, paddingBottom: spacing["3xl"] }} testID="premium-screen">
      <View style={styles.hero}>
        <View style={styles.crown}>
          <Feather name="star" size={26} color={colors.onBrandPrimary} />
        </View>
        <Text style={styles.title}>AI Pulse Premium</Text>
        <Text style={styles.subtitle}>
          {isPremium ? "You're a Premium member. Enjoy the full experience." : "Experience the full insight. Try it free for 7 days."}
        </Text>
      </View>

      {isPremium ? (
        <View style={styles.activeCard} testID="premium-active">
          <Feather name="check-circle" size={20} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Text style={styles.activeTitle}>{user?.subscription?.status === "trial" ? "Free trial active" : "Premium active"}</Text>
            {trialEnds ? <Text style={styles.activeSub}>Renews / ends on {trialEnds}</Text> : null}
          </View>
        </View>
      ) : null}

      <View style={styles.features}>
        {FEATURES.map((f) => (
          <View key={f.title} style={styles.feature}>
            <View style={styles.featIcon}>
              <Feather name={f.icon as any} size={18} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.featTitle}>{f.title}</Text>
              <Text style={styles.featDesc}>{f.desc}</Text>
            </View>
          </View>
        ))}
      </View>

      {!isPremium && Platform.OS !== "web" ? (
        <View style={styles.ctaWrap}>
          <Button testID="premium-start-trial" title="Start 7-Day Free Trial" onPress={() => router.push("/paywall")} />
          <Text style={styles.fine}>Then {pricing?.monthly?.price || "$3.99"}/{pricing?.monthly?.period || "mo"} or {pricing?.annual?.price || "$19.99"}/{pricing?.annual?.period || "yr"} · Cancel anytime</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  hero: { alignItems: "center", paddingHorizontal: spacing.xl, paddingVertical: spacing.lg },
  crown: { width: 64, height: 64, borderRadius: radius.lg, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginBottom: spacing.md },
  title: { fontSize: fontSize["3xl"], fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  subtitle: { fontSize: fontSize.lg, color: colors.onSurfaceSecondary, textAlign: "center", marginTop: spacing.sm, lineHeight: 24, fontFamily: fonts.text },
  activeCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginHorizontal: spacing.lg, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, marginBottom: spacing.lg },
  activeTitle: { fontSize: fontSize.lg, fontWeight: "700", color: colors.onSurface, fontFamily: fonts.text },
  activeSub: { fontSize: fontSize.base, color: colors.muted, marginTop: 2, fontFamily: fonts.text },
  features: { paddingHorizontal: spacing.lg, gap: spacing.lg, marginTop: spacing.sm },
  feature: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  featIcon: { width: 42, height: 42, borderRadius: radius.md, backgroundColor: colors.brandTertiary + "66", alignItems: "center", justifyContent: "center" },
  featTitle: { fontSize: fontSize.lg, fontWeight: "700", color: colors.onSurface, fontFamily: fonts.text },
  featDesc: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, marginTop: 2, fontFamily: fonts.text },
  ctaWrap: { paddingHorizontal: spacing.lg, marginTop: spacing.xl },
  fine: { fontSize: fontSize.sm, color: colors.muted, textAlign: "center", marginTop: spacing.md, fontFamily: fonts.text },
});
