import { useThemeColors } from "@/theme/use-app-theme";
import { Text, View, useWindowDimensions } from "react-native";
import { SERIF_BOLD } from "./open-folio-type";

/** Room for the back button on one side and the menu on the other. */
const HEADER_BUTTONS_WIDTH = 144;

export const OpenFolioHeaderTitle = ({ title }: { title: string }) => {
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const isLong = title.length > 44;
  return (
    <View style={{ maxWidth: width - HEADER_BUTTONS_WIDTH }}>
      <Text
        accessibilityRole="header"
        numberOfLines={2}
        // The bar's height is fixed, so its text cannot grow with the system size.
        allowFontScaling={false}
        style={{
          fontFamily: SERIF_BOLD,
          fontSize: isLong ? 15 : 17,
          lineHeight: isLong ? 19 : 21,
          letterSpacing: -0.3,
          textAlign: "center",
          color: colors.text,
        }}
      >
        {title}
      </Text>
    </View>
  );
};
