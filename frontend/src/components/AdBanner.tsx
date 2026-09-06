// Feed banner ad (native only). Shown to free users; hidden for Premium.
// Waits for consent + SDK init before rendering. Nothing on web / no module.
import React, { useEffect, useState } from "react";
import { View, Platform, StyleSheet } from "react-native";
import { spacing } from "@/src/theme";
import { initAds, getAdsModule } from "@/src/utils/ads";

const BANNER_ID = process.env.EXPO_PUBLIC_ADMOB_BANNER_ID || "";

export default function AdBanner() {
  const ads = getAdsModule();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    // Gather EU/UMP consent + init before requesting the banner.
    initAds().then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (Platform.OS !== "android" || !ads || !ready) return null;

  const { BannerAd, BannerAdSize, TestIds } = ads;
  const unitId = __DEV__ || !BANNER_ID ? TestIds.BANNER : BANNER_ID;

  return (
    <View style={styles.wrap} testID="feed-ad-banner">
      <BannerAd
        unitId={unitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: false }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", justifyContent: "center", paddingVertical: spacing.sm },
});
