import React, { useCallback, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, FlatList, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import ArticleRow, { Article } from "@/src/components/ArticleRow";
import { api } from "@/src/lib/api";
import { colors, spacing, fontSize, fonts } from "@/src/theme";

export default function Saved() {
  useScreenView("Saved");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      api<{ articles: Article[] }>("/bookmarks")
        .then((res) => active && setArticles(res.articles))
        .finally(() => active && setLoading(false));
      return () => { active = false; };
    }, [])
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]} testID="saved-screen">
      <Text style={styles.title}>Saved</Text>
      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.brand} /></View>
      ) : (
        <FlatList
          data={articles}
          keyExtractor={(a) => a.id}
          renderItem={({ item }) => <ArticleRow article={item} onPress={() => router.push(`/article/${item.id}`)} />}
          ListEmptyComponent={
            <View style={styles.center}>
              <Feather name="bookmark" size={40} color={colors.muted} />
              <Text style={styles.emptyText}>No saved stories yet.</Text>
              <Text style={styles.emptySub}>Tap the bookmark icon on any article to save it for later.</Text>
            </View>
          }
          contentContainerStyle={{ paddingBottom: spacing["2xl"] }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  title: { fontSize: fontSize["2xl"], fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  center: { paddingVertical: spacing["3xl"], alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.xl },
  emptyText: { color: colors.onSurface, fontSize: fontSize.lg, fontWeight: "600", fontFamily: fonts.text, marginTop: spacing.sm },
  emptySub: { color: colors.muted, fontSize: fontSize.base, textAlign: "center", fontFamily: fonts.text },
});
