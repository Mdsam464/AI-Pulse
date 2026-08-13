import React from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";
import { crash } from "@/src/utils/crash";

type Props = { children: React.ReactNode };
type State = { hasError: boolean; message: string };

// App-wide safety net. Catches uncaught render errors from any screen so a
// single failure shows a recovery screen instead of crashing the whole app
// (which on Android surfaces as a fatal JavascriptException).
export default class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: any): State {
    return { hasError: true, message: error?.message ? String(error.message) : "Unexpected error" };
  }

  componentDidCatch(error: any, info: any) {
    // Report to Crashlytics + keep a breadcrumb in logs for debugging.
    crash.recordError(error, info?.componentStack ? `componentStack: ${info.componentStack}` : undefined);
    // eslint-disable-next-line no-console
    console.log("AppErrorBoundary caught:", error?.message, info?.componentStack);
  }

  reset = () => this.setState({ hasError: false, message: "" });

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.container} testID="app-error-boundary">
        <Feather name="alert-triangle" size={44} color={colors.brand} />
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.sub}>The screen ran into a problem. Please try again.</Text>
        <Pressable testID="error-retry" onPress={this.reset} style={styles.btn}>
          <Text style={styles.btnText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.md, backgroundColor: colors.surface },
  title: { fontSize: fontSize["2xl"], fontFamily: fonts.display, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  sub: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, textAlign: "center", fontFamily: fonts.text },
  btn: { marginTop: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.pill, backgroundColor: colors.brand },
  btnText: { color: colors.onBrandPrimary, fontSize: fontSize.base, fontWeight: "700", fontFamily: fonts.text },
});
