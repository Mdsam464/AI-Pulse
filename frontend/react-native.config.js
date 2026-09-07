// Exclude the Google Mobile Ads (AdMob) native module from iOS autolinking.
// AdMob is used on Android only; this keeps the AdMob SDK (and its IDFA /
// tracking footprint) entirely out of the iOS binary so it can't conflict with
// the App Store privacy declarations. Android autolinking is unaffected.
module.exports = {
  dependencies: {
    'react-native-google-mobile-ads': {
      platforms: {
        ios: null,
      },
    },
  },
};
