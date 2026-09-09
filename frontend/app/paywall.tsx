import React, { useEffect } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, Pressable, ImageBackground, Platform } from "react-native";import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import GooglePlaySubscribe from "@/src/components/GooglePlaySubscribe";
import AppStoreSubscribe from "@/src/components/AppStoreSubscribe";
import { analytics, Events } from "@/src/utils/analytics";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

const BG =
  "https://images.unsplash.com/photo-1677442135703-1787eea5ce01?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDF8MHwxfHNlYXJjaHwyfHxhcnRpZmljaWFsJTIwaW50ZWxsaWdlbmNlJTIwdGVjaG5vbG9neSUyMGFic3RyYWN0fGVufDB8fHx8MTc4Mjc5MjQ1NXww&ixlib=rb-4.1.0&q=85";

const PERKS = ["Unlimited AI summaries", "Early & trending alerts", "Advanced personalization", "Premium daily digest", "Bookmark collections"];

export default function Paywall() {
  useScreenView("Paywall");
  const insets = useSafeAreaInsets();
  const router = useRouter();

  useEffect(() => {
    analytics.track(Events.PAYWALL_VIEWED);
  }, []);

  return (
    <View style={styles.container} testID="paywall-screen">
      <ImageBackground source={{ uri: BG }} style={StyleSheet.absoluteFill} blurRadius={Platform.OS === "android" ? 12 : 0}>
        {Platform.OS !== "android" ? <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill} /> : null}
        <LinearGradient colors={["rgba(28,25,23,0.6)", "rgba(28,25,23,0.92)"]} style={StyleSheet.absoluteFill} />
      </ImageBackground>

      <View style={[styles.content, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl }]}>
        <Pressable testID="paywall-close" onPress={() => router.back()} style={styles.close} hitSlop={10}>
          <Feather name="x" size={24} color={colors.onSurfaceInverse} />
        </Pressable>

        <View style={{ flex: 1 }} />
        <View style={styles.badge}><Feather name="star" size={24} color={colors.onBrandPrimary} /></View>
        <Text style={styles.headline}>Experience the{"\n"}full insight.</Text>
        <Text style={styles.sub}>Try AI Pulse Premium free for 7 days.</Text>

        <View style={styles.perks}>
          {PERKS.map((p) => (
            <View key={p} style={styles.perkRow}>
              <Feather name="check" size={18} color={colors.brandSecondary} />
              <Text style={styles.perkText}>{p}</Text>
            </View>
          ))}
        </View>

        <View style={{ marginTop: spacing.xl }}>
          {Platform.OS === "android" ? (
            <GooglePlaySubscribe onSuccess={() => router.back()} />
          ) : Platform.OS === "ios" ? (
            <AppStoreSubscribe onSuccess={() => router.back()} />
          ) : (
            <Text style={styles.fine}>Premium subscriptions are available in the mobile app.</Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceInverse },
  content: { flex: 1, paddingHorizontal: spacing.xl },
  close: { position: "absolute", top: 0, right: spacing.lg, zIndex: 2 },
  badge: { width: 60, height: 60, borderRadius: radius.lg, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  headline: { fontSize: fontSize["4xl"], lineHeight: 44, color: colors.onSurfaceInverse, fontFamily: fonts.display, fontWeight: "700" },
  sub: { fontSize: fontSize.lg, color: "rgba(253,253,251,0.8)", marginTop: spacing.sm, fontFamily: fonts.text },
  perks: { marginTop: spacing.xl, gap: spacing.md },
  perkRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  perkText: { fontSize: fontSize.lg, color: colors.onSurfaceInverse, fontFamily: fonts.text },
  fine: { fontSize: fontSize.base, color: "rgba(253,253,251,0.7)", textAlign: "center", fontFamily: fonts.text },
});
