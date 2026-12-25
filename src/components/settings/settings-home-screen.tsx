import { getSessionDisplayName } from "@/auth/auth-storage";
import { selectAccessMode, useAuthStore } from "@/auth/auth-store";
import { isLocalOnlyAccessMode } from "@/auth/local-only-access-mode";
import { COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER } from "@/theme/text-scaling";
import { useThemeColors } from "@/theme/use-app-theme";
import Constants from "expo-constants";
import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import React, { type ComponentProps } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";

type SettingsRowProps = {
  href:
    | "/login"
    | "/login/add"
    | "/(tabs)/settings/ambient-audio"
    | "/(tabs)/settings/authentication"
    | "/(tabs)/settings/bookshelves"
    | "/(tabs)/settings/companion"
    | "/(tabs)/settings/listening-stats"
    | "/(tabs)/settings/progress-logs"
    | "/(tabs)/settings/siri-shortcuts"
    | "/(tabs)/settings/shadow-sqlite"
    | "/(tabs)/settings/import-spike"
    | "/(tabs)/settings/playback"
    | "/(tabs)/settings/support"
    | "/(tabs)/settings/system"
    | "/(tabs)/settings/testRoute";
  title: string;
  subtitle: string;
  icon: ComponentProps<typeof SymbolView>["name"];
  isLast?: boolean;
};

const SettingsRow = ({ href, title, subtitle, icon, isLast = false }: SettingsRowProps) => {
  const themeColors = useThemeColors();

  return (
    <Link href={href} asChild>
      <Pressable
        style={{
          minHeight: 58,
          paddingHorizontal: 14,
          paddingVertical: 12,
          borderBottomWidth: isLast ? 0 : 1,
          borderBottomColor: themeColors.border,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 30,
            borderCurve: "continuous",
            // borderWidth: 1,
            // backgroundColor: themeColors.bg,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <SymbolView name={icon} tintColor={themeColors.text} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            selectable
            style={{ color: themeColors.text, fontSize: 16, fontWeight: "500" }}
          >
            {title}
          </Text>
          <Text
            maxFontSizeMultiplier={COMPACT_TEXT_MAX_FONT_SIZE_MULTIPLIER}
            selectable
            style={{ color: themeColors.textMuted, fontSize: 13 }}
          >
            {subtitle}
          </Text>
        </View>
        <SymbolView name="chevron.right" tintColor={themeColors.textMuted} />
      </Pressable>
    </Link>
  );
};

const SettingsGroup = ({ title, children }: { title: string; children: React.ReactNode }) => {
  const themeColors = useThemeColors();

  return (
    <View style={{ gap: 8 }}>
      <Text
        selectable
        style={{
          color: themeColors.textMuted,
          fontSize: 12,
          fontWeight: "700",
          letterSpacing: 0.4,
          textTransform: "uppercase",
          paddingHorizontal: 6,
        }}
      >
        {title}
      </Text>
      <View
        style={{
          borderWidth: 1,
          borderColor: themeColors.border,
          borderRadius: 14,
          borderCurve: "continuous",
          overflow: "hidden",
          backgroundColor: themeColors.surface,
        }}
      >
        {children}
      </View>
    </View>
  );
};

export const SettingsHomeScreen = () => {
  const themeColors = useThemeColors();
  const status = useAuthStore((state) => state.status);
  const isAuthenticated = status === "authenticated";
  const isImportedOnly = useAuthStore((state) => selectAccessMode(state) === "importedOnly");
  const isLocalOnly = useAuthStore((state) => isLocalOnlyAccessMode(selectAccessMode(state)));
  const hasRememberedSessions = useAuthStore((state) => state.rememberedSessions.length > 0);
  const activeSession = useAuthStore((state) =>
    state.rememberedSessions.find((session) => session.key === state.activeSessionKey),
  );
  const serverUrl = useAuthStore((state) => state.serverUrl);

  const signInsSubtitle =
    isAuthenticated && activeSession && serverUrl
      ? `${getSessionDisplayName(activeSession)} \n${serverUrl.replace(/^https?:\/\//, "")}`
      : "Add, switch, edit, or remove Audiobookshelf sign-ins";

  return (
    // collapsable={false} keeps the list in UIKit's first-subview chain so the tab bar
    // minimizes on scroll (see src/app/(tabs)/(home)/index.tsx).
    <View collapsable={false} style={{ flex: 1, backgroundColor: themeColors.bg }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 18,
          paddingBottom: 28,
          gap: 20,
        }}
      >
        <Text
          selectable
          style={{ color: themeColors.textMuted, fontSize: 13, paddingHorizontal: 4 }}
        >
          Version {Constants.expoConfig?.version ?? "—"}
        </Text>

        <SettingsGroup title="Account">
          {isImportedOnly ? (
            // Ordinary User Session Entry; Imported Audiobooks are unaffected.
            <SettingsRow
              href={hasRememberedSessions ? "/login" : "/login/add"}
              title="Connect to Audiobookshelf"
              subtitle="Sign in to stream and download from your Audiobookshelf server"
              icon="server.rack"
              isLast
            />
          ) : (
            <SettingsRow
              href="/login"
              title="Sign-Ins"
              subtitle={signInsSubtitle}
              icon="person.crop.circle"
              isLast
            />
          )}
        </SettingsGroup>

        {isAuthenticated || isLocalOnly ? (
          <SettingsGroup title="Library">
            {isAuthenticated || isLocalOnly ? (
              <SettingsRow
                href="/(tabs)/settings/bookshelves"
                title="Bookshelves"
                subtitle="Visibility, order, names, and home item counts"
                icon="books.vertical"
              />
            ) : null}
            <SettingsRow
              href="/(tabs)/settings/listening-stats"
              title="Listening Stats"
              subtitle="Time listened, streaks, books, and habits"
              icon="chart.bar"
            />
            <SettingsRow
              href="/(tabs)/settings/playback"
              title="Playback"
              subtitle="Skip intervals, lock screen controls, and progress display"
              icon="play.circle"
            />
            <SettingsRow
              href="/(tabs)/settings/ambient-audio"
              title="Ambient Audio"
              subtitle="Import and manage looped ambient tracks"
              icon="speaker.wave.2"
            />
            <SettingsRow
              href="/(tabs)/settings/system"
              title="System"
              subtitle="App-level behavior for images and cover handling"
              icon="gearshape.2"
            />
            {isAuthenticated ? (
              <SettingsRow
                href="/(tabs)/settings/companion"
                title="LAABS Companion"
                subtitle="Sync bookmarks and clips to your Audiobookshelf server"
                icon="externaldrive.connected.to.line.below"
              />
            ) : null}
            {Platform.OS === "ios" && isAuthenticated ? (
              <SettingsRow
                href="/(tabs)/settings/siri-shortcuts"
                title="Siri & Shortcuts"
                subtitle="Voice phrases and LAABS Audio actions"
                icon="mic.badge.plus"
              />
            ) : null}
            {__DEV__ ? (
              <SettingsRow
                href="/(tabs)/settings/shadow-sqlite"
                title="Shadow SQLite"
                subtitle="Dev only: library storage status and timing logs"
                icon="cylinder.split.1x2"
              />
            ) : null}
            {__DEV__ ? (
              <SettingsRow
                href="/(tabs)/settings/import-spike"
                title="Import Spike"
                subtitle="Dev only: audio import metadata and backup checks"
                icon="square.and.arrow.down"
              />
            ) : null}
            {/* <SettingsRow
              href="/(tabs)/settings/progress-logs"
              title="Progress Logs"
              subtitle="Inspect restore, queue, and sync diagnostics"
              icon="list.bullet.rectangle.portrait"
            />
            <SettingsRow
              href="/(tabs)/settings/shadow-sqlite"
              title="Shadow SQLite"
              subtitle="Stress test library storage, overlays, and SQL search"
              icon="cylinder.split.1x2"
              isLast
            /> */}
            {/* <SettingsRow
              href="/(tabs)/settings/testRoute"
              title="Testng"
              subtitle="Testomg"
              icon="gearshape.2"
            /> */}
          </SettingsGroup>
        ) : null}

        <SettingsGroup title="Support">
          <SettingsRow
            href="/(tabs)/settings/support"
            title="Support LAABS Audio"
            subtitle="Leave an optional tip to support continued development"
            icon="heart"
            isLast
          />
        </SettingsGroup>
      </ScrollView>
    </View>
  );
};
