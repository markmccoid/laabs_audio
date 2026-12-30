import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, Text, View, type PressableProps, type TextProps } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type WithTimingConfig,
} from "react-native-reanimated";
import HtmlToMarkdown from "./HtmlToMarkdown";
import { resolveWholeLinesHeight } from "./whole-lines-height";

/** Shared by the description's height and the page scroll, so closing reads as one movement. */
export const DESCRIPTION_TIMING: WithTimingConfig = {
  duration: 380,
  easing: Easing.inOut(Easing.cubic),
};

type HostView = ComponentRef<typeof View>;

/** A block of text that reports where each of its lines ends, from its own top. */
const MeasuredText = ({
  children,
  style,
  onLines,
}: {
  children: ReactNode;
  style: TextProps["style"];
  onLines: (text: HostView, bottoms: number[]) => void;
}) => {
  const ref = useRef<ComponentRef<typeof Text>>(null);
  return (
    <Text
      ref={ref}
      style={style}
      onTextLayout={({ nativeEvent: { lines } }) => {
        if (ref.current) {
          onLines(
            ref.current,
            lines.map((line) => line.y + line.height),
          );
        }
      }}
    >
      {children}
    </Text>
  );
};

type Props = {
  html: string;
  textColor: string;
  collapsedHeight: number;
  /** Called with this view's top edge on screen, just before it starts to shrink. */
  onCollapse: (pageY: number) => void;
  /** The "show more" line under the text. */
  renderLabel: (state: { isExpanded: boolean; canExpand: boolean }) => ReactNode;
  style?: PressableProps["style"];
};

/**
 * A book description that animates open and closed when tapped, in every book details layout.
 * Closed, it ends on a whole line and leaves the rest of `collapsedHeight` blank.
 * Key it by its text, so a new text starts closed and is measured afresh.
 */
export const ExpandableDescription = ({
  html,
  textColor,
  collapsedHeight,
  onCollapse,
  renderLabel,
  style,
}: Props) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [wholeLinesHeight, setWholeLinesHeight] = useState(collapsedHeight);
  const lineBottoms = useRef(new Map<string, number[]>());
  const contentRef = useRef<HostView>(null);
  const expansion = useSharedValue(0);
  const ref = useRef<HostView>(null);
  const toggle = () => {
    if (isExpanded) ref.current?.measureInWindow((_x, pageY) => onCollapse(pageY));
    expansion.set(withTiming(isExpanded ? 0 : 1, DESCRIPTION_TIMING));
    setIsExpanded(!isExpanded);
  };
  const handleTextLines = (key: string, text: HostView, bottoms: number[]) => {
    if (!contentRef.current) return;
    text.measureLayout(contentRef.current, (_x, top) => {
      lineBottoms.current.set(
        key,
        bottoms.map((bottom) => top + bottom),
      );
      setWholeLinesHeight(
        resolveWholeLinesHeight([...lineBottoms.current.values()].flat(), collapsedHeight),
      );
    });
  };
  const canExpand = contentHeight > collapsedHeight;
  const closedHeight = canExpand ? wholeLinesHeight : collapsedHeight;
  const hiddenHeight = Math.max(0, contentHeight - closedHeight);
  const blankHeight = collapsedHeight - closedHeight;
  const clipStyle = useAnimatedStyle(() => ({
    maxHeight: closedHeight + hiddenHeight * expansion.value,
    marginBottom: blankHeight * (1 - expansion.value),
  }));

  return (
    <Pressable
      ref={ref}
      disabled={!canExpand}
      onPress={toggle}
      accessibilityRole={canExpand ? "button" : undefined}
      accessibilityState={canExpand ? { expanded: isExpanded } : undefined}
      style={style}
    >
      {/* Clips without scrolling. A plain View would squeeze the text to maxHeight, so its full
          height could not be measured. */}
      <Animated.ScrollView
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        onContentSizeChange={(_width, height) => setContentHeight(height)}
        style={[{ flexGrow: 0 }, clipStyle]}
      >
        <View ref={contentRef} collapsable={false}>
          <HtmlToMarkdown
            html={html}
            textColor={textColor}
            rules={{
              textgroup: (node, children, _parents, styles) => (
                <MeasuredText
                  key={node.key}
                  style={styles.textgroup}
                  onLines={(text, bottoms) => handleTextLines(node.key, text, bottoms)}
                >
                  {children}
                </MeasuredText>
              ),
            }}
          />
        </View>
      </Animated.ScrollView>
      {renderLabel({ isExpanded, canExpand })}
    </Pressable>
  );
};
