/**
 * Expo config plugin: harden Google Play Billing's ProxyBillingActivity.
 *
 * The Play Billing Library declares `com.android.billingclient.api.ProxyBillingActivity`.
 * When this transparent proxy activity is launched EXTERNALLY (Play Console
 * pre-launch report robots, automated crawlers, ADB/Tasker) — i.e. not by our
 * own BillingClient — it crashes with a NullPointerException in onCreate
 * (getIntentSender() on a null PendingIntent). This is a well-known Google
 * Billing bug that does not affect real users making valid purchases.
 *
 * Marking the activity `android:exported="false"` blocks those external launches
 * while leaving normal in-app purchase flows fully functional (same-process
 * component launches don't require exported=true). We use the manifest merger
 * `tools:node="merge"` + `tools:replace="android:exported"` so this overrides the
 * value the Billing AAR contributes.
 */
const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

const BILLING_ACTIVITY = "com.android.billingclient.api.ProxyBillingActivity";

function ensureToolsNamespace(manifest) {
  manifest.$ = manifest.$ || {};
  if (!manifest.$["xmlns:tools"]) {
    manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
  }
}

const withBillingActivityHardening = (config) => {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    ensureToolsNamespace(manifest);

    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    application.activity = application.activity || [];

    let activity = application.activity.find(
      (a) => a.$ && a.$["android:name"] === BILLING_ACTIVITY
    );

    if (!activity) {
      activity = { $: { "android:name": BILLING_ACTIVITY } };
      application.activity.push(activity);
    }

    activity.$["android:exported"] = "false";
    activity.$["tools:node"] = "merge";
    activity.$["tools:replace"] = "android:exported";

    return cfg;
  });
};

module.exports = withBillingActivityHardening;
