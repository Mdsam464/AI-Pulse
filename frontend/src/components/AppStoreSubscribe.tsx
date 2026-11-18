// iOS App Store subscription UI (RevenueCat). Prices come from RevenueCat —
// never hardcoded. Rendered only on iOS by the paywall; on other platforms the
// RevenueCat provider is a no-op stub so this stays inert.
import React, { useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, Pressable } from "react-native";
import type { PurchasesPackage } from "react-native-purchases";
import Button from "@/src/components/Button";
import { useSubscription } from "@/src/lib/revenuecat";
import { useAuth } from "@/src/context/AuthContext";
import { useRouter } from "expo-router";
import { colors, spacing, fontSize, fonts } from "@/src/theme";

export default function AppStoreSubscribe({ onSuccess }: { onSuccess?: () => void }) {
  const { offering, loading, purchasing, restoring, error, purchase, restore } = useSubscription();
  const { user, refresh } = useAuth();
  const router = useRouter();
  const [info, setInfo] = useState("");

  const packages = offering?.availablePackages ?? [];
  const monthly =
    packages.find((p: PurchasesPackage) => p.packageType === "MONTHLY") ||
    packages.find((p: PurchasesPackage) => /month/i.test(p.identifier));
  const annual =
    packages.find((p: PurchasesPackage) => p.packageType === "ANNUAL") ||
    packages.find((p: PurchasesPackage) => /annual|year/i.test(p.identifier));

  const buy = async (pkg?: PurchasesPackage) => {
    if (!pkg) return;
    setInfo("");
    if (!user) {
      router.push("/auth");
      return;
    }
    const ok = await purchase(pkg);
    if (ok) {
      await refresh();
      onSuccess?.();
    }
  };

  const onRestore = async () => {
    setInfo("");
    const ok = await restore();
    if (ok) {
      await refresh();
      setInfo("Your subscription has been restored.");
      onSuccess?.();
    } else {
      setInfo("No active subscription was found for this Apple ID.");
    }
  };

  if (loading) {
    return (
      <View style={styles.center} testID="billing-loading-products">
        <ActivityIndicator color={colors.onBrandPrimary} />
        <Text style={styles.fine}>Loading plans…</Text>
      </View>
    );
  }

  if (!offering || packages.length === 0) {
    return (
      <View style={{ gap: spacing.sm }} testID="billing-unavailable">
        <Text style={styles.fine}>
          Subscription options are unavailable right now. Please try again later.
        </Text>
        {error ? (
          <Text style={styles.error} testID="billing-unavailable-reason">
            {error}
          </Text>
        ) : null}
        <Pressable testID="restore-purchases" onPress={onRestore} disabled={restoring} hitSlop={8} style={styles.restoreBtn}>
          {restoring ? (
            <ActivityIndicator color={colors.onBrandPrimary} size="small" />
          ) : (
            <Text style={styles.restoreText}>Restore purchases</Text>
          )}
        </Pressable>
      </View>
    );
  }

  const label = (pkg: PurchasesPackage | undefined, period: "mo" | "yr") => {
    const price = pkg?.product?.priceString || "";
    return `${period === "yr" ? "Annual" : "Monthly"} · ${price}/${period}`;
  };

  return (
    <View style={{ gap: spacing.md }} testID="app-store-subscribe">
      {error ? <Text style={styles.error} testID="billing-error">{error}</Text> : null}
      {info ? <Text style={styles.info} testID="billing-info">{info}</Text> : null}
      {monthly ? (
        <Button testID="subscribe-monthly" title={purchasing ? "Processing…" : label(monthly, "mo")} onPress={() => buy(monthly)} loading={purchasing} />
      ) : null}
      {annual ? (
        <Button testID="subscribe-annual" title={purchasing ? "Processing…" : label(annual, "yr")} onPress={() => buy(annual)} loading={purchasing} />
      ) : null}
      <Text style={styles.fine}>7-day free trial · Cancel anytime in Settings</Text>
      <Pressable testID="restore-purchases" onPress={onRestore} disabled={restoring || purchasing} hitSlop={8} style={styles.restoreBtn}>
        {restoring ? (
          <ActivityIndicator color={colors.onBrandPrimary} size="small" />
        ) : (
          <Text style={styles.restoreText}>Restore purchases</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: spacing.lg, alignItems: "center", gap: spacing.sm },
  error: { color: colors.brandSecondary, fontSize: fontSize.base, textAlign: "center", fontFamily: fonts.text },
  info: { color: colors.onBrandPrimary, fontSize: fontSize.base, textAlign: "center", fontFamily: fonts.text },
  fine: { fontSize: fontSize.sm, color: "rgba(253,253,251,0.65)", textAlign: "center", fontFamily: fonts.text },
  restoreBtn: { alignSelf: "center", paddingVertical: spacing.xs, minHeight: 44, justifyContent: "center" },
  restoreText: { fontSize: fontSize.base, color: colors.onBrandPrimary, textAlign: "center", fontFamily: fonts.text, textDecorationLine: "underline" },
});
