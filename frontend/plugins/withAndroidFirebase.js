// Android-only Firebase setup. We deliberately DO NOT use the official
// @react-native-firebase/* config plugins because their iOS mod hard-requires a
// GoogleService-Info.plist and would break the iOS prebuild. Instead this plugin
// applies the Google Services + Crashlytics Gradle plugins on Android only.
// Firebase native modules are excluded from iOS autolinking in react-native.config.js,
// so Firebase ships on Android and is completely absent from the iOS build.
const { withProjectBuildGradle, withAppBuildGradle } = require("@expo/config-plugins");

const CLASSPATHS = [
  "classpath('com.google.gms:google-services:4.4.2')",
  "classpath('com.google.firebase:firebase-crashlytics-gradle:3.0.2')",
];

const APPLY_PLUGINS = [
  "com.google.gms.google-services",
  "com.google.firebase.crashlytics",
];

function addClasspaths(contents) {
  let out = contents;
  for (const cp of CLASSPATHS) {
    if (out.includes(cp)) continue;
    // Inject into the first `dependencies {` block, which is the buildscript one.
    out = out.replace(/dependencies\s*\{/, (m) => `${m}\n        ${cp}`);
  }
  return out;
}

function addApplyPlugins(contents) {
  let out = contents;
  for (const p of APPLY_PLUGINS) {
    if (out.includes(`apply plugin: "${p}"`) || out.includes(`apply plugin: '${p}'`)) continue;
    out += `\napply plugin: "${p}"\n`;
  }
  return out;
}

module.exports = function withAndroidFirebase(config) {
  config = withProjectBuildGradle(config, (c) => {
    if (c.modResults.language === "groovy") {
      c.modResults.contents = addClasspaths(c.modResults.contents);
    }
    return c;
  });
  config = withAppBuildGradle(config, (c) => {
    if (c.modResults.language === "groovy") {
      c.modResults.contents = addApplyPlugins(c.modResults.contents);
    }
    return c;
  });
  return config;
};
