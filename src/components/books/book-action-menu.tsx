import type { BookMenuItem } from "@/components/books/book-menu-items";
import {
  Button,
  ContextMenu,
  ControlGroup,
  Host,
  Menu,
  RNHostView,
  Text,
} from "@expo/ui/swift-ui";
import { disabled } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { useCallback, useState } from "react";
import {
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type BookActionMenuProps = {
  title: string;
  items: readonly BookMenuItem[];
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const renderMenuItem = (item: BookMenuItem): ReactNode => {
  if (item.submenu) {
    const children = item.submenu.map(renderMenuItem);
    // Inside a menu, SwiftUI draws a ControlGroup as a row of icons above their labels.
    return item.layout === "row" ? (
      <ControlGroup key={item.key}>{children}</ControlGroup>
    ) : (
      <Menu key={item.key} label={item.label} systemImage={item.icon}>
        {children}
      </Menu>
    );
  }

  return (
    <Button
      key={item.key}
      label={item.label}
      systemImage={item.icon}
      role={item.destructive ? "destructive" : undefined}
      modifiers={item.disabled ? [disabled(true)] : undefined}
      onPress={item.onPress}
    />
  );
};

/**
 * Long-press menu for a book row. Built from the SwiftUI views directly because Expo UI's
 * `MenuView` can't lay items out in a row.
 */
export const BookActionMenu = ({ title, items, children, style }: BookActionMenuProps) => {
  // The SwiftUI host measures itself from the trigger's intrinsic content width. Give the
  // trigger the width resolved by its React Native parent so list rows do not shrink-wrap
  // around their text.
  const [triggerWidth, setTriggerWidth] = useState<number>();

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    setTriggerWidth((currentWidth) =>
      currentWidth === nextWidth ? currentWidth : nextWidth,
    );
  }, []);

  return (
    <View style={style} onLayout={handleLayout}>
      <Host ignoreSafeArea="all">
        <ContextMenu>
          <ContextMenu.Trigger>
            <RNHostView matchContents boundedByHost>
              <View style={triggerWidth ? { width: triggerWidth } : undefined}>
                {children}
              </View>
            </RNHostView>
          </ContextMenu.Trigger>
          <ContextMenu.Items>
            {/* Not a Section title: iOS drops that header when the section starts with a
                ControlGroup row. A bare Text shows as a greyed, untappable title instead. */}
            <Text>{title}</Text>
            {items.map(renderMenuItem)}
          </ContextMenu.Items>
        </ContextMenu>
      </Host>
    </View>
  );
};
