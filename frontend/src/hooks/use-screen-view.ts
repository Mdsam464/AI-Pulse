import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { analytics } from "@/src/utils/analytics";

/**
 * Fires a screen-view to analytics whenever the screen gains focus.
 * - Native (Android): Firebase Analytics `screen_view` (GA4).
 * - Web: Mixpanel "Screen Viewed" event.
 * Using focus (not mount) so tab switches re-report correctly.
 */
export function useScreenView(name: string) {
  useFocusEffect(
    useCallback(() => {
      analytics.screen(name);
    }, [name])
  );
}
