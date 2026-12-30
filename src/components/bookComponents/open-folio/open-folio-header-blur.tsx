import { useIsDarkTheme } from "@/theme/use-app-theme";
import { BlurView } from "expo-blur";
import { StyleSheet, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  type SharedValue,
} from "react-native-reanimated";
import { Rule } from "./open-folio-section";

const AnimatedBlurView = Animated.createAnimatedComponent(BlurView);

/** How far the page scrolls before the blur is at full strength. */
const FADE_IN_DISTANCE = 40;
const BLUR_INTENSITY = 55;
/** A wash of the color at the top of the page, so the title reads over a busy cover. */
const TINT_OPACITY = 0.7;

type Props = {
  scrollOffsetY: SharedValue<number>;
  headerHeight: number;
  tintColor: string;
};

/**
 * Blurs the page as it slides under the transparent header. Goes after the ScrollView, never
 * before it: the tab bar only minimizes while the ScrollView is the screen's first subview. Kept
 * out of the scrolled content because a view pinned by scroll offset lags when code scrolls.
 */
export const OpenFolioHeaderBlur = ({ scrollOffsetY, headerHeight, tintColor }: Props) => {
  const isDark = useIsDarkTheme();
  // A derived value, not a helper function: Reanimated only re-runs a worklet for the shared
  // values it reads directly.
  const progress = useDerivedValue(() =>
    interpolate(scrollOffsetY.value + headerHeight, [0, FADE_IN_DISTANCE], [0, 1], "clamp"),
  );

  // Fades by intensity: iOS does not draw a blur inside a view that is partly transparent.
  const blurProps = useAnimatedProps(() => ({ intensity: progress.value * BLUR_INTENSITY }));
  const tintStyle = useAnimatedStyle(() => ({ opacity: progress.value * TINT_OPACITY }));
  const ruleStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, left: 0, right: 0, height: headerHeight }}
    >
      <AnimatedBlurView
        tint={isDark ? "systemUltraThinMaterialDark" : "systemUltraThinMaterialLight"}
        animatedProps={blurProps}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: tintColor }, tintStyle]} />
      <Animated.View style={[{ position: "absolute", left: 0, right: 0, bottom: 0 }, ruleStyle]}>
        <Rule />
      </Animated.View>
    </View>
  );
};
