import React, { useEffect, useState } from "react";
import { useScreenView } from "@/src/hooks/use-screen-view";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import Button from "@/src/components/Button";
import { useAuth } from "@/src/context/AuthContext";
import { colors, spacing, fontSize, fonts, radius } from "@/src/theme";

const GOOGLE_LOGO =
  "https://images.unsplash.com/photo-1662947190722-5d272f82a526?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NjA2MTJ8MHwxfHNlYXJjaHwxfHxnb29nbGUlMjBsb2dvJTIwdHJhbnNwYXJlbnQlMjBwbmd8ZW58MHx8fHwxNzgyNzkyNDgzfDA&ixlib=rb-4.1.0&q=85";

export default function Auth() {
  useScreenView("Auth");
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { login, register, googleLogin, appleLogin } = useAuth();
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS === "ios") {
      AppleAuthentication.isAvailableAsync()
        .then(setAppleAvailable)
        .catch(() => setAppleAvailable(false));
    }
  }, []);

  const submit = async () => {
    setError("");
    if (!email || !password) {
      setError("Please enter your email and password.");
      return;
    }
    setLoading(true);
    try {
      if (mode === "signup") {
        await register(email.trim(), password, name.trim() || undefined);
      } else {
        await login(email.trim(), password);
      }
      router.replace("/");
    } catch (e: any) {
      setError(e?.detail || e?.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  const onGoogle = async () => {
    setError("");
    setGoogleLoading(true);
    try {
      const ok = await googleLogin();
      if (ok) router.replace("/");
    } catch (e: any) {
      setError(e?.detail || "Google sign-in failed.");
    } finally {
      setGoogleLoading(false);
    }
  };

  const onApple = async () => {
    setError("");
    try {
      const ok = await appleLogin();
      if (ok) router.replace("/");
    } catch (e: any) {
      setError(e?.detail || "Apple sign-in failed.");
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[styles.container, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Pressable testID="auth-back" onPress={() => router.back()} hitSlop={10} style={styles.back}>
          <Feather name="arrow-left" size={24} color={colors.onSurface} />
        </Pressable>

        <Text style={styles.title}>{mode === "signup" ? "Create your\naccount" : "Welcome\nback"}</Text>
        <Text style={styles.subtitle}>{mode === "signup" ? "Start your personalized AI briefing." : "Sign in to continue your briefing."}</Text>

        <View style={styles.form}>
          {mode === "signup" && (
            <View style={styles.field}>
              <Text style={styles.label}>Name</Text>
              <TextInput testID="auth-name-input" value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="words" />
            </View>
          )}
          <View style={styles.field}>
            <Text style={styles.label}>Email</Text>
            <TextInput testID="auth-email-input" value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" keyboardType="email-address" />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <TextInput testID="auth-password-input" value={password} onChangeText={setPassword} placeholder="••••••••" placeholderTextColor={colors.muted} style={styles.input} secureTextEntry />
          </View>

          {error ? <Text testID="auth-error" style={styles.error}>{error}</Text> : null}

          <Button testID="auth-submit" title={mode === "signup" ? "Sign Up" : "Log In"} onPress={submit} loading={loading} style={{ marginTop: spacing.md }} />

          <View style={styles.divider}>
            <View style={styles.line} />
            <Text style={styles.or}>or</Text>
            <View style={styles.line} />
          </View>

          {(Platform.OS !== "ios" || !!process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID) && (
            <Pressable testID="auth-google" onPress={onGoogle} style={({ pressed }) => [styles.social, pressed && { opacity: 0.7 }]}>
              <Image source={{ uri: GOOGLE_LOGO }} style={styles.socialIcon} contentFit="contain" />
              <Text style={styles.socialText}>{googleLoading ? "Connecting…" : "Continue with Google"}</Text>
            </Pressable>
          )}

          {Platform.OS === "ios" && appleAvailable && (
            <AppleAuthentication.AppleAuthenticationButton
              testID="auth-apple"
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={27}
              style={styles.appleButton}
              onPress={onApple}
            />
          )}
        </View>

        <Pressable testID="auth-toggle-mode" onPress={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }} style={styles.toggle}>
          <Text style={styles.toggleText}>
            {mode === "signup" ? "Already have an account? " : "New here? "}
            <Text style={{ color: colors.brand, fontWeight: "700" }}>{mode === "signup" ? "Log in" : "Sign up"}</Text>
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.xl, flexGrow: 1 },
  back: { marginBottom: spacing.lg },
  title: { fontSize: fontSize["3xl"], lineHeight: 38, color: colors.onSurface, fontFamily: fonts.display, fontWeight: "700" },
  subtitle: { fontSize: fontSize.lg, color: colors.onSurfaceSecondary, marginTop: spacing.sm, fontFamily: fonts.text },
  form: { marginTop: spacing.xl },
  field: { marginBottom: spacing.lg },
  label: { fontSize: fontSize.sm, color: colors.onSurfaceSecondary, marginBottom: spacing.xs, fontWeight: "600", fontFamily: fonts.text },
  input: {
    height: 52,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    fontSize: fontSize.lg,
    color: colors.onSurface,
    backgroundColor: colors.surfaceSecondary,
    fontFamily: fonts.text,
  },
  error: { color: colors.error, fontSize: fontSize.base, marginBottom: spacing.sm, fontFamily: fonts.text },
  divider: { flexDirection: "row", alignItems: "center", marginVertical: spacing.lg },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  or: { marginHorizontal: spacing.md, color: colors.muted, fontFamily: fonts.text },
  social: {
    height: 54,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  socialIcon: { width: 20, height: 20, marginRight: spacing.sm },
  socialText: { fontSize: fontSize.lg, fontWeight: "600", color: colors.onSurface, fontFamily: fonts.text },
  appleButton: { height: 54, width: "100%", marginBottom: spacing.md },
  toggle: { marginTop: spacing.lg, alignItems: "center" },
  toggleText: { fontSize: fontSize.base, color: colors.onSurfaceSecondary, fontFamily: fonts.text },
});
