import React from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, ScrollView, Pressable, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import Button from "@/src/components/Button";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

const SUPPORT_EMAIL = "contactus@touchstonelabs.ai";
const WEBSITE_DISPLAY = "touchstonelabs.ai/aipulse-news";
const WEBSITE_URL = "https://touchstonelabs.ai/aipulse-news";
const MAILING_ADDRESS = "400A 4th floor, 12 Ajit Singh House, Yusuf Sarai Complex, New Delhi 110016";

export default function Contact() {
  useScreenView("Contact");
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const openEmail = () => {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("AI Pulse — Support")}`);
  };

  const openWebsite = () => {
    Linking.openURL(WEBSITE_URL);
  };

  const reportCorrection = () => {
    const subject = encodeURIComponent("AI Pulse — Report a Correction");
    const body = encodeURIComponent(
      "Please describe the correction (article title / link, what is inaccurate, and the correct information):\n\n"
    );
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]} testID="contact-screen">
      <View style={styles.header}>
        <Pressable testID="contact-back" onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Contact Us</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing["2xl"] }}>
        <Text style={styles.intro}>
          We&apos;d love to hear from you. Reach the AI Pulse team through any of the channels below.
        </Text>

        <Pressable testID="contact-email" onPress={openEmail} style={styles.row}>
          <View style={styles.iconWrap}>
            <Feather name="mail" size={18} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Support Email</Text>
            <Text style={styles.value}>{SUPPORT_EMAIL}</Text>
          </View>
          <Feather name="chevron-right" size={18} color={colors.muted} />
        </Pressable>

        <Pressable testID="contact-website" onPress={openWebsite} style={styles.row}>
          <View style={styles.iconWrap}>
            <Feather name="globe" size={18} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Website</Text>
            <Text style={styles.value}>{WEBSITE_DISPLAY}</Text>
          </View>
          <Feather name="external-link" size={18} color={colors.muted} />
        </Pressable>

        <View style={styles.row} testID="contact-address">
          <View style={styles.iconWrap}>
            <Feather name="map-pin" size={18} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Mailing Address</Text>
            <Text style={styles.value}>{MAILING_ADDRESS}</Text>
          </View>
        </View>

        <View style={styles.correctionCard}>
          <Text style={styles.correctionTitle}>Spotted an error?</Text>
          <Text style={styles.correctionSub}>
            Help us keep the news accurate. Report a correction and we&apos;ll review it promptly.
          </Text>
          <Button
            testID="contact-report-correction"
            title="Report a Correction"
            onPress={reportCorrection}
            icon={<Feather name="flag" size={16} color={colors.onBrandPrimary} />}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  title: { fontSize: fontSize.xl, fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface },
  intro: { fontSize: fontSize.lg, lineHeight: 24, color: colors.onSurfaceSecondary, marginBottom: spacing.lg, fontFamily: fonts.text },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  iconWrap: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.brandTertiary + "66", alignItems: "center", justifyContent: "center" },
  label: { fontSize: fontSize.sm, color: colors.muted, fontWeight: "600", fontFamily: fonts.text, marginBottom: 2 },
  value: { fontSize: fontSize.lg, color: colors.onSurface, fontFamily: fonts.text, lineHeight: 22 },
  correctionCard: {
    marginTop: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brand + "33",
  },
  correctionTitle: { fontSize: fontSize.xl, fontFamily: fonts.display, fontWeight: "700", color: colors.onBrandTertiary, marginBottom: spacing.xs },
  correctionSub: { fontSize: fontSize.base, lineHeight: 22, color: colors.onBrandTertiary, marginBottom: spacing.lg, fontFamily: fonts.text },
});
