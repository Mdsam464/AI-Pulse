import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator, Pressable } from "react-native";
import { useIAP, getAvailablePurchases } from "expo-iap";
import Button from "@/src/components/Button";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { analytics, Events } from "@/src/utils/analytics";
import { colors, spacing, fontSize, fonts } from "@/src/theme";

const PACKAGE_NAME = "com.aipulse.app";

// Two separate subscription products, each with its own base plan + 7-day free trial offer.
const PLANS = {
  monthly: { productId: "aipulse_monthly", basePlanId: "aipulse-monthly", period: "mo" },
  annual: { productId: "aipulse_annual", basePlanId: "aipulse-annual", period: "yr" },
} as const;

const SKUS = [PLANS.monthly.productId, PLANS.annual.productId];

type PlanKey = "monthly" | "annual";
type Pricing = Record<string, { price?: string; period?: string }>;

export default function GooglePlaySubscribe({ onSuccess }: { onSuccess?: () => void }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [queryFailed, setQueryFailed] = useState(false);
  const [fallback, setFallback] = useState<Pricing | null>(null);
  // Captures the plan + price of the purchase in flight so we can log accurate
  // revenue to Firebase/GA4 when it succeeds (subscriptions state stays fresh here).
  const pending = useRef<{ plan?: PlanKey; productId?: string; value?: number; currency?: string }>({});

  const { connected, subscriptions, fetchProducts, requestPurchase, finishTransaction, reconnect } = useIAP({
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
        if (!purchase.isAcknowledgedAndroid) {
          try {
            await finishTransaction({ purchase, isConsumable: false });
          } catch {
            /* server-side safety net also acknowledges if pending */
          }
        }
        await refresh();
        const pid = purchase.productId ?? pending.current.productId ?? "";
        const plan: PlanKey = pid === PLANS.annual.productId ? "annual" : "monthly";
        analytics.track(Events.PURCHASE_SUCCESS, { product_id: pid, plan });
        analytics.trackPurchase({
          productId: pid,
          productName: plan === "annual" ? "AI Pulse Premium (Annual)" : "AI Pulse Premium (Monthly)",
          plan,
          value: pending.current.value,
          currency: pending.current.currency,
          transactionId: purchase.transactionId || purchase.orderId || purchase.purchaseToken,
        });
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

  const loadProducts = useCallback(async () => {
    setLoadingProducts(true);
    setQueryFailed(false);
    setError("");
    try {
      await fetchProducts({ skus: SKUS, type: "subs" });
    } catch {
      setQueryFailed(true);
    } finally {
      setLoadingProducts(false);
    }
  }, [fetchProducts]);

  useEffect(() => {
    if (connected) loadProducts();
  }, [connected, loadProducts]);

  // If connected and the query finished but no products came back, treat it as
  // a failed lookup so we can show guidance + a retry rather than dead buttons.
  useEffect(() => {
    if (connected && !loadingProducts && subscriptions.length === 0) {
      setQueryFailed(true);
    }
  }, [connected, loadingProducts, subscriptions.length]);

  const retry = async () => {
    try {
      await reconnect();
    } catch {
      /* ignore — loadProducts still attempts */
    }
    await loadProducts();
  };

  // Backend fallback pricing (used only if live Play Store prices are unavailable).
  useEffect(() => {
    (async () => {
      try {
        const res = await api<{ pricing: Pricing }>("/subscription/pricing", { auth: false });
        setFallback(res.pricing);
      } catch {
        /* ignore — hardcoded defaults will be used */
      }
    })();
  }, []);

  const offerFor = (productId: string, basePlanId: string): any | undefined => {
    const product: any = subscriptions.find((s: any) => s.id === productId);
    const offers: any[] = product?.subscriptionOffers ?? [];
    const matching = offers.filter(
      (o: any) => (o.basePlanIdAndroid || o.basePlanId) === basePlanId
    );
    // Prefer the offer carrying the free-trial (has an offerId) over the plain base-plan offer.
    const withTrial = matching.find((o: any) => o.offerIdAndroid || o.offerId);
    return withTrial || matching[0] || offers[0];
  };

  const offerTokenFor = (productId: string, basePlanId: string): string | undefined => {
    const offer = offerFor(productId, basePlanId);
    return offer?.offerToken || offer?.offerTokenAndroid;
  };

  // The paid recurring pricing phase (skips the free-trial phase).
  const paidPhaseFor = (productId: string, basePlanId: string): any | undefined => {
    const offer = offerFor(productId, basePlanId);
    const phases: any[] =
      offer?.pricingPhases?.pricingPhaseList ||
      offer?.pricingPhasesAndroid?.pricingPhaseList ||
      offer?.pricingPhaseList ||
      [];
    if (!phases.length) return undefined;
    return [...phases].reverse().find((p: any) => Number(p.priceAmountMicros || 0) > 0) || phases[phases.length - 1];
  };

  // Live localized recurring price string from Google Play.
  const livePriceFor = (productId: string, basePlanId: string): string | undefined => {
    const paid = paidPhaseFor(productId, basePlanId);
    return paid?.formattedPrice || paid?.formattedPriceAndroid;
  };

  // Numeric price + currency for revenue analytics.
  const priceInfoFor = (productId: string, basePlanId: string): { value?: number; currency?: string } => {
    const paid = paidPhaseFor(productId, basePlanId);
    if (!paid) return {};
    const micros = Number(paid.priceAmountMicros || paid.priceAmountMicrosAndroid || 0);
    return {
      value: micros > 0 ? Math.round((micros / 1e6) * 100) / 100 : undefined,
      currency: paid.priceCurrencyCode || paid.priceCurrencyCodeAndroid,
    };
  };

  // Prefer live Play Store price, then backend fallback, then a hardcoded default.
  const priceLabel = (plan: PlanKey): string => {
    const { productId, basePlanId, period } = PLANS[plan];
    const live = livePriceFor(productId, basePlanId);
    const fb = fallback?.[plan];
    const price = live || fb?.price || (plan === "monthly" ? "$3.99" : "$19.99");
    const per = fb?.period || period;
    return `${plan === "monthly" ? "Monthly" : "Annual"} · ${price}/${per}`;
  };

  const buy = async (plan: PlanKey) => {
    setError("");
    setInfo("");
    const { productId, basePlanId } = PLANS[plan];
    const info = priceInfoFor(productId, basePlanId);
    pending.current = { plan, productId, value: info.value, currency: info.currency };
    analytics.track(Events.SUBSCRIBE_TAPPED, { plan, product_id: productId, value: info.value, currency: info.currency });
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

  // Re-check Google Play for any existing (already-paid) subscription on this
  // account and re-activate premium — e.g. after a reinstall or new device.
  const restore = async () => {
    setError("");
    setInfo("");
    setRestoring(true);
    try {
      const purchases: any[] = (await getAvailablePurchases()) || [];
      const mine = purchases.filter((p: any) => SKUS.includes(p.productId));
      let restored = false;
      for (const purchase of mine) {
        try {
          await api("/subscription/google/verify", {
            method: "POST",
            body: {
              packageName: PACKAGE_NAME,
              productId: purchase.productId ?? "",
              purchaseToken: purchase.purchaseToken,
            },
          });
          try {
            await finishTransaction({ purchase, isConsumable: false });
          } catch {
            /* already acknowledged — ignore */
          }
          restored = true;
          break;
        } catch {
          /* not an active/valid subscription — try the next one */
        }
      }
      if (restored) {
        await refresh();
        analytics.track(Events.PURCHASE_SUCCESS, { restored: true });
        setInfo("Your subscription has been restored.");
        onSuccess?.();
      } else {
        setInfo("No active subscription was found for this Google account.");
      }
    } catch (e: any) {
      setError(e?.message || "Couldn't restore purchases. Please try again.");
    } finally {
      setRestoring(false);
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

  if (loadingProducts && subscriptions.length === 0) {
    return (
      <View style={styles.center} testID="billing-loading-products">
        <ActivityIndicator color={colors.onBrandPrimary} />
        <Text style={styles.fine}>Loading plans…</Text>
      </View>
    );
  }

  // Products couldn't be loaded from Google Play — show guidance + retry
  // instead of dead buttons. Usually means the app isn't installed from a
  // Play testing track yet, or the products aren't active/propagated.
  if (queryFailed && subscriptions.length === 0) {
    return (
      <View style={{ gap: spacing.md }} testID="billing-query-failed">
        <Text style={styles.error}>Plans aren&apos;t available right now.</Text>
        <Text style={styles.fine}>
          This can happen if the app isn&apos;t installed from Google Play (Internal testing or
          later), your Google account isn&apos;t a licensed tester, or the subscriptions were only
          just published and are still propagating. Make sure you installed the app via the Play
          testing link, then try again.
        </Text>
        <Button testID="billing-retry" title="Try again" onPress={retry} />
        <Pressable testID="restore-purchases" onPress={restore} disabled={restoring || busy} hitSlop={8} style={styles.restoreBtn}>
          {restoring ? (
            <ActivityIndicator color={colors.onBrandPrimary} size="small" />
          ) : (
            <Text style={styles.restoreText}>Restore purchases</Text>
          )}
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.md }} testID="google-play-subscribe">
      {error ? <Text style={styles.error} testID="billing-error">{error}</Text> : null}
      {info ? <Text style={styles.info} testID="billing-info">{info}</Text> : null}
      <Button testID="subscribe-monthly" title={busy ? "Processing…" : priceLabel("monthly")} onPress={() => buy("monthly")} loading={busy} />
      <Button testID="subscribe-annual" title={busy ? "Processing…" : priceLabel("annual")} onPress={() => buy("annual")} loading={busy} />
      <Text style={styles.fine}>7-day free trial · Cancel anytime in Google Play</Text>
      <Pressable testID="restore-purchases" onPress={restore} disabled={restoring || busy} hitSlop={8} style={styles.restoreBtn}>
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
  restoreText: {
    fontSize: fontSize.base,
    color: colors.onBrandPrimary,
    textAlign: "center",
    fontFamily: fonts.text,
    textDecorationLine: "underline",
  },
});
