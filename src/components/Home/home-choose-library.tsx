import { useAuthStore } from "@/auth/auth-store";
import { useLibrarySelection } from "@/hooks/use-library-selection";
import { useThemeColors } from "@/theme/use-app-theme";
import { Button, ContentUnavailableView, Host } from "@expo/ui/swift-ui";
import { buttonStyle, tint } from "@expo/ui/swift-ui/modifiers";
import { router } from "expo-router";

/** Home for a sign-in with several Libraries and none picked yet. */
export function HomeChooseLibrary() {
  const themeColors = useThemeColors();
  const activeLibraryId = useAuthStore((state) => state.activeLibraryId);
  const { libraries } = useLibrarySelection();

  // With one Library, or one still loading, it is about to open by itself.
  if (activeLibraryId || libraries.length < 2) return null;

  return (
    <Host style={{ flex: 1 }}>
      <ContentUnavailableView
        title="No Library Selected"
        systemImage="books.vertical"
        description="Choose a library to see its shelves here."
        actions={
          <Button
            label="Choose a Library"
            onPress={() => router.push("/login")}
            modifiers={[buttonStyle("borderedProminent"), tint(themeColors.accent)]}
          />
        }
      />
    </Host>
  );
}
