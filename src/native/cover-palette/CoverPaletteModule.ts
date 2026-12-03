import { NativeModule, requireNativeView, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";
import { Platform, type ViewProps } from "react-native";

declare class CoverPaletteNativeModule extends NativeModule {
  /**
   * Decodes a cover (file://, absolute path, data: or http(s) URL), shrinks it to
   * `size` x `size`, and returns its opaque pixels flattened as [r, g, b, ...].
   */
  samplePixels(uri: string, size: number): Promise<number[]>;
}

export type CoverMeshGradientNativeProps = ViewProps & {
  /** Background colors, most prominent first (hex). */
  colors: string[];
  /** Drift the mesh points (iOS 18+); ignored under Reduce Motion. */
  animated: boolean;
};

// Optional so a dev build made before this module existed keeps running (the
// callers fall back to their previous backgrounds instead of crashing).
export const CoverPaletteModule =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<CoverPaletteNativeModule>("CoverPalette")
    : null;

export const CoverMeshGradientNativeView: ComponentType<CoverMeshGradientNativeProps> | null =
  CoverPaletteModule ? requireNativeView<CoverMeshGradientNativeProps>("CoverPalette") : null;
