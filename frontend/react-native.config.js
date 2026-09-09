// Exclude Android-only native modules from iOS autolinking so they never enter
// the iOS binary:
//  - AdMob (react-native-google-mobile-ads): ads are Android-only; keeps the
//    IDFA/tracking SDK out of iOS for App Store privacy.
//  - Firebase (@react-native-firebase/*): analytics + crashlytics run on Android
//    only; iOS uses Apple App Store Connect metrics and avoids needing a
//    GoogleService-Info.plist. Android autolinking is unaffected.
module.exports = {
  dependencies: {
    'react-native-google-mobile-ads': {
      platforms: { ios: null },
    },
    '@react-native-firebase/app': {
      platforms: { ios: null },
    },
    '@react-native-firebase/analytics': {
      platforms: { ios: null },
    },
    '@react-native-firebase/crashlytics': {
      platforms: { ios: null },
    },
  },
};
