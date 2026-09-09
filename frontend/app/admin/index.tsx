import React, { useCallback, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import Button from "@/src/components/Button";
import { api } from "@/src/lib/api";
import { crash } from "@/src/utils/crash";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

type Tab = "overview" | "revenue" | "sources" | "logs";

export default function Admin() {
  useScreenView("Admin");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<any>(null);
  const [revenue, setRevenue] = useState<any>(null);
  const [sources, setSources] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [adding, setAdding] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [msg, setMsg] = useState("");

  const loadAll = useCallback(async () => {
    const [s, rev, src, lg] = await Promise.all([
      api<{ users: number }>("/admin/stats"),
      api<any>("/admin/revenue"),
      api<{ sources: any[] }>("/admin/sources"),
      api<{ logs: any[] }>("/admin/logs"),
    ]);
    setStats(s);
    setRevenue(rev);
    setSources(src.sources);
    setLogs(lg.logs);
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      loadAll().finally(() => setLoading(false));
    }, [loadAll])
  );

  const addSource = async () => {
    if (!name.trim() || !url.trim()) return;
    setAdding(true);
    try {
      await api("/admin/sources", { method: "POST", body: { name: name.trim(), url: url.trim() } });
      setName("");
      setUrl("");
      await loadAll();
    } finally {
      setAdding(false);
    }
  };

  const deleteSource = async (sid: string) => {
    await api(`/admin/sources/${sid}`, { method: "DELETE" });
    await loadAll();
  };

  const runIngest = async () => {
    setIngesting(true);
    setMsg("");
    try {
      const res = await api<{ ingested: number }>("/admin/ingest", { method: "POST" });
      setMsg(`Ingested ${res.ingested} new articles.`);
      await loadAll();
    } finally {
      setIngesting(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]} testID="admin-screen">
      <View style={styles.header}>
        <Pressable testID="admin-back" onPress={() => router.back()} hitSlop={10}>
          <Feather name="arrow-left" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>Admin Panel</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.tabs}>
        {(["overview", "revenue", "sources", "logs"] as Tab[]).map((t) => (
          <Pressable key={t} testID={`admin-tab-${t}`} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabActive]}>
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>{t[0].toUpperCase() + t.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.brand} /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing["3xl"] }}>
          {tab === "overview" && stats && (
            <View>
              <View style={styles.statsGrid}>
                <Stat label="Users" value={stats.users} icon="users" />
                <Stat label="Articles" value={stats.articles} icon="file-text" />
                <Stat label="Sources" value={stats.sources} icon="rss" />
                <Stat label="Premium" value={stats.premium_users} icon="star" />
                <Stat label="AI Summaries" value={stats.summaries} icon="zap" />
              </View>
              <Button testID="admin-ingest" title={ingesting ? "Ingesting…" : "Run Ingestion Now"} onPress={runIngest} loading={ingesting} style={{ marginTop: spacing.lg }} />
              <Button testID="admin-test-crash" title="Send Test Crash (Crashlytics)" onPress={() => crash.testCrash()} variant="secondary" style={{ marginTop: spacing.md }} />
              <Text style={styles.msg}>Forces a crash on a real build to verify Crashlytics — no effect on web/Expo Go.</Text>
              {msg ? <Text style={styles.msg}>{msg}</Text> : null}
            </View>
          )}

          {tab === "revenue" && revenue && (
            <View>
              <View style={styles.mrrRow}>
                <View style={styles.mrrCard} testID="admin-mrr">
                  <Text style={styles.mrrLabel}>Estimated MRR</Text>
                  <Text style={styles.mrrValue}>${revenue.mrr.toFixed(2)}</Text>
                  <Text style={styles.mrrSub}>{revenue.currency} / month</Text>
                </View>
                <View style={styles.mrrCard} testID="admin-arr">
                  <Text style={styles.mrrLabel}>Estimated ARR</Text>
                  <Text style={styles.mrrValue}>${revenue.arr.toFixed(2)}</Text>
                  <Text style={styles.mrrSub}>{revenue.currency} / year</Text>
                </View>
              </View>

              <View style={styles.statsGrid}>
                <Stat label="Active" value={revenue.subscribers.active} icon="check-circle" />
                <Stat label="Trialing" value={revenue.subscribers.trialing} icon="clock" />
                <Stat label="Cancelled" value={revenue.subscribers.cancelled} icon="x-circle" />
                <Stat label="Monthly" value={revenue.plans.monthly} icon="calendar" />
                <Stat label="Annual" value={revenue.plans.annual} icon="award" />
                <Stat label="Total Users" value={revenue.subscribers.total_users} icon="users" />
              </View>

              {revenue.trial_pipeline_mrr > 0 ? (
                <Text style={styles.msg}>Trial pipeline: ${revenue.trial_pipeline_mrr.toFixed(2)}/mo potential once trials convert.</Text>
              ) : null}
              <Text style={styles.msg}>{revenue.note}</Text>
            </View>
          )}

          {tab === "sources" && (
            <View>
              <Text style={styles.sectionLabel}>ADD SOURCE</Text>
              <TextInput testID="admin-source-name" value={name} onChangeText={setName} placeholder="Source name" placeholderTextColor={colors.muted} style={styles.input} />
              <TextInput testID="admin-source-url" value={url} onChangeText={setUrl} placeholder="RSS feed URL" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" />
              <Button testID="admin-add-source" title="Add Source" onPress={addSource} loading={adding} variant="secondary" style={{ marginBottom: spacing.lg }} />

              <Text style={styles.sectionLabel}>SOURCES ({sources.length})</Text>
              {sources.map((s) => (
                <View key={s.source_id} style={styles.srcRow} testID={`admin-source-${s.source_id}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.srcName}>{s.name}</Text>
                    <Text style={styles.srcUrl} numberOfLines={1}>{s.url}</Text>
                  </View>
                  <View style={[styles.statusDot, { backgroundColor: s.last_status === "success" ? colors.success : s.last_status === "error" ? colors.error : colors.warning }]} />
                  <Pressable testID={`admin-delete-${s.source_id}`} onPress={() => deleteSource(s.source_id)} hitSlop={8}>
                    <Feather name="trash-2" size={18} color={colors.error} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          {tab === "logs" && (
            <View>
              <Text style={styles.sectionLabel}>INGESTION LOGS</Text>
              {logs.length === 0 ? <Text style={styles.emptyText}>No logs yet.</Text> : null}
              {logs.map((l, i) => (
                <View key={i} style={styles.logRow}>
                  <Feather name={l.status === "success" ? "check-circle" : "alert-circle"} size={16} color={l.status === "success" ? colors.success : colors.error} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.logSrc}>{l.source_name}</Text>
                    <Text style={styles.logMsg}>{l.message}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function Stat({ label, value, icon }: { label: string; value: number; icon: any }) {
  return (
    <View style={styles.statCard}>
      <Feather name={icon} size={18} color={colors.brand} />
      <Text style={styles.statValue}>{value ?? 0}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  title: { fontSize: fontSize.xl, fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface },
  tabs: { flexDirection: "row", paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.sm },
  tab: { flex: 1, height: 38, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  tabActive: { backgroundColor: colors.surfaceInverse, borderColor: colors.surfaceInverse },
  tabText: { fontSize: fontSize.base, fontWeight: "600", color: colors.onSurfaceSecondary, fontFamily: fonts.text },
  tabTextActive: { color: colors.onSurfaceInverse },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  mrrRow: { flexDirection: "row", gap: spacing.md, marginBottom: spacing.md },
  mrrCard: { flex: 1, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceInverse, gap: spacing.xs },
  mrrLabel: { fontSize: fontSize.sm, color: colors.onSurfaceInverse, opacity: 0.7, fontFamily: fonts.text },
  mrrValue: { fontSize: fontSize["3xl"], fontWeight: "800", color: colors.onSurfaceInverse, fontFamily: fonts.display },
  mrrSub: { fontSize: fontSize.sm, color: colors.onSurfaceInverse, opacity: 0.7, fontFamily: fonts.text },
  statCard: { width: "47%", padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border, gap: spacing.xs },
  statValue: { fontSize: fontSize["2xl"], fontWeight: "800", color: colors.onSurface, fontFamily: fonts.display },
  statLabel: { fontSize: fontSize.sm, color: colors.muted, fontFamily: fonts.text },
  msg: { color: colors.success, fontSize: fontSize.base, marginTop: spacing.md, textAlign: "center", fontFamily: fonts.text },
  sectionLabel: { fontSize: fontSize.sm, letterSpacing: 1, color: colors.muted, fontWeight: "700", marginBottom: spacing.sm, marginTop: spacing.sm, fontFamily: fonts.text },
  input: { height: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.lg, fontSize: fontSize.base, color: colors.onSurface, backgroundColor: colors.surfaceSecondary, marginBottom: spacing.md, fontFamily: fonts.text },
  srcRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  srcName: { fontSize: fontSize.lg, fontWeight: "600", color: colors.onSurface, fontFamily: fonts.text },
  srcUrl: { fontSize: fontSize.sm, color: colors.muted, marginTop: 2, fontFamily: fonts.text },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  logRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  logSrc: { fontSize: fontSize.base, fontWeight: "600", color: colors.onSurface, fontFamily: fonts.text },
  logMsg: { fontSize: fontSize.sm, color: colors.muted, marginTop: 2, fontFamily: fonts.text },
  emptyText: { color: colors.muted, fontSize: fontSize.base, fontFamily: fonts.text },
});
