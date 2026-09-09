import React, { useState, useRef } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, TextInput, FlatList, ActivityIndicator, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import ArticleRow, { Article } from "@/src/components/ArticleRow";
import { api } from "@/src/lib/api";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

const SUGGESTIONS = ["GPT", "Funding", "Open source", "Agents", "Robotics", "Safety"];

export default function Search() {
  useScreenView("Search");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Article[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const timer = useRef<any>(null);

  const runSearch = async (q: string) => {
    if (!q.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }
    setLoading(true);
    setSearched(true);
    try {
      const res = await api<{ articles: Article[] }>(`/articles?search=${encodeURIComponent(q)}&limit=40`);
      setResults(res.articles);
    } finally {
      setLoading(false);
    }
  };

  const onChange = (t: string) => {
    setQuery(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => runSearch(t), 350);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]} testID="search-screen">
      <Text style={styles.title}>Search</Text>
      <View style={styles.searchBox}>
        <Feather name="search" size={18} color={colors.muted} />
        <TextInput
          testID="search-input"
          value={query}
          onChangeText={onChange}
          placeholder="Search AI news…"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          returnKeyType="search"
          onSubmitEditing={() => runSearch(query)}
        />
        {query ? (
          <Pressable testID="search-clear" onPress={() => onChange("")} hitSlop={8}>
            <Feather name="x" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {!searched ? (
        <View style={styles.suggestWrap}>
          <Text style={styles.suggestTitle}>Trending searches</Text>
          <View style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} testID={`search-suggest-${s}`} onPress={() => { setQuery(s); runSearch(s); }} style={styles.chip}>
                <Text style={styles.chipText}>{s}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.brand} /></View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(a) => a.id}
          renderItem={({ item }) => <ArticleRow article={item} onPress={() => router.push(`/article/${item.id}`)} />}
          ListEmptyComponent={<View style={styles.center}><Text style={styles.emptyText}>No results for “{query}”.</Text></View>}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: spacing["2xl"] }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  title: { fontSize: fontSize["2xl"], fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  searchBox: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginHorizontal: spacing.lg, paddingHorizontal: spacing.lg, height: 50, borderRadius: radius.pill, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg },
  input: { flex: 1, fontSize: fontSize.lg, color: colors.onSurface, fontFamily: fonts.text },
  suggestWrap: { paddingHorizontal: spacing.lg },
  suggestTitle: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, fontWeight: "600", marginBottom: spacing.md, fontFamily: fonts.text },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  chipText: { fontSize: fontSize.base, color: colors.onSurface, fontFamily: fonts.text },
  center: { paddingVertical: spacing["3xl"], alignItems: "center" },
  emptyText: { color: colors.muted, fontSize: fontSize.base, fontFamily: fonts.text },
});
