// iOS RevenueCat integration. Premium truth on iOS is the RevenueCat SDK
// (customerInfo.entitlements.active["pro"]). We also mirror the active
// entitlement to our backend so server-enforced features (the AI summary
// limit) unlock for iOS subscribers.
import React, { createContext, useContext, useCallback, useEffect, useRef, useState } from "react";
import Purchases, { LOG_LEVEL } from "react-native-purchases";
import type { CustomerInfo, PurchasesPackage, PurchasesOffering } from "react-native-purchases";
import { api } from "@/src/lib/api";
import { useAuth } from "@/src/context/AuthContext";
import { analytics, Events } from "@/src/utils/analytics";

const IOS_API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY;
export const REVENUECAT_ENTITLEMENT = "pro";
export const rcEnabled = true;

// Called once at module scope in app/_layout.tsx, before any component mounts.
export function initializeRevenueCat() {
  if (!IOS_API_KEY) throw new Error("RevenueCat iOS API key not found — run Setup");
  Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
  Purchases.configure({ apiKey: IOS_API_KEY });
}

type Ctx = {
  offering: PurchasesOffering | null;
  isSubscribed: boolean;
  identityReady: boolean;
  loading: boolean;
  purchasing: boolean;
  restoring: boolean;
  error: string;
  purchase: (pkg: PurchasesPackage) => Promise<boolean>;
  restore: () => Promise<boolean>;
};

const Context = createContext<Ctx | null>(null);
export const useSubscription = () => {
  const c = useContext(Context);
  if (!c) throw new Error("useSubscription must be used within SubscriptionProvider");
  return c;
};

export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  const { user, refresh } = useAuth();
  const [offering, setOffering] = useState<PurchasesOffering | null>(null);
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState("");
  // The ACTIVE RevenueCat app user id (reactive). Readiness is based on this,
  // NOT customerInfo.originalAppUserId — the latter keeps the first-launch
  // anonymous id forever and would block every signed-in buyer.
  const [appUserId, setAppUserId] = useState<string | null>(null);
  const identityRef = useRef<string | null>(null);
  const lastSyncedRef = useRef<string>("");

  // Bind RevenueCat identity to our stable backend user id on every auth change.
  useEffect(() => {
    (async () => {
      try {
        if (user?.id && identityRef.current !== user.id) {
          const { customerInfo: ci } = await Purchases.logIn(user.id);
          identityRef.current = user.id;
          setCustomerInfo(ci);
          setAppUserId(await Purchases.getAppUserID());
        } else if (!user?.id && identityRef.current) {
          const { customerInfo: ci } = await Purchases.logOut();
          identityRef.current = null;
          setCustomerInfo(ci);
          setAppUserId(await Purchases.getAppUserID());
        }
      } catch (e: any) {
        setError(String(e?.message || e));
      }
    })();
  }, [user?.id]);

  // Fetch offerings + subscribe to customer-info updates (purchase/renewal/restore).
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const offerings = await Purchases.getOfferings();
        // Prefer the Current offering, but fall back to "default" or the first
        // available offering so an unset "Current" in RevenueCat doesn't hide
        // the paywall. Also surface when StoreKit returned zero products.
        const all = offerings.all ?? {};
        const chosen =
          offerings.current ??
          all["default"] ??
          (Object.values(all)[0] as PurchasesOffering | undefined) ??
          null;
        if (active) {
          setOffering(chosen);
          if (!chosen || (chosen.availablePackages?.length ?? 0) === 0) {
            setError(
              "No subscription products were returned by the App Store. Check that your products are approved in App Store Connect, linked in RevenueCat, and that the Paid Apps agreement is active."
            );
          }
        }
        const ci = await Purchases.getCustomerInfo();
        if (active) setCustomerInfo(ci);
      } catch (e: any) {
        if (active) setError(String(e?.message || e));
      } finally {
        if (active) setLoading(false);
      }
    })();
    const listener = (ci: CustomerInfo) => setCustomerInfo(ci);
    Purchases.addCustomerInfoUpdateListener(listener);
    return () => {
      active = false;
      Purchases.removeCustomerInfoUpdateListener(listener);
    };
  }, []);

  const activeEnt = customerInfo?.entitlements.active?.[REVENUECAT_ENTITLEMENT];
  const isSubscribed = !!activeEnt;
  // Readiness uses the ACTIVE app user id (set after logIn), never
  // originalAppUserId — that one permanently holds the first-launch anonymous id.
  const identityReady = !!user?.id && appUserId === user.id;

  // Mirror the active entitlement to the backend so server-enforced summaries unlock.
  useEffect(() => {
    if (!user?.id || !activeEnt) return;
    const expires = activeEnt.expirationDate || "";
    const key = `${activeEnt.productIdentifier}|${expires}`;
    if (key === lastSyncedRef.current) return;
    lastSyncedRef.current = key;
    (async () => {
      try {
        const plan = /annual|year|yr|p1y/i.test(activeEnt.productIdentifier) ? "annual" : "monthly";
        await api("/subscription/apple/activate", {
          method: "POST",
          body: { product_id: activeEnt.productIdentifier, plan, expires_at: expires || undefined, active: true },
        });
        await refresh();
      } catch {
        lastSyncedRef.current = ""; // allow retry on the next customer-info update
      }
    })();
  }, [activeEnt, user?.id, refresh]);

  const purchase = useCallback(
    async (pkg: PurchasesPackage): Promise<boolean> => {
      setError("");
      if (!user?.id) {
        setError("Please sign in to subscribe.");
        return false;
      }
      // Ensure RevenueCat is bound to THIS user right now, so a signed-in buyer
      // is never falsely blocked by async identity timing.
      try {
        let id = await Purchases.getAppUserID();
        if (id !== user.id) {
          await Purchases.logIn(user.id);
          id = await Purchases.getAppUserID();
          identityRef.current = user.id;
          setAppUserId(id);
        }
        if (id !== user.id) {
          setError("Couldn't verify your account. Please try again.");
          return false;
        }
      } catch (e: any) {
        setError(String(e?.message || e) || "Couldn't verify your account.");
        return false;
      }
      setPurchasing(true);
      try {
        analytics.track(Events.SUBSCRIBE_TAPPED, { plan: pkg.packageType, product_id: pkg.product.identifier });
        const { customerInfo: ci } = await Purchases.purchasePackage(pkg);
        setCustomerInfo(ci);
        const ok = !!ci.entitlements.active?.[REVENUECAT_ENTITLEMENT];
        if (ok) analytics.track(Events.PURCHASE_SUCCESS, { product_id: pkg.product.identifier });
        return ok;
      } catch (e: any) {
        if (!e?.userCancelled) setError(e?.message || "Purchase failed.");
        return false;
      } finally {
        setPurchasing(false);
      }
    },
    [user?.id]
  );

  const restore = useCallback(async (): Promise<boolean> => {
    setError("");
    setRestoring(true);
    try {
      const ci = await Purchases.restorePurchases();
      setCustomerInfo(ci);
      return !!ci.entitlements.active?.[REVENUECAT_ENTITLEMENT];
    } catch (e: any) {
      setError(e?.message || "Couldn't restore purchases.");
      return false;
    } finally {
      setRestoring(false);
    }
  }, []);

  return (
    <Context.Provider
      value={{ offering, isSubscribed, identityReady, loading, purchasing, restoring, error, purchase, restore }}
    >
      {children}
    </Context.Provider>
  );
}
