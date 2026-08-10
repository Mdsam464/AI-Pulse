// Feed banner ad (native only). Shown to free users; hidden for Premium.
// Renders nothing on web / when the native module is unavailable.
import React from "react";
import { View, Platform, StyleSheet } from "react-native";
import { spacing } from "@/src/theme";

let ads: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ads = require("react-native-google-mobile-ads");
} catch {
  ads = null;
}

const BANNER_ID = process.env.EXPO_PUBLIC_ADMOB_BANNER_ID || "";

export default function AdBanner() {
  if (Platform.OS === "web" || !ads) return null;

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
