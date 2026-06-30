import React, { useState } from "react";
import { View, Text, StyleSheet, Pressable, ImageBackground } from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { Platform } from "react-native";
import Button from "@/src/components/Button";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

const BG =
  "https://images.unsplash.com/photo-1677442135703-1787eea5ce01?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDF8MHwxfHNlYXJjaHwyfHxhcnRpZmljaWFsJTIwaW50ZWxsaWdlbmNlJTIwdGVjaG5vbG9neSUyMGFic3RyYWN0fGVufDB8fHx8MTc4Mjc5MjQ1NXww&ixlib=rb-4.1.0&q=85";

const PERKS = ["Unlimited AI summaries", "Early & trending alerts", "Advanced personalization", "Premium daily digest", "Bookmark collections"];

export default function Paywall() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { refresh } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const startTrial = async () => {
    setError("");
    setLoading(true);
    try {
      await api("/subscription/start-trial", { method: "POST" });
      await refresh();
      router.back();
    } catch (e: any) {
      setError(e?.detail || "Could not start trial.");
    } finally {
      setLoading(false);
    }
  };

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
        <Text style={styles.sub}>Try AI Daily Premium free for 7 days.</Text>

        <View style={styles.perks}>
          {PERKS.map((p) => (
            <View key={p} style={styles.perkRow}>
              <Feather name="check" size={18} color={colors.brandSecondary} />
              <Text style={styles.perkText}>{p}</Text>
            </View>
          ))}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Button testID="paywall-start-trial" title="Start 7-Day Free Trial" onPress={startTrial} loading={loading} style={{ marginTop: spacing.lg }} />
        <Text style={styles.fine}>$7.99/month after trial · Cancel anytime</Text>
        <Pressable testID="paywall-restore" onPress={() => setError("No previous purchases found.")}>
          <Text style={styles.restore}>Restore Purchases</Text>
        </Pressable>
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
  error: { color: colors.brandSecondary, fontSize: fontSize.base, marginTop: spacing.md, fontFamily: fonts.text },
  fine: { fontSize: fontSize.sm, color: "rgba(253,253,251,0.6)", textAlign: "center", marginTop: spacing.md, fontFamily: fonts.text },
  restore: { fontSize: fontSize.base, color: "rgba(253,253,251,0.85)", textAlign: "center", marginTop: spacing.md, textDecorationLine: "underline", fontFamily: fonts.text },
});
