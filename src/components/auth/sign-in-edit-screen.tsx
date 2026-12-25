import type { RememberedSessionRecord } from "@/auth/auth-storage";
import { useAuthActions } from "@/auth/auth-store";
import { getSessionBaseColor } from "@/auth/session-color";
import { useDangerColor, useThemeColors } from "@/theme/use-app-theme";
import { Button, Host, List, Section } from "@expo/ui/swift-ui";
import {
  background,
  listRowBackground,
  scrollContentBackground,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { router, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Keyboard, ScrollView, Text, View } from "react-native";
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { CARD_HEIGHT, CARD_STRIP_HEIGHT, getCardProps, SignInCard } from "./sign-in-card";
import { getServerHost } from "./sign-in-display";
import { SignInAccountSection, SignInDisplaySection } from "./sign-in-form-sections";
import { SignInLibraryPanel } from "./sign-in-library-panel";
import { SignInNotFound } from "./sign-in-not-found";
import { SignInScreenHeader } from "./sign-in-screen-header";
import { useSignInForm, type SignInForm } from "./use-sign-in-form";
import { returnToSignIns, useSignIns, type SignIns } from "./use-sign-ins";

/** The card being filled in. It tucks up to its name while the keyboard needs the room. */
function LiveCard({ form, status }: { form: SignInForm; status?: "active" | "signInNeeded" }) {
  const height = useSharedValue(CARD_HEIGHT);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardWillShow", () => {
      height.value = withTiming(CARD_STRIP_HEIGHT, { duration: 240 });
    });
    const hide = Keyboard.addListener("keyboardWillHide", () => {
      height.value = withTiming(CARD_HEIGHT, { duration: 240 });
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [height]);
  const style = useAnimatedStyle(() => ({ height: height.value }));

  return (
    <Animated.View
      style={[
        {
          marginHorizontal: 20,
          marginTop: 12,
          borderRadius: 22,
          borderCurve: "continuous",
          overflow: "hidden",
        },
        style,
      ]}
    >
      <SignInCard
        name={form.displayName || "New Sign-In"}
        username={form.trimmedUsername || "username"}
        host={form.serverUrl ? getServerHost(form.serverUrl) : "abs.example.com"}
        color={form.displayColor}
        status={status}
      />
    </Animated.View>
  );
}

function CardFormScreen({
  card,
  children,
}: {
  card: ReactNode;
  children: ReactNode;
}) {
  const themeColors = useThemeColors();
  // The card is above the List, not in it, so nothing insets it under the see-through header.
  const headerHeight = useHeaderHeight();
  return (
    <View style={{ flex: 1, paddingTop: headerHeight, backgroundColor: themeColors.bg }}>
      {card}
      <Host style={{ flex: 1 }}>
        <List
          modifiers={[
            scrollContentBackground("hidden"),
            background(themeColors.bg),
            tint(themeColors.accent),
            scrollDismissesKeyboard("interactively"),
          ]}
        >
          {children}
        </List>
      </Host>
    </View>
  );
}

/** The new card is signed in and has several Libraries: pick one to finish. */
function ChooseLibraryStep({
  session,
  signIns,
}: {
  session: RememberedSessionRecord;
  signIns: SignIns;
}) {
  const themeColors = useThemeColors();
  const dangerColor = useDangerColor();
  return (
    <>
      <SignInScreenHeader title="Choose a Library" onBack={returnToSignIns} />
      <ScrollView
        style={{ flex: 1, backgroundColor: themeColors.bg }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, gap: 24 }}
      >
        <SignInCard
          {...getCardProps(session, signIns.getStatus(session), getSessionBaseColor(session))}
        />
        <Animated.View entering={FadeInDown.duration(320)}>
          <SignInLibraryPanel session={session} signIns={signIns} />
        </Animated.View>
        {signIns.error ? (
          <Text style={{ color: dangerColor, fontSize: 15 }}>{signIns.error.message}</Text>
        ) : null}
      </ScrollView>
    </>
  );
}

export function SignInAddScreen() {
  const form = useSignInForm();
  const signIns = useSignIns();
  const { setLoginRequired } = useAuthActions();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [isChoosingLibrary, setIsChoosingLibrary] = useState(false);

  if (isChoosingLibrary && signIns.activeSession) {
    return <ChooseLibraryStep session={signIns.activeSession} signIns={signIns} />;
  }

  const signIn = async () => {
    if ((await form.signIn()) === "needsLibrary") setIsChoosingLibrary(true);
  };

  return (
    <>
      <SignInScreenHeader
        title="Add Sign-In"
        canLeave={signIns.canLeave}
        onBack={() => {
          setLoginRequired(false);
          router.back();
        }}
      />
      <CardFormScreen card={<LiveCard form={form} />}>
        <SignInAccountSection
          form={form}
          title="Audiobookshelf Server"
          hint={`${
            mode === "sheet" ? "Sign in to stream. Downloads stay available offline. " : ""
          }Tap https:// to use http:// for a server without HTTPS.`}
          action={{ label: "Sign In", onPress: () => void signIn() }}
        />
        <SignInDisplaySection form={form} />
      </CardFormScreen>
    </>
  );
}

function EditSignIn({
  session,
  signIns,
}: {
  session: RememberedSessionRecord;
  signIns: SignIns;
}) {
  const themeColors = useThemeColors();
  const form = useSignInForm(session);
  const [isChoosingLibrary, setIsChoosingLibrary] = useState(false);
  const status = signIns.getStatus(session);
  const needsSignIn = status === "signInNeeded";

  if (isChoosingLibrary) return <ChooseLibraryStep session={session} signIns={signIns} />;

  const signIn = async () => {
    if ((await form.signIn()) === "needsLibrary") setIsChoosingLibrary(true);
  };
  const save = async () => {
    if (await form.save()) returnToSignIns();
  };

  return (
    <>
      <SignInScreenHeader
        title={needsSignIn ? "Sign In" : "Edit Sign-In"}
        onBack={returnToSignIns}
        action={
          needsSignIn
            ? undefined
            : {
                label: "Save",
                onPress: () => void save(),
                isBusy: form.isBusy,
                isDisabled: !form.hasChanges,
              }
        }
      />
      <CardFormScreen
        card={<LiveCard form={form} status={status === "ready" ? undefined : status} />}
      >
        <SignInAccountSection
          form={form}
          session={session}
          hint={
            needsSignIn
              ? "Enter the password to use this sign-in again."
              : "The server and username can't be changed."
          }
          action={needsSignIn ? { label: "Sign In", onPress: () => void signIn() } : undefined}
        />
        <SignInDisplaySection form={form} />
        <Section modifiers={[listRowBackground(themeColors.surface)]}>
          {status === "active" ? (
            <Button
              label="Sign Out"
              onPress={() => signIns.signOut(session, returnToSignIns)}
            />
          ) : null}
          <Button
            label="Delete Sign-In"
            role="destructive"
            onPress={() => signIns.remove(session, { onRemoved: returnToSignIns })}
          />
        </Section>
      </CardFormScreen>
    </>
  );
}

export function SignInEditScreen() {
  const signIns = useSignIns();
  const params = useLocalSearchParams<{ sessionKey?: string | string[] }>();
  const sessionKey = Array.isArray(params.sessionKey) ? params.sessionKey[0] : params.sessionKey;
  const session = signIns.sessions.find((item) => item.key === sessionKey);

  // Keyed so the form's field state starts fresh for each sign-in.
  return session ? (
    <EditSignIn key={session.key} session={session} signIns={signIns} />
  ) : (
    <SignInNotFound />
  );
}
