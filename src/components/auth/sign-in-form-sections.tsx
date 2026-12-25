import type { RememberedSessionRecord } from "@/auth/auth-storage";
import { useDangerColor, useThemeColors } from "@/theme/use-app-theme";
import type { Library } from "@/types/absTypes";
import {
  Button,
  ColorPicker,
  HStack,
  Image,
  LabeledContent,
  ProgressView,
  Section,
  SecureField,
  Spacer,
  Text as SwiftText,
  TextField,
  useNativeState,
  VStack,
  type SecureFieldRef,
  type TextFieldRef,
} from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  autocorrectionDisabled,
  buttonStyle,
  contentShape,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  frame,
  keyboardType,
  listRowBackground,
  multilineTextAlignment,
  onSubmit,
  shapes,
  submitLabel,
  textContentType,
  textInputAutocapitalization,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useEffect, useRef, useState } from "react";
import { getLibraryKind, getLibrarySymbol } from "./sign-in-display";
import type { SignInForm } from "./use-sign-in-form";
import { useSessionLibraries } from "./use-session-libraries";

const HTTPS_COLOR = "#16a34a";
const HTTP_COLOR = "#2563eb";

const TRAILING_FIELD = [
  multilineTextAlignment("trailing"),
  textInputAutocapitalization("never"),
  autocorrectionDisabled(),
];

type AccountSectionProps = {
  form: SignInForm;
  /** Present when editing; its server and username can't change. */
  session?: RememberedSessionRecord;
  title?: string;
  hint?: string;
  /** A full-width button under the fields, for a form without a header button. */
  action?: { label: string; onPress: () => void };
  /** Runs on the password's Go key when there is no `action`, such as with a toolbar button. */
  onGo?: () => void;
};

/**
 * Server, username and password. Errors live in the footer, never as their own Section or row:
 * adding or removing rows while a field is focused makes UICollectionView assert when the
 * keyboard hides (it can't remap the first responder's index path), crashing the app.
 */
export function SignInAccountSection({
  form,
  session,
  title = "Account",
  hint,
  action,
  onGo = action?.onPress,
}: AccountSectionProps) {
  const themeColors = useThemeColors();
  const dangerColor = useDangerColor();
  const hostState = useNativeState(form.host);
  const usernameState = useNativeState(form.username);
  const passwordState = useNativeState(form.password);
  // In state, not refs: modifiers are built during render, where refs can't be used.
  const [usernameField, setUsernameField] = useState<TextFieldRef | null>(null);
  const [passwordField, setPasswordField] = useState<SecureFieldRef | null>(null);
  const valueStyle = foregroundStyle(themeColors.textMuted);

  // The saved password is read after the form appears; show it (hidden) once it arrives.
  const shownPassword = useRef(form.password);
  useEffect(() => {
    if (form.savedPassword === null || shownPassword.current === form.savedPassword) return;
    shownPassword.current = form.savedPassword;
    passwordState.set(form.savedPassword);
    // passwordState is a stable native-state handle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.savedPassword]);

  return (
    <Section
      title={title}
      modifiers={[listRowBackground(themeColors.surface)]}
      footer={
        <VStack spacing={6} alignment="leading">
          {form.error ? (
            <SwiftText modifiers={[foregroundStyle(dangerColor)]}>{form.error}</SwiftText>
          ) : null}
          {hint ? <SwiftText>{hint}</SwiftText> : null}
        </VStack>
      }
    >
      {session ? (
        <LabeledContent label="Server">
          <SwiftText modifiers={[valueStyle]}>{session.serverUrl}</SwiftText>
        </LabeledContent>
      ) : (
        <HStack spacing={10}>
          <Button
            label={form.protocol}
            onPress={form.toggleProtocol}
            modifiers={[
              buttonStyle("bordered"),
              controlSize("small"),
              tint(form.protocol === "https://" ? HTTPS_COLOR : HTTP_COLOR),
              accessibilityLabel(
                form.protocol === "https://"
                  ? "HTTPS, tap to use HTTP"
                  : "HTTP, tap to use HTTPS",
              ),
            ]}
          />
          <TextField
            text={hostState}
            onTextChange={(text) => {
              const host = form.setHost(text);
              if (host !== text.trim()) hostState.set(host);
            }}
            placeholder="abs.example.com"
            modifiers={[
              textInputAutocapitalization("never"),
              autocorrectionDisabled(),
              keyboardType("url"),
              textContentType("URL"),
              submitLabel("next"),
              onSubmit(() => void usernameField?.focus()),
            ]}
          />
        </HStack>
      )}
      <LabeledContent label="Username">
        {session ? (
          <SwiftText modifiers={[valueStyle]}>{session.username}</SwiftText>
        ) : (
          <TextField
            ref={setUsernameField}
            text={usernameState}
            onTextChange={form.setUsername}
            placeholder="username"
            modifiers={[
              ...TRAILING_FIELD,
              textContentType("username"),
              submitLabel("next"),
              onSubmit(() => void passwordField?.focus()),
            ]}
          />
        )}
      </LabeledContent>
      <LabeledContent label="Password">
        <SecureField
          ref={setPasswordField}
          text={passwordState}
          onTextChange={form.setPassword}
          placeholder="Required"
          modifiers={[
            multilineTextAlignment("trailing"),
            textContentType("password"),
            submitLabel(onGo ? "go" : "done"),
            onSubmit(() => {
              if (onGo && form.canSignIn && !form.isBusy) onGo();
            }),
          ]}
        />
      </LabeledContent>
      {action ? (
        <Button
          label={form.isBusy ? "Signing In…" : action.label}
          onPress={action.onPress}
          modifiers={[
            font({ textStyle: "headline" }),
            disabled(form.isBusy || !form.canSignIn),
          ]}
        />
      ) : null}
    </Section>
  );
}

// Row buttons keep the default style: "borderless" makes only the label tappable, not the row.

/** Name and color, which only change how the sign-in looks in this app. */
export function SignInDisplaySection({ form }: { form: SignInForm }) {
  const themeColors = useThemeColors();
  const labelState = useNativeState(form.label);

  return (
    <Section
      title="Appearance"
      modifiers={[listRowBackground(themeColors.surface)]}
      footer={<SwiftText>The color marks this sign-in here and on the Home screen.</SwiftText>}
    >
      {/* An HStack keeps the field on the label's line; LabeledContent wraps it below. */}
      <HStack spacing={12}>
        <SwiftText>Name</SwiftText>
        <TextField
          text={labelState}
          onTextChange={form.setLabel}
          placeholder={form.trimmedUsername || "Username"}
          modifiers={[...TRAILING_FIELD, submitLabel("done")]}
        />
      </HStack>
      <ColorPicker
        label="Color"
        supportsOpacity={false}
        selection={form.displayColor}
        onSelectionChange={form.setColor}
      />
      {form.color ? (
        <Button
          label="Use Automatic Color"
          onPress={() => form.setColor(null)}
        />
      ) : null}
    </Section>
  );
}

type LibraryRowsProps = {
  session: RememberedSessionRecord;
  isActive: boolean;
  signInNeeded?: boolean;
  /** Library being opened, or null. */
  pendingLibraryId: string | null;
  isSwitching: boolean;
  onSelect: (library: Library) => void;
  onSignIn?: () => void;
};

/** One row per Library of a sign-in. Goes inside a SwiftUI Section. */
export function SessionLibraryRows({
  session,
  isActive,
  signInNeeded,
  pendingLibraryId,
  isSwitching,
  onSelect,
  onSignIn,
}: LibraryRowsProps) {
  const themeColors = useThemeColors();
  const { libraries, status, currentLibraryId, refetch } = useSessionLibraries(session, {
    signInNeeded,
  });
  const muted = foregroundStyle(themeColors.textMuted);

  if (status === "signInNeeded") {
    return (
      <Button
        label="Sign In to See Libraries"
        systemImage="key.fill"
        onPress={onSignIn}
        modifiers={[disabled(!onSignIn)]}
      />
    );
  }

  if (status === "loading") {
    return (
      <HStack spacing={12}>
        <ProgressView />
        <SwiftText modifiers={[muted]}>
          {session.activeLibraryName
            ? `Loading libraries. Last used: ${session.activeLibraryName}`
            : "Loading libraries…"}
        </SwiftText>
      </HStack>
    );
  }

  if (status === "offline" || status === "unreachable") {
    return (
      <HStack spacing={12}>
        <Image systemName="wifi.slash" color={themeColors.textMuted} size={17} />
        <SwiftText modifiers={[muted]}>
          {status === "offline" ? "You're offline" : "Can't reach this server"}
        </SwiftText>
        <Spacer />
        {status === "unreachable" ? (
          <Button label="Retry" onPress={refetch} modifiers={[buttonStyle("borderless")]} />
        ) : null}
      </HStack>
    );
  }

  if (libraries.length === 0) {
    return <SwiftText modifiers={[muted]}>This user has no libraries.</SwiftText>;
  }

  return (
    <>
      {libraries.map((library) => {
        const isCurrent = library.id === currentLibraryId;
        const isPending = library.id === pendingLibraryId;
        return (
          <Button
            key={library.id}
            onPress={() => onSelect(library)}
            modifiers={[
              buttonStyle("plain"),
              disabled(isSwitching),
              accessibilityLabel(
                `${library.name}, ${getLibraryKind(library.mediaType)}${
                  isCurrent ? (isActive ? ", open now" : ", last used") : ""
                }`,
              ),
            ]}
          >
            <HStack spacing={12} modifiers={[contentShape(shapes.rectangle())]}>
              <Image
                systemName={getLibrarySymbol(library.mediaType)}
                color={isActive && isCurrent ? themeColors.accent : themeColors.textMuted}
                size={17}
                // The symbols differ in width; keep the names in line.
                modifiers={[frame({ width: 26 })]}
              />
              <SwiftText
                modifiers={[
                  font({ textStyle: "body", weight: isActive && isCurrent ? "semibold" : "regular" }),
                  foregroundStyle(themeColors.text),
                ]}
              >
                {library.name}
              </SwiftText>
              <Spacer />
              {isPending ? (
                <ProgressView />
              ) : isCurrent && isActive ? (
                <Image systemName="checkmark" color={themeColors.accent} size={17} />
              ) : isCurrent ? (
                <SwiftText modifiers={[font({ textStyle: "subheadline" }), muted]}>
                  Last used
                </SwiftText>
              ) : null}
            </HStack>
          </Button>
        );
      })}
    </>
  );
}

