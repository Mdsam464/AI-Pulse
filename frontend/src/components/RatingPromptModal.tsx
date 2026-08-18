import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Modal, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { analytics, Events } from "@/src/utils/analytics";
import {
  openStoreListing,
  markRatingPromptDone,
  snoozeRatingPrompt,
} from "@/src/utils/reviewPrompt";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

type Step = "ask" | "positive" | "negative";

/**
 * Friendly two-step in-app rating prompt.
 * Step 1: "Enjoying AI Pulse?" → Yes / Not really.
 *  - Yes  → invite to rate on the Play Store (opens the listing).
 *  - No   → invite to send feedback (routes to Contact), avoids a bad review.
 * The parent controls visibility and marks the prompt handled on close.
 */
export default function RatingPromptModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("ask");

  useEffect(() => {
    if (visible) {
      setStep("ask");
      analytics.track(Events.RATING_PROMPT_SHOWN);
    }
  }, [visible]);

  const close = () => {
    onClose();
  };

  const onLater = async () => {
    analytics.track(Events.RATING_DISMISSED, { step });
    await snoozeRatingPrompt();
    close();
  };

  const onYes = () => {
    analytics.track(Events.RATING_POSITIVE);
    setStep("positive");
  };

  const onNo = () => {
    analytics.track(Events.RATING_NEGATIVE);
    setStep("negative");
  };

  const onRate = async () => {
    analytics.track(Events.RATING_STORE_OPENED);
    await markRatingPromptDone();
    await openStoreListing();
    close();
  };

  const onFeedback = async () => {
    analytics.track(Events.RATING_FEEDBACK_TAPPED);
    await markRatingPromptDone();
    close();
    router.push("/contact");
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onLater}>
      <Pressable style={styles.backdrop} onPress={onLater}>
        <Pressable style={styles.card} onPress={() => {}} testID="rating-prompt">
          <View style={styles.iconWrap}>
            <Feather
              name={step === "negative" ? "message-circle" : "star"}
              size={26}
              color={colors.brand}
            />
          </View>

          {step === "ask" ? (
            <>
              <Text style={styles.title}>Enjoying AI Pulse?</Text>
              <Text style={styles.subtitle}>
                Your feedback helps us bring you smarter AI news every day.
              </Text>
              <Pressable testID="rating-yes" onPress={onYes} style={styles.cta}>
                <Text style={styles.ctaText}>Yes, I love it!</Text>
              </Pressable>
              <Pressable testID="rating-no" onPress={onNo} style={styles.secondary}>
                <Text style={styles.secondaryText}>Not really</Text>
              </Pressable>
            </>
          ) : null}

          {step === "positive" ? (
            <>
              <Text style={styles.title}>Awesome — thank you! 🎉</Text>
              <Text style={styles.subtitle}>
                Would you mind leaving us a quick rating on the Play Store? It takes a
                few seconds and means the world to us.
              </Text>
              <Pressable testID="rating-rate" onPress={onRate} style={styles.cta}>
                <Text style={styles.ctaText}>Rate on Play Store</Text>
              </Pressable>
              <Pressable testID="rating-later" onPress={onLater} style={styles.secondary}>
                <Text style={styles.secondaryText}>Maybe later</Text>
              </Pressable>
            </>
          ) : null}

          {step === "negative" ? (
            <>
              <Text style={styles.title}>Sorry to hear that</Text>
              <Text style={styles.subtitle}>
                We&apos;d love to make it right. Tell us what could be better and we&apos;ll
                take a look.
              </Text>
              <Pressable testID="rating-feedback" onPress={onFeedback} style={styles.cta}>
                <Text style={styles.ctaText}>Send Feedback</Text>
              </Pressable>
              <Pressable testID="rating-close" onPress={onLater} style={styles.secondary}>
                <Text style={styles.secondaryText}>Not now</Text>
              </Pressable>
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: spacing.xl },
  card: { width: "100%", maxWidth: 360, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.md, alignItems: "center" },
  iconWrap: { width: 56, height: 56, borderRadius: radius.pill, backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center", marginBottom: spacing.xs },
  title: { fontSize: fontSize.xl, fontWeight: "800", color: colors.onSurface, fontFamily: fonts.display, textAlign: "center" },
  subtitle: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, fontFamily: fonts.text, lineHeight: 20, textAlign: "center" },
  cta: { height: 52, width: "100%", borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: spacing.sm },
  ctaText: { color: colors.onBrandPrimary, fontSize: fontSize.lg, fontWeight: "800", fontFamily: fonts.text },
  secondary: { alignItems: "center", paddingVertical: spacing.xs },
  secondaryText: { color: colors.muted, fontSize: fontSize.base, fontFamily: fonts.text },
});
