import React, { useCallback, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, ScrollView, Switch, Pressable, Platform, Alert, Linking } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { openStoreListing } from "@/src/utils/reviewPrompt";
import { showPrivacyOptions, privacyOptionsRequired } from "@/src/utils/ads";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

export default function Settings() {
  useScreenView("Settings");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, logout, refresh, deleteAccount } = useAuth();
  const [prefs, setPrefs] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [showAdPrivacy, setShowAdPrivacy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!user?.is_premium) {
        privacyOptionsRequired().then(setShowAdPrivacy);
      } else {
        setShowAdPrivacy(false);
      }
    }, [user?.is_premium])
  );

  const loadPrefs = useCallback(async () => {
    const res = await api<{ preferences: any }>("/notifications/preferences");
    setPrefs(res.preferences);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
      loadPrefs();
    }, [refresh, loadPrefs])
  );

  const updatePref = async (patch: any) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    await api("/notifications/preferences", {
      method: "PUT",
      body: {
        alert_mode: next.alert_mode,
        breaking_news: next.breaking_news,
        daily_digest: next.daily_digest,
        email_alerts: next.email_alerts,
      },
    });
  };

  const onRate = () => {
    openStoreListing();
  };

  const onLogout = async () => {
    await logout();
    router.replace("/welcome");
  };

  const onDeleteAccount = () => {
    Alert.alert(
      "Delete account?",
      "This permanently deletes your account, bookmarks, and preferences. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteAccount();
              router.replace("/auth");
            } catch {
              setDeleting(false);
              Alert.alert("Couldn't delete account", "Something went wrong. Please try again.");
            }
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingTop: insets.top + spacing.sm, paddingBottom: spacing["3xl"] }} testID="settings-screen">
      <Text style={styles.title}>Settings</Text>

      <View style={styles.profile}>
        <View style={styles.avatar}>
          {user?.picture ? (
            <Image source={{ uri: user.picture }} style={{ width: 56, height: 56 }} />
          ) : (
            <Text style={styles.avatarText}>{(user?.name || "U").charAt(0).toUpperCase()}</Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.email}>{user?.email}</Text>
        </View>
        {user?.is_premium ? (
          <View style={styles.proBadge}><Text style={styles.proText}>PRO</Text></View>
        ) : null}
      </View>

      {!user?.is_premium && Platform.OS !== "web" ? (
        <Pressable testID="settings-upgrade" onPress={() => router.push("/paywall")} style={styles.upsell}>
          <Feather name="star" size={20} color={colors.onBrandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.upsellTitle}>Go Premium</Text>
            <Text style={styles.upsellSub}>Unlimited AI summaries & more</Text>
          </View>
          <Feather name="chevron-right" size={20} color={colors.onBrandPrimary} />
        </Pressable>
      ) : null}

      <Text style={styles.sectionLabel}>ALERTS</Text>
      <View style={styles.card}>
        <View style={styles.modeRow}>
          {["push", "email"].map((m) => (
            <Pressable
              key={m}
              testID={`settings-alert-${m}`}
              onPress={() => updatePref({ alert_mode: m })}
              style={[styles.modeChip, prefs?.alert_mode === m && styles.modeChipActive]}
            >
              <Feather name={m === "push" ? "bell" : "mail"} size={15} color={prefs?.alert_mode === m ? colors.onBrandPrimary : colors.onSurfaceSecondary} />
              <Text style={[styles.modeText, prefs?.alert_mode === m && { color: colors.onBrandPrimary }]}>{m === "push" ? "Push" : "Email"}</Text>
            </Pressable>
          ))}
        </View>
        <Row label="Breaking news" value={!!prefs?.breaking_news} onChange={(v) => updatePref({ breaking_news: v })} testID="settings-breaking" />
        <Row label="Daily digest" value={!!prefs?.daily_digest} onChange={(v) => updatePref({ daily_digest: v })} testID="settings-digest" />
        <Row label="Email alerts" value={!!prefs?.email_alerts} onChange={(v) => updatePref({ email_alerts: v })} last testID="settings-email" />
      </View>

      <Text style={styles.sectionLabel}>ACCOUNT</Text>
      <View style={styles.card}>
        {user?.is_admin ? (
          <Pressable testID="settings-admin" onPress={() => router.push("/admin")} style={styles.linkRow}>
            <Feather name="shield" size={18} color={colors.onSurface} />
            <Text style={styles.linkText}>Admin Panel</Text>
            <Feather name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
        <Pressable testID="settings-premium-manage" onPress={() => router.push("/(tabs)/premium")} style={styles.linkRow}>
          <Feather name="star" size={18} color={colors.onSurface} />
          <Text style={styles.linkText}>Manage Subscription</Text>
          <Feather name="chevron-right" size={18} color={colors.muted} />
        </Pressable>
        <Pressable testID="settings-contact" onPress={() => router.push("/contact")} style={styles.linkRow}>
          <Feather name="mail" size={18} color={colors.onSurface} />
          <Text style={styles.linkText}>Contact Us</Text>
          <Feather name="chevron-right" size={18} color={colors.muted} />
        </Pressable>
        {process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL ? (
          <Pressable testID="settings-privacy" onPress={() => Linking.openURL(process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL as string)} style={styles.linkRow}>
            <Feather name="lock" size={18} color={colors.onSurface} />
            <Text style={styles.linkText}>Privacy Policy</Text>
            <Feather name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
        <Pressable testID="settings-rate" onPress={onRate} style={styles.linkRow}>
          <Feather name="star" size={18} color={colors.onSurface} />
          <Text style={styles.linkText}>Rate AI Pulse</Text>
          <Feather name="chevron-right" size={18} color={colors.muted} />
        </Pressable>
        {showAdPrivacy ? (
          <Pressable testID="settings-ad-privacy" onPress={showPrivacyOptions} style={styles.linkRow}>
            <Feather name="sliders" size={18} color={colors.onSurface} />
            <Text style={styles.linkText}>Ad Privacy Settings</Text>
            <Feather name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
        <Pressable testID="settings-logout" onPress={onLogout} style={[styles.linkRow, { borderBottomWidth: 0 }]}>
          <Feather name="log-out" size={18} color={colors.error} />
          <Text style={[styles.linkText, { color: colors.error }]}>Log Out</Text>
          <View />
        </Pressable>
      </View>

      <View style={styles.card}>
        <Pressable testID="settings-delete-account" onPress={onDeleteAccount} disabled={deleting} style={[styles.linkRow, { borderBottomWidth: 0 }]}>
          <Feather name="trash-2" size={18} color={colors.error} />
          <Text style={[styles.linkText, { color: colors.error }]}>{deleting ? "Deleting…" : "Delete Account"}</Text>
          <View />
        </Pressable>
      </View>
      <Text style={styles.version}>AI Pulse v1.0.0</Text>
    </ScrollView>
  );
}

function Row({ label, value, onChange, last, testID }: { label: string; value: boolean; onChange: (v: boolean) => void; last?: boolean; testID?: string }) {
  return (
    <View style={[styles.switchRow, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.switchLabel}>{label}</Text>
      <Switch testID={testID} value={value} onValueChange={onChange} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  title: { fontSize: fontSize["2xl"], fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  profile: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  avatar: { width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarText: { color: colors.onBrandPrimary, fontSize: fontSize.xl, fontWeight: "700", fontFamily: fonts.text },
  name: { fontSize: fontSize.xl, fontWeight: "700", color: colors.onSurface, fontFamily: fonts.text },
  email: { fontSize: fontSize.base, color: colors.muted, marginTop: 2, fontFamily: fonts.text },
  proBadge: { backgroundColor: colors.brand, paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill },
  proText: { color: colors.onBrandPrimary, fontSize: 11, fontWeight: "800", fontFamily: fonts.text },
  upsell: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginHorizontal: spacing.lg, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.brand, marginBottom: spacing.lg },
  upsellTitle: { color: colors.onBrandPrimary, fontSize: fontSize.lg, fontWeight: "700", fontFamily: fonts.text },
  upsellSub: { color: "rgba(255,255,255,0.85)", fontSize: fontSize.sm, marginTop: 2, fontFamily: fonts.text },
  sectionLabel: { fontSize: fontSize.sm, letterSpacing: 1, color: colors.muted, fontWeight: "700", paddingHorizontal: spacing.lg, marginBottom: spacing.sm, marginTop: spacing.sm, fontFamily: fonts.text },
  card: { marginHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border, overflow: "hidden", marginBottom: spacing.md },
  modeRow: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  modeChip: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, height: 42, borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  modeChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  modeText: { fontSize: fontSize.base, fontWeight: "600", color: colors.onSurfaceSecondary, fontFamily: fonts.text },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  switchLabel: { fontSize: fontSize.lg, color: colors.onSurface, fontFamily: fonts.text },
  linkRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  linkText: { flex: 1, fontSize: fontSize.lg, color: colors.onSurface, fontFamily: fonts.text },
  version: { textAlign: "center", color: colors.muted, fontSize: fontSize.sm, marginTop: spacing.lg, fontFamily: fonts.text },
});
