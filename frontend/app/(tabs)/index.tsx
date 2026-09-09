import React, { useCallback, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, FlatList, Pressable, RefreshControl, ActivityIndicator } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import ArticleRow, { Article } from "@/src/components/ArticleRow";
import CategoryChips from "@/src/components/CategoryChips";
import DigestCard from "@/src/components/DigestCard";
import AdBanner from "@/src/components/AdBanner";
import RatingPromptModal from "@/src/components/RatingPromptModal";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { analytics, Events } from "@/src/utils/analytics";
import { shouldShowRatingPrompt } from "@/src/utils/reviewPrompt";
import { colors, spacing, fontSize, fonts, radius, CATEGORIES } from "@/src/theme";

export default function Home() {
  useScreenView("Feed");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [category, setCategory] = useState("all");
  const [articles, setArticles] = useState<Article[]>([]);
  const [featured, setFeatured] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [showRating, setShowRating] = useState(false);

  const load = useCallback(async (cat: string) => {
    const [list, feat] = await Promise.all([
      api<{ articles: Article[] }>(`/articles?category=${cat}&limit=40`),
      api<{ article: Article | null }>(`/articles/featured`),
    ]);
    setArticles(list.articles.filter((a) => a.id !== feat.article?.id));
    setFeatured(feat.article);
    analytics.track(Events.FEED_VIEWED, { category: cat, count: list.articles.length });
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setLoadError(false);
      load(category)
        .catch(() => active && setLoadError(true))
        .finally(() => active && setLoading(false));
      return () => {
        active = false;
      };
    }, [category, load])
  );

  // After enough positive moments, gently invite the user to rate the app.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const t = setTimeout(async () => {
        if (active && (await shouldShowRatingPrompt())) setShowRating(true);
      }, 1200);
      return () => {
        active = false;
        clearTimeout(t);
      };
    }, [])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setLoadError(false);
    try {
      await load(category);
    } catch {
      setLoadError(true);
    } finally {
      setRefreshing(false);
    }
  };

  const renderHeader = () => (
    <View>
      {category === "all" ? <DigestCard /> : null}
      {!user?.is_premium ? <AdBanner /> : null}
      {category === "all" && featured ? (
        <Pressable testID="featured-article" onPress={() => router.push(`/article/${featured.id}`)} style={styles.hero}>
          <Image source={{ uri: featured.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient colors={["transparent", "rgba(28,25,23,0.85)", "#1C1917"]} locations={[0.2, 0.7, 1]} style={StyleSheet.absoluteFill} />
          <View style={styles.heroContent}>
            <View style={styles.heroBadge}>
              <Feather name="zap" size={11} color={colors.onBrandPrimary} />
              <Text style={styles.heroBadgeText}>FEATURED</Text>
            </View>
            <Text style={styles.heroTitle} numberOfLines={3}>{featured.title}</Text>
            <Text style={styles.heroMeta}>{featured.source_name}</Text>
          </View>
        </Pressable>
      ) : null}
      <Text style={styles.sectionTitle}>Latest</Text>
    </View>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]} testID="home-screen">
      <View style={styles.topbar}>
        <Text style={styles.logo}>AI Pulse</Text>
        {user?.is_premium ? (
          <View style={styles.proBadge}>
            <Feather name="star" size={11} color={colors.onBrandPrimary} />
            <Text style={styles.proText}>PRO</Text>
          </View>
        ) : null}
      </View>
      <CategoryChips categories={CATEGORIES} selected={category} onSelect={setCategory} />

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.brand} size="large" /></View>
      ) : (
        <FlatList
          data={articles}
          keyExtractor={(a) => a.id}
          ListHeaderComponent={renderHeader}
          renderItem={({ item }) => <ArticleRow article={item} onPress={() => router.push(`/article/${item.id}`)} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Feather name={loadError ? "wifi-off" : "inbox"} size={40} color={colors.muted} />
              <Text style={styles.emptyText}>
                {loadError ? "Couldn't load stories. Pull down to try again." : "No stories here yet. Pull to refresh."}
              </Text>
              {loadError ? (
                <Pressable testID="feed-retry" onPress={onRefresh} style={styles.retryBtn}>
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              ) : null}
            </View>
          }
          contentContainerStyle={{ paddingBottom: spacing["2xl"] }}
        />
      )}
      <RatingPromptModal visible={showRating} onClose={() => setShowRating(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  topbar: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: spacing.md, position: "relative" },
  logo: { fontSize: fontSize["2xl"], fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface },
  proBadge: { position: "absolute", right: spacing.lg, flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.brand, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  proText: { color: colors.onBrandPrimary, fontSize: 10, fontWeight: "800", fontFamily: fonts.text },
  center: { paddingVertical: spacing["3xl"], alignItems: "center", justifyContent: "center", gap: spacing.md },
  emptyText: { color: colors.muted, fontSize: fontSize.base, fontFamily: fonts.text, textAlign: "center", paddingHorizontal: spacing.xl },
  retryBtn: { marginTop: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.pill, backgroundColor: colors.brand },
  retryText: { color: colors.onBrandPrimary, fontSize: fontSize.base, fontWeight: "700", fontFamily: fonts.text },
  hero: { height: 280, marginHorizontal: spacing.lg, marginBottom: spacing.lg, borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.surfaceSecondary },
  heroContent: { flex: 1, justifyContent: "flex-end", padding: spacing.lg },
  heroBadge: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: colors.brand, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, marginBottom: spacing.sm },
  heroBadgeText: { color: colors.onBrandPrimary, fontSize: 10, fontWeight: "800", letterSpacing: 1, fontFamily: fonts.text },
  heroTitle: { color: colors.onSurfaceInverse, fontSize: fontSize["2xl"], lineHeight: 30, fontFamily: fonts.display, fontWeight: "700" },
  heroMeta: { color: "rgba(253,253,251,0.8)", fontSize: fontSize.sm, marginTop: spacing.xs, fontFamily: fonts.text },
  sectionTitle: { fontSize: fontSize.xl, fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, paddingTop: spacing.xs },
});
