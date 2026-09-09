import React, { useEffect, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Share, Linking, Modal } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { api } from "@/src/lib/api";
import { analytics, Events } from "@/src/utils/analytics";
import { recordPositiveMoment } from "@/src/utils/reviewPrompt";
import { adsAvailable, showRewardedAd } from "@/src/utils/rewardedAd";
import SmartUpsellModal from "@/src/components/SmartUpsellModal";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

export default function ArticleDetail() {
  useScreenView("Article");
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [article, setArticle] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [bookmarked, setBookmarked] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [showAdChoice, setShowAdChoice] = useState(false);
  const [watchingAd, setWatchingAd] = useState(false);
  const [showUpsell, setShowUpsell] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await api<{ article: any }>(`/articles/${id}`);
        setArticle(res.article);
        setBookmarked(res.article.bookmarked);
        setAiSummary(res.article.ai_summary || null);
        recordPositiveMoment(); // reading an article is a positive moment
        analytics.track(Events.ARTICLE_VIEWED, { article_id: id, category: res.article.category, source: res.article.source_name });
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const toggleBookmark = async () => {
    const next = !bookmarked;
    setBookmarked(next);
    try {
      if (next) await api(`/bookmarks/${id}`, { method: "POST" });
      else await api(`/bookmarks/${id}`, { method: "DELETE" });
    } catch {
      setBookmarked(!next);
    }
  };

  const onShare = async () => {
    if (!article) return;
    try {
      await Share.share({ message: `${article.title}\n\n${article.url}`, url: article.url, title: article.title });
    } catch {}
  };

  const generateSummary = async () => {
    setSummaryError("");
    setSummarizing(true);
    try {
      const res = await api<{ ai_summary: string }>(`/articles/${id}/summarize`, { method: "POST" });
      setAiSummary(res.ai_summary);
      recordPositiveMoment(); // generating an AI summary is a strong positive moment
      analytics.track(Events.AI_SUMMARY_GENERATED, { article_id: id });
    } catch (e: any) {
      if (e?.status === 402) {
        setShowAdChoice(true);
        analytics.track(Events.FREE_LIMIT_REACHED, { article_id: id });
        analytics.track(Events.AD_CHOICE_SHOWN, { article_id: id });
      } else {
        setSummaryError(e?.detail || "Could not generate summary.");
      }
    } finally {
      setSummarizing(false);
    }
  };

  const onWatchAd = async () => {
    setShowAdChoice(false);
    setSummaryError("");
    if (!adsAvailable()) {
      setSummaryError("Watch-to-unlock is available in the mobile app.");
      return;
    }
    // Check the daily cap BEFORE showing an ad so users aren't shown an ad they can't be rewarded for.
    try {
      const status = await api<{ ads_remaining: number }>("/summary/reward-status");
      if ((status?.ads_remaining ?? 0) <= 0) {
        analytics.track(Events.AD_REWARD_CAPPED, { article_id: id });
        setShowUpsell(true);
        return;
      }
    } catch {
      /* if status check fails, still let them try; server enforces the cap */
    }
    setWatchingAd(true);
    analytics.track(Events.AD_REWARD_STARTED, { article_id: id });
    let earned = false;
    try {
      earned = await showRewardedAd();
      if (earned) {
        const res = await api<{ ok: boolean; capped?: boolean }>("/summary/reward", { method: "POST" });
        if (res?.capped) {
          analytics.track(Events.AD_REWARD_CAPPED, { article_id: id });
          setWatchingAd(false);
          setShowUpsell(true);
          return;
        }
        analytics.track(Events.AD_REWARD_EARNED, { article_id: id });
      }
    } catch {
      /* ignore */
    } finally {
      setWatchingAd(false);
    }
    if (earned) {
      generateSummary();
    } else {
      setSummaryError("Ad not completed. Try again or go Premium.");
    }
  };

  const onGoPremium = () => {
    setShowAdChoice(false);
    analytics.track(Events.AD_CHOICE_PREMIUM_TAPPED, { article_id: id });
    router.push("/paywall");
  };

  const onUpsellSubscribe = () => {
    setShowUpsell(false);
    router.push("/paywall");
  };

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color={colors.brand} /></View>;
  }
  if (!article) {
    return (
      <View style={styles.center}>
        <Text style={styles.errText}>Article not found.</Text>
        <Pressable onPress={() => router.back()}><Text style={styles.backLink}>Go back</Text></Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container} testID="article-detail">
      <ScrollView contentContainerStyle={{ paddingBottom: 110 }} showsVerticalScrollIndicator={false}>
        <View style={styles.heroWrap}>
          <Image source={{ uri: article.image_url }} style={styles.heroImg} contentFit="cover" />
          <LinearGradient colors={["rgba(28,25,23,0.4)", "transparent"]} style={styles.heroScrim} />
          <Pressable testID="article-back" onPress={() => router.back()} style={[styles.iconBtn, { top: insets.top + spacing.sm }]} hitSlop={8}>
            <Feather name="arrow-left" size={22} color={colors.onSurfaceInverse} />
          </Pressable>
        </View>

        <View style={styles.content}>
          <Text style={styles.category}>{(article.category || "").toUpperCase()} · {article.source_name}</Text>
          <Text style={styles.title}>{article.title}</Text>

          <View style={styles.aiBox} testID="ai-summary-box">
            <View style={styles.aiHeader}>
              <Feather name="zap" size={16} color={colors.onBrandTertiary} />
              <Text style={styles.aiTitle}>AI Takeaway</Text>
            </View>
            {aiSummary ? (
              <Text style={styles.aiText}>{aiSummary}</Text>
            ) : (
              <>
                <Text style={styles.aiHint}>Generate a concise AI summary of this story.</Text>
                {summaryError ? <Text style={styles.aiError}>{summaryError}</Text> : null}
                <Pressable testID="generate-summary" onPress={generateSummary} disabled={summarizing || watchingAd} style={styles.aiBtn}>
                  {summarizing || watchingAd ? (
                    <ActivityIndicator color={colors.onBrandPrimary} size="small" />
                  ) : (
                    <>
                      <Feather name="zap" size={15} color={colors.onBrandPrimary} />
                      <Text style={styles.aiBtnText}>Summarize with AI</Text>
                    </>
                  )}
                </Pressable>
              </>
            )}
          </View>

          <Text style={styles.body}>{article.content || article.summary}</Text>

          <Pressable testID="open-original" onPress={() => Linking.openURL(article.url)} style={styles.openBtn}>
            <Feather name="external-link" size={16} color={colors.brand} />
            <Text style={styles.openText}>Read full story at {article.source_name}</Text>
          </Pressable>
        </View>
      </ScrollView>

      <View style={[styles.actionBar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <Pressable testID="article-bookmark" onPress={toggleBookmark} style={styles.action}>
          <Feather name="bookmark" size={22} color={bookmarked ? colors.brand : colors.onSurface} />
          <Text style={[styles.actionText, bookmarked && { color: colors.brand }]}>{bookmarked ? "Saved" : "Save"}</Text>
        </Pressable>
        <Pressable testID="article-share" onPress={onShare} style={styles.action}>
          <Feather name="share-2" size={22} color={colors.onSurface} />
          <Text style={styles.actionText}>Share</Text>
        </Pressable>
      </View>

      <Modal visible={showAdChoice} transparent animationType="fade" onRequestClose={() => setShowAdChoice(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setShowAdChoice(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalIcon}>
              <Feather name="zap" size={22} color={colors.onBrandPrimary} />
            </View>
            <Text style={styles.modalTitle}>Out of free summaries</Text>
            <Text style={styles.modalBody}>Watch a short ad to unlock one more AI summary, or go Premium for unlimited.</Text>
            <Pressable testID="watch-ad" onPress={onWatchAd} style={styles.modalPrimary}>
              <Feather name="play-circle" size={16} color={colors.onBrandPrimary} />
              <Text style={styles.modalPrimaryText}>Watch Ad · +1 Summary</Text>
            </Pressable>
            <Pressable testID="go-premium" onPress={onGoPremium} style={styles.modalSecondary}>
              <Feather name="star" size={16} color={colors.brand} />
              <Text style={styles.modalSecondaryText}>Go Premium · Unlimited</Text>
            </Pressable>
            <Pressable testID="ad-choice-dismiss" onPress={() => setShowAdChoice(false)} style={styles.modalDismiss}>
              <Text style={styles.modalDismissText}>Not now</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <SmartUpsellModal
        visible={showUpsell}
        onClose={() => setShowUpsell(false)}
        onSubscribe={onUpsellSubscribe}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, gap: spacing.md },
  errText: { fontSize: fontSize.lg, color: colors.onSurface, fontFamily: fonts.text },
  backLink: { color: colors.brand, fontSize: fontSize.lg, fontFamily: fonts.text },
  heroWrap: { height: 300, backgroundColor: colors.surfaceSecondary },
  heroImg: { width: "100%", height: "100%" },
  heroScrim: { position: "absolute", top: 0, left: 0, right: 0, height: 120 },
  iconBtn: { position: "absolute", left: spacing.lg, width: 40, height: 40, borderRadius: radius.pill, backgroundColor: "rgba(28,25,23,0.45)", alignItems: "center", justifyContent: "center" },
  content: { padding: spacing.xl },
  category: { fontSize: fontSize.sm, letterSpacing: 1, color: colors.brand, fontWeight: "700", marginBottom: spacing.sm, fontFamily: fonts.text },
  title: { fontSize: fontSize["3xl"], lineHeight: 38, color: colors.onSurface, fontFamily: fonts.display, fontWeight: "700", marginBottom: spacing.xl },
  aiBox: { backgroundColor: colors.brandTertiary, borderRadius: radius.md, padding: spacing.lg, marginBottom: spacing.xl },
  aiHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  aiTitle: { fontSize: fontSize.base, fontWeight: "800", color: colors.onBrandTertiary, letterSpacing: 0.5, fontFamily: fonts.text },
  aiText: { fontSize: fontSize.lg, lineHeight: 26, color: colors.onBrandTertiary, fontFamily: fonts.text },
  aiHint: { fontSize: fontSize.base, color: colors.onBrandTertiary, marginBottom: spacing.md, fontFamily: fonts.text },
  aiError: { fontSize: fontSize.sm, color: colors.error, marginBottom: spacing.sm, fontFamily: fonts.text },
  aiBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, height: 46, borderRadius: radius.pill, backgroundColor: colors.brand },
  aiBtnText: { color: colors.onBrandPrimary, fontSize: fontSize.base, fontWeight: "700", fontFamily: fonts.text },
  body: { fontSize: fontSize.lg, lineHeight: 28, color: colors.onSurfaceSecondary, fontFamily: fonts.text },
  openBtn: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xl, paddingVertical: spacing.md },
  openText: { color: colors.brand, fontSize: fontSize.base, fontWeight: "600", fontFamily: fonts.text },
  actionBar: { position: "absolute", bottom: 0, left: 0, right: 0, flexDirection: "row", backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md, paddingHorizontal: spacing.xl, gap: spacing["2xl"] },
  action: { alignItems: "center", gap: 2 },
  actionText: { fontSize: fontSize.sm, color: colors.onSurface, fontFamily: fonts.text },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: spacing.xl },
  modalCard: { width: "100%", maxWidth: 360, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.xl, alignItems: "center", gap: spacing.md },
  modalIcon: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  modalTitle: { fontSize: fontSize.xl, fontWeight: "800", color: colors.onSurface, fontFamily: fonts.display, textAlign: "center" },
  modalBody: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, textAlign: "center", fontFamily: fonts.text, marginBottom: spacing.sm },
  modalPrimary: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, height: 50, borderRadius: radius.pill, backgroundColor: colors.brand, width: "100%" },
  modalPrimaryText: { color: colors.onBrandPrimary, fontSize: fontSize.base, fontWeight: "700", fontFamily: fonts.text },
  modalSecondary: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, height: 50, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.brand, width: "100%" },
  modalSecondaryText: { color: colors.brand, fontSize: fontSize.base, fontWeight: "700", fontFamily: fonts.text },
  modalDismiss: { paddingVertical: spacing.sm },
  modalDismissText: { color: colors.muted, fontSize: fontSize.base, fontFamily: fonts.text },
});
