import { useThemeColors } from "@/theme/use-app-theme";
import { Button, ContentUnavailableView, Host } from "@expo/ui/swift-ui";
import { SignInScreenHeader } from "./sign-in-screen-header";
import { returnToSignIns } from "./use-sign-ins";

export function SignInNotFound() {
  const themeColors = useThemeColors();
  return (
    <>
      <SignInScreenHeader title="Edit Sign-In" onBack={returnToSignIns} />
      <Host style={{ flex: 1, backgroundColor: themeColors.bg }}>
        <ContentUnavailableView
          title="Sign-In Not Found"
          systemImage="person.crop.circle.badge.questionmark"
          description="It may have been deleted."
          actions={<Button label="Show Sign-Ins" onPress={returnToSignIns} />}
        />
      </Host>
    </>
  );
}
