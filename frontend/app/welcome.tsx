import React from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, ImageBackground, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Button from "@/src/components/Button";
import { colors, spacing, fontSize, fonts } from "@/src/theme";

const HERO =
  "https://images.unsplash.com/photo-1677442135703-1787eea5ce01?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NDQ2NDF8MHwxfHNlYXJjaHwyfHxhcnRpZmljaWFsJTIwaW50ZWxsaWdlbmNlJTIwdGVjaG5vbG9neSUyMGFic3RyYWN0fGVufDB8fHx8MTc4Mjc5MjQ1NXww&ixlib=rb-4.1.0&q=85";

export default function Welcome() {
  useScreenView("Welcome");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { height } = useWindowDimensions();

  return (
    <View style={styles.container} testID="welcome-screen">
      <StatusBar style="light" />
      <ImageBackground source={{ uri: HERO }} style={styles.bg} resizeMode="cover">
        <LinearGradient
          colors={["rgba(28,25,23,0.1)", "rgba(28,25,23,0.55)", "#1C1917"]}
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.content, { paddingBottom: insets.bottom + spacing.xl, paddingTop: insets.top + spacing.lg }]}>
          <Text style={styles.kicker}>AI PULSE</Text>
          <View style={{ flex: 1 }} />
          <Text style={styles.headline}>The world of AI,{"\n"}distilled for you.</Text>
          <Text style={styles.sub}>
            Personalized AI news, instant summaries, and the signal beneath the noise — every single day.
          </Text>
          <Button testID="welcome-get-started" title="Get Started" onPress={() => router.push("/auth")} style={{ marginTop: spacing.xl }} />
          <Text style={styles.terms}>Curated from trusted sources worldwide</Text>
        </View>
      </ImageBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceInverse },
  bg: { flex: 1 },
  content: { flex: 1, paddingHorizontal: spacing.xl },
  kicker: { color: colors.onSurfaceInverse, fontSize: fontSize.base, letterSpacing: 3, fontWeight: "700", fontFamily: fonts.text },
  headline: { color: colors.onSurfaceInverse, fontSize: fontSize["4xl"], lineHeight: 44, fontFamily: fonts.display, fontWeight: "700" },
  sub: { color: "rgba(253,253,251,0.82)", fontSize: fontSize.lg, lineHeight: 24, marginTop: spacing.lg, fontFamily: fonts.text },
  terms: { color: "rgba(253,253,251,0.6)", fontSize: fontSize.sm, textAlign: "center", marginTop: spacing.lg, fontFamily: fonts.text },
});
