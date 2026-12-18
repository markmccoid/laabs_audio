import { useEffect, useState, type ReactNode } from "react";
import { Animated, type StyleProp, type ViewStyle } from "react-native";

const FADE_IN_MS = 250;

// One fade per app launch, shared by every Home variant (books and podcasts). Later mounts
// (library switch, returning to the tab, refresh) render at full opacity right away.
let hasPlayedColdStartFade = false;

type ColdStartFadeInProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/**
 * Fades its children in the first time it mounts in a launch. Purely visual: children mount,
 * lay out and take touches immediately, so nothing about load timing changes.
 */
export function ColdStartFadeIn({ children, style }: ColdStartFadeInProps) {
  const [shouldFade] = useState(() => !hasPlayedColdStartFade);
  const [opacity] = useState(() => new Animated.Value(shouldFade ? 0 : 1));

  useEffect(() => {
    if (!shouldFade) return;
    hasPlayedColdStartFade = true;
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration: FADE_IN_MS,
      useNativeDriver: true,
    });
    animation.start();
    // If this unmounts mid-fade, the next mount still renders at full opacity.
    return () => animation.stop();
  }, [opacity, shouldFade]);

  return (
    <Animated.View style={[{ flex: 1 }, style, { opacity }]}>
      {children}
    </Animated.View>
  );
}
