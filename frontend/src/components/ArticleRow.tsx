import React from "react";
import { Pressable, View, Text, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { Feather } from "@expo/vector-icons";
import { colors, radius, spacing, fontSize, fonts } from "@/src/theme";

export type Article = {
  id: string;
  title: string;
  summary?: string;
  source_name?: string;
  image_url?: string;
  category?: string;
  published_at?: string;
  featured?: boolean;
  bookmarked?: boolean;
  has_ai_summary?: boolean;
};

function timeAgo(iso?: string) {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return "Just now";
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

export default function ArticleRow({ article, onPress }: { article: Article; onPress: () => void }) {
  return (
    <Pressable testID={`article-row-${article.id}`} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <View style={styles.left}>
        <Text style={styles.category}>{(article.category || "").toUpperCase()}</Text>
        <Text style={styles.title} numberOfLines={3}>
          {article.title}
        </Text>
        <View style={styles.meta}>
          <Text style={styles.metaText} numberOfLines={1}>
            {article.source_name} · {timeAgo(article.published_at)}
          </Text>
          {article.bookmarked ? <Feather name="bookmark" size={13} color={colors.brand} style={{ marginLeft: spacing.sm }} /> : null}
        </View>
      </View>
      <Image source={{ uri: article.image_url }} style={styles.thumb} contentFit="cover" transition={200} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    gap: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  left: { flex: 1, justifyContent: "center" },
  category: { fontSize: 10, letterSpacing: 1, color: colors.brand, fontWeight: "700", marginBottom: spacing.xs, fontFamily: fonts.text },
  title: { fontSize: fontSize.lg, lineHeight: 22, color: colors.onSurface, fontFamily: fonts.display, fontWeight: "600" },
  meta: { flexDirection: "row", alignItems: "center", marginTop: spacing.sm },
  metaText: { fontSize: fontSize.sm, color: colors.muted, fontFamily: fonts.text },
  thumb: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
});
