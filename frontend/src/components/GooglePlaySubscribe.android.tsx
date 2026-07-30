import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import { useIAP } from "expo-iap";
import Button from "@/src/components/Button";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { colors, spacing, fontSize, fonts } from "@/src/theme";

const PRODUCT_ID = "premium";
const PACKAGE_NAME = "com.aipulse.app";

export default function GooglePlaySubscribe({ onSuccess }: { onSuccess?: () => void }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { connected, subscriptions, fetchProducts, requestPurchase, finishTransaction } = useIAP({
    onPurchaseSuccess: async (purchase: any) => {
      try {
        setBusy(true);
        await api("/subscription/google/verify", {
          method: "POST",
          body: {
            packageName: PACKAGE_NAME,
            productId: purchase.productId ?? PRODUCT_ID,
            purchaseToken: purchase.purchaseToken,
          },
        });
        await finishTransaction({ purchase, isConsumable: false });
        await refresh();
        onSuccess?.();
      } catch (e: any) {
        setError(e?.detail || "We couldn't verify your purchase. Please try again.");
      } finally {
        setBusy(false);
      }
    },
    onPurchaseError: (e: any) => {
      setBusy(false);
      if (e?.code !== "E_USER_CANCELLED") setError(e?.message || "Purchase failed.");
    },
  });

  useEffect(() => {
    if (connected) fetchProducts({ skus: [PRODUCT_ID], type: "subs" });
  }, [connected, fetchProducts]);

  const premium: any = subscriptions.find((s: any) => s.id === PRODUCT_ID);
  const offers: any[] = premium?.subscriptionOffers ?? [];
  const tokenFor = (plan: string) =>
    offers.find((o: any) => (o.basePlanIdAndroid || o.basePlanId) === plan)?.offerToken;

  const buy = async (plan: "monthly" | "annual") => {
    setError("");
    const token = tokenFor(plan);
    const subscriptionOffers = token ? [{ sku: PRODUCT_ID, offerToken: token }] : undefined;
    try {
      await requestPurchase({
        request: { google: { skus: [PRODUCT_ID], ...(subscriptionOffers ? { subscriptionOffers } : {}) } },
        type: "subs",
      });
    } catch (e: any) {
      setError(e?.message || "Could not start purchase.");
    }
  };

  if (!connected) {
    return (
      <View style={styles.center} testID="billing-connecting">
        <ActivityIndicator color={colors.onBrandPrimary} />
        <Text style={styles.fine}>Connecting to Google Play…</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }} testID="google-play-subscribe">
      {error ? <Text style={styles.error} testID="billing-error">{error}</Text> : null}
      <Button testID="subscribe-monthly" title={busy ? "Processing…" : "Monthly · $7.99/mo"} onPress={() => buy("monthly")} loading={busy} />
      <Button testID="subscribe-annual" title={busy ? "Processing…" : "Annual · $70.99/yr"} onPress={() => buy("annual")} loading={busy} />
      <Text style={styles.fine}>7-day free trial · Cancel anytime in Google Play</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: spacing.lg, alignItems: "center", gap: spacing.sm },
  error: { color: colors.brandSecondary, fontSize: fontSize.base, textAlign: "center", fontFamily: fonts.text },
  fine: { fontSize: fontSize.sm, color: "rgba(253,253,251,0.65)", textAlign: "center", fontFamily: fonts.text },
});
