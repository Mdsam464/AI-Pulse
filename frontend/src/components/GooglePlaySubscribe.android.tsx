import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import { useIAP } from "expo-iap";
import Button from "@/src/components/Button";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { colors, spacing, fontSize, fonts } from "@/src/theme";

const PACKAGE_NAME = "com.aipulse.app";

// Two separate subscription products, each with its own base plan + 7-day free trial offer.
const PLANS = {
  monthly: { productId: "aipulse_monthly", basePlanId: "aipulse-monthly" },
  annual: { productId: "aipulse_annual", basePlanId: "aipulse-annual" },
} as const;

const SKUS = [PLANS.monthly.productId, PLANS.annual.productId];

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
            productId: purchase.productId ?? "",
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
    if (connected) fetchProducts({ skus: SKUS, type: "subs" });
  }, [connected, fetchProducts]);

  // Pick the offer token for a product's base plan, preferring the offer that
  // carries the free-trial (it has an offerId) over the plain base-plan offer.
  const offerTokenFor = (productId: string, basePlanId: string): string | undefined => {
    const product: any = subscriptions.find((s: any) => s.id === productId);
    const offers: any[] = product?.subscriptionOffers ?? [];
    const matching = offers.filter(
      (o: any) => (o.basePlanIdAndroid || o.basePlanId) === basePlanId
    );
    const withTrial = matching.find((o: any) => o.offerIdAndroid || o.offerId);
    const chosen = withTrial || matching[0] || offers[0];
    return chosen?.offerToken || chosen?.offerTokenAndroid;
  };

  const buy = async (plan: "monthly" | "annual") => {
    setError("");
    const { productId, basePlanId } = PLANS[plan];
    const token = offerTokenFor(productId, basePlanId);
    const subscriptionOffers = token ? [{ sku: productId, offerToken: token }] : undefined;
    try {
      await requestPurchase({
        request: { google: { skus: [productId], ...(subscriptionOffers ? { subscriptionOffers } : {}) } },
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
