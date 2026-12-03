import { CoverMeshGradientNativeView } from "@/native/cover-palette/CoverPaletteModule";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import type { CoverBackgroundPalette } from "./palette";

type Props = {
  palette: CoverBackgroundPalette | null;
  /** The screen's base color; the linear variant fades into it so content stays legible. */
  baseColor: string;
  /** "mesh" uses the native MeshGradient (falls back to linear without the native view). */
  variant: "linear" | "mesh";
  /** Mesh only: let the gradient drift (e.g. while audio is playing). */
  animated?: boolean;
};

const withAlpha = (hex: string, alpha: number) =>
  `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;

/**
 * Full-bleed cover-colored background. Renders nothing until the palette is known.
 * When the palette was already cached at mount it appears immediately (no fade
 * during the zoom transition); a palette that arrives later fades in.
 */
export const CoverPaletteBackground = ({
  palette,
  baseColor,
  variant,
  animated = false,
}: Props) => {
  const [readyOnMount] = useState(() => palette != null);
  const reduceMotion = useReducedMotion();
  if (!palette) return null;

  const entering = readyOnMount || reduceMotion ? undefined : FadeIn.duration(450);
  const [primary, secondary, accent] = palette.colors;

  if (variant === "mesh" && CoverMeshGradientNativeView) {
    return (
      <Animated.View entering={entering} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <CoverMeshGradientNativeView
          colors={palette.colors}
          animated={animated}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={entering} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[primary, secondary, baseColor]}
        locations={[0, 0.38, 0.8]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* A soft accent glow from the top-right corner keeps it from reading as a flat band. */}
      <LinearGradient
        colors={[withAlpha(accent, 0.4), withAlpha(accent, 0)]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0.35, y: 0.45 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
};
