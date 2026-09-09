import React, { useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, Pressable, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import Button from "@/src/components/Button";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { analytics, Events } from "@/src/utils/analytics";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

type Step = {
  key: string;
  question: string;
  hint: string;
  multi: boolean;
  options: { value: string; label: string; icon?: any }[];
};

const STEPS: Step[] = [
  {
    key: "user_type",
    question: "Who are you?",
    hint: "We'll tune the tone and depth for you.",
    multi: false,
    options: [
      { value: "Enthusiast", label: "AI Enthusiast", icon: "zap" },
      { value: "Builder", label: "Founder / Builder", icon: "tool" },
      { value: "Researcher", label: "Researcher / Developer", icon: "code" },
      { value: "Student", label: "Student", icon: "book" },
      { value: "Other", label: "Just curious", icon: "compass" },
    ],
  },
  {
    key: "content_types",
    question: "What do you like to read?",
    hint: "Pick all that apply.",
    multi: true,
    options: [
      { value: "quick", label: "Quick takes", icon: "clock" },
      { value: "deep", label: "Deep dives", icon: "layers" },
      { value: "tutorials", label: "Tutorials & how-tos", icon: "play" },
      { value: "funding", label: "Funding & business", icon: "dollar-sign" },
      { value: "papers", label: "Research papers", icon: "file-text" },
    ],
  },
  {
    key: "interests",
    question: "What are you tracking?",
    hint: "Choose the topics for your feed.",
    multi: true,
    options: [
      { value: "models", label: "Models", icon: "cpu" },
      { value: "tools", label: "Tools", icon: "tool" },
      { value: "research", label: "Research", icon: "book-open" },
      { value: "startups", label: "Startups", icon: "trending-up" },
    ],
  },
  {
    key: "alert_mode",
    question: "How should we reach you?",
    hint: "Choose your preferred alert channel.",
    multi: false,
    options: [
      { value: "push", label: "Push notifications", icon: "bell" },
      { value: "email", label: "Email alerts", icon: "mail" },
    ],
  },
  {
    key: "frequency",
    question: "How often?",
    hint: "You can change this anytime in settings.",
    multi: false,
    options: [
      { value: "realtime", label: "Breaking news", icon: "radio" },
      { value: "daily", label: "Daily digest", icon: "sun" },
      { value: "weekly", label: "Weekly roundup", icon: "calendar" },
    ],
  },
];

export default function Onboarding() {
  useScreenView("Onboarding");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { setUser, logout } = useAuth();
  const [stepIdx, setStepIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, any>>({
    content_types: [],
    interests: [],
  });
  const [saving, setSaving] = useState(false);

  const step = STEPS[stepIdx];
  const current = answers[step.key];
  const canNext = step.multi ? (current?.length || 0) > 0 : !!current;

  const select = (value: string) => {
    if (step.multi) {
      const arr: string[] = answers[step.key] || [];
      const next = arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
      setAnswers({ ...answers, [step.key]: next });
    } else {
      setAnswers({ ...answers, [step.key]: value });
    }
  };

  const isSelected = (value: string) => (step.multi ? (answers[step.key] || []).includes(value) : answers[step.key] === value);

  const next = async () => {
    if (stepIdx < STEPS.length - 1) {
      setStepIdx(stepIdx + 1);
      return;
    }
    setSaving(true);
    try {
      const res = await api<{ user: any }>("/onboarding", {
        method: "POST",
        body: {
          user_type: answers.user_type,
          content_types: answers.content_types || [],
          interests: answers.interests || [],
          alert_mode: answers.alert_mode || "push",
          frequency: answers.frequency || "daily",
        },
      });
      setUser(res.user);
      analytics.track(Events.ONBOARDING_COMPLETE, { user_type: answers.user_type });
      router.replace("/(tabs)");
    } finally {
      setSaving(false);
    }
  };

  const back = () => {
    if (stepIdx > 0) setStepIdx(stepIdx - 1);
    else logout();
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.md }]} testID="onboarding-screen">
      <View style={styles.header}>
        <Pressable testID="onboarding-back" onPress={back} hitSlop={10}>
          <Feather name="arrow-left" size={24} color={colors.onSurface} />
        </Pressable>
        <View style={styles.progressTrack}>
          {STEPS.map((_, i) => (
            <View key={i} style={[styles.progressDot, i <= stepIdx && styles.progressDotActive]} />
          ))}
        </View>
        <Text style={styles.stepCount}>{stepIdx + 1}/{STEPS.length}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.question}>{step.question}</Text>
        <Text style={styles.hint}>{step.hint}</Text>
        <View style={styles.options}>
          {step.options.map((opt) => {
            const sel = isSelected(opt.value);
            return (
              <Pressable
                key={opt.value}
                testID={`onboarding-option-${opt.value}`}
                onPress={() => select(opt.value)}
                style={[styles.option, sel && styles.optionActive]}
              >
                <View style={[styles.optIcon, sel && styles.optIconActive]}>
                  <Feather name={opt.icon} size={18} color={sel ? colors.onBrandPrimary : colors.onSurfaceSecondary} />
                </View>
                <Text style={[styles.optLabel, sel && { color: colors.onSurface, fontWeight: "700" }]}>{opt.label}</Text>
                {sel ? <Feather name="check" size={18} color={colors.brand} /> : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          testID="onboarding-next"
          title={stepIdx === STEPS.length - 1 ? "Build my feed" : "Continue"}
          onPress={next}
          disabled={!canNext}
          loading={saving}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.lg, gap: spacing.md, marginBottom: spacing.lg },
  progressTrack: { flex: 1, flexDirection: "row", gap: spacing.xs },
  progressDot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.surfaceTertiary },
  progressDotActive: { backgroundColor: colors.brand },
  stepCount: { fontSize: fontSize.sm, color: colors.muted, fontFamily: fonts.text, fontWeight: "600" },
  body: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  question: { fontSize: fontSize["3xl"], lineHeight: 38, color: colors.onSurface, fontFamily: fonts.display, fontWeight: "700" },
  hint: { fontSize: fontSize.lg, color: colors.onSurfaceSecondary, marginTop: spacing.sm, marginBottom: spacing.xl, fontFamily: fonts.text },
  options: { gap: spacing.md },
  option: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: spacing.md,
  },
  optionActive: { borderColor: colors.brand, backgroundColor: colors.brandTertiary + "55" },
  optIcon: { width: 38, height: 38, borderRadius: radius.sm, backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  optIconActive: { backgroundColor: colors.brand },
  optLabel: { flex: 1, fontSize: fontSize.lg, color: colors.onSurfaceSecondary, fontFamily: fonts.text, fontWeight: "500" },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
});
