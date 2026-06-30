import { Platform } from "react-native";

export const colors = {
  surface: "#FDFDFB",
  onSurface: "#1C1917",
  surfaceSecondary: "#F4F4F0",
  onSurfaceSecondary: "#44403C",
  surfaceTertiary: "#EAEAE5",
  onSurfaceTertiary: "#57534E",
  surfaceInverse: "#1C1917",
  onSurfaceInverse: "#FDFDFB",
  brand: "#A3432A",
  brandPrimary: "#A3432A",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#C1634B",
  brandTertiary: "#EAD1CB",
  onBrandTertiary: "#872B13",
  success: "#2E5A44",
  warning: "#A37B30",
  error: "#8A2E2E",
  border: "#E7E5DF",
  borderStrong: "#D6D3CB",
  divider: "#EAEAE5",
  muted: "#8A857E",
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  "2xl": 32,
  "3xl": 48,
};

export const radius = {
  sm: 6,
  md: 12,
  lg: 20,
  pill: 999,
};

export const fontSize = {
  sm: 12,
  base: 14,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 38,
};

// Editorial serif for headlines, system sans for body.
export const fonts = {
  display: Platform.select({ ios: "Georgia", android: "serif", default: "Georgia, serif" }) as string,
  text: Platform.select({ ios: "System", android: "sans-serif", default: "System" }) as string,
};

export const CATEGORIES = [
  { slug: "all", name: "For You" },
  { slug: "models", name: "Models" },
  { slug: "tools", name: "Tools" },
  { slug: "research", name: "Research" },
  { slug: "startups", name: "Startups" },
];
