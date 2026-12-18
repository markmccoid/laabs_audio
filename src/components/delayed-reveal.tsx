import { useEffect, useState, type ReactNode } from "react";
import { Animated, type StyleProp, type ViewStyle } from "react-native";

// Loads that finish quickly (most cold starts in Release) should never flash a spinner.
export const LOADING_INDICATOR_DELAY_MS = 500;
const FADE_IN_MS = 200;

type DelayedRevealProps = {
  children: ReactNode;
  delayMs?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Keeps its children invisible for `delayMs`, then fades them in. The children still mount
 * and lay out immediately, so the space they take does not jump when they appear.
 */
export function DelayedReveal({
  children,
  delayMs = LOADING_INDICATOR_DELAY_MS,
  style,
}: DelayedRevealProps) {
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: 1,
      delay: delayMs,
      duration: FADE_IN_MS,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [delayMs, opacity]);

  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}
