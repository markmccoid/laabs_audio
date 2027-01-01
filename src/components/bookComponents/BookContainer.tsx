import { AbsApiError } from "@/api/abs-client";
import { favoritesApi } from "@/api/favorites-api";
import type { LibraryItemSummary } from "@/api/library-items-api";
import { normalizeUserProgressByLibraryItemId, type UserBookProgress } from "@/api/me-api";
import { selectAccessMode, useAuthStore } from "@/auth/auth-store";
import { isLocalOnlyAccessMode } from "@/auth/local-only-access-mode";
import { useCoverImageSource } from "@/components/images/cover-image";
import { BookListeningCard } from "@/components/listening-stats/book-listening-card";
import { DEFAULT_BOOK_COVER } from "@/constants/default-book-cover";
import { CoverPaletteBackground } from "@/cover-palette/cover-palette-background";
import { getCoverPaletteKey } from "@/cover-palette/cover-palette-store";
import { useCoverPalette } from "@/cover-palette/use-cover-palette";
import {
  useGetItemDetails,
  useGetUserServerState,
  useReconcileBookProgress,
} from "@/hooks/abs-data-hooks";
import { useLocalDownloadProgress } from "@/hooks/use-local-download-progress";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { usePlaybackStore } from "@/player";
import { shareBook } from "@/sharing/book-share";
import {
  resolveStoredDownloadCoverUri,
  selectHasPlayableBookDownload,
  useDeviceBooksStore,
} from "@/store/device-books-store";
import { selectBookDetailsLayout, useSettingsStore } from "@/store/settings-store";
import { useBookTranscriptionStatus } from "@/store/transcription-store";
import { useIsDarkTheme, useThemeColors } from "@/theme/use-app-theme";
import { getBookTranscriptUiStatus } from "@/transcription/book-transcription";
import { useShippedTranscriptIngest } from "@/transcription/use-shipped-transcript-ingest";
import { splitAuthorNames } from "@/utils/author-names";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, router, useSegments } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  cancelAnimation,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useShelfBookCardMenuActions } from "../Home/shelf-book-card-menu-shared";
import { resolveAudioFilesTotalBytes, resolvePlaybackSourceBadge } from "./book-detail-formatters";
import { EditorialAboutAndInfo } from "./editorial-about-and-info";
import { DESCRIPTION_TIMING } from "./expandable-description";
import { EditorialActionStrip } from "./editorial-action-strip";
import { FolioHero } from "./folio-hero";
import BookRating from "./book-rating";
import { OpenFolioAbout } from "./open-folio/open-folio-about";
import { OpenFolioActions } from "./open-folio/open-folio-actions";
import { OpenFolioHeaderBlur } from "./open-folio/open-folio-header-blur";
import { OpenFolioHeaderTitle } from "./open-folio/open-folio-header-title";
import { OpenFolioHero } from "./open-folio/open-folio-hero";
import { OpenFolioListening } from "./open-folio/open-folio-listening";
import { OpenFolioRelated } from "./open-folio/open-folio-related";
import { OpenFolioSection } from "./open-folio/open-folio-section";
import { useRelatedBooks } from "./use-related-books";
import { EditorialListeningBar } from "./editorial-listening-bar";
import { EditorialRelatedCarousels } from "./editorial-related-carousels";
import BookControls from "./book-controls";
import BookDetails from "./book-details";
import BookImage from "./book-image";
import BookKeyDetails from "./book-key-details";
import { BookQuickActions } from "./book-quick-actions";
import { hasEbookAvailable } from "./ebook-files";
import BookRateSetter from "./book-rate-setter";
import { hasTranscriptLibraryFile } from "./transcript-files";
import { useBookProgressDisplay } from "./use-book-progress-display";

type Props = {
  libraryItemId: string | undefined;
};

/** Room for a section heading between the header and the text below it. */
const SECTION_HEADING_SPACE = 60;

const hasHtmlMarkup = (value?: string | null) => typeof value === "string" && /<[^>]+>/.test(value);

const resolveBookDescription = (
  metadataDescription?: string | null,
  metadataDescriptionPlain?: string | null,
  summaryDescription?: string | null,
) => {
  const htmlCandidates = [metadataDescription, summaryDescription];
  const firstHtml = htmlCandidates.find((candidate) => hasHtmlMarkup(candidate));

  if (firstHtml) {
    return firstHtml;
  }

  return metadataDescription ?? summaryDescription ?? metadataDescriptionPlain ?? "";
};

const BookContainer = ({ libraryItemId }: Props) => {
  const layout = useSettingsStore(selectBookDetailsLayout);
  const useFolio = layout !== "original";
  const useOpenFolio = layout === "open-folio";
  const themeColors = useThemeColors();
  const isDarkTheme = useIsDarkTheme();
  const segments = useSegments();
  useReconcileBookProgress(libraryItemId);
  useShippedTranscriptIngest(libraryItemId);
  const { data: bookData, error: itemLoadError, isLoading } = useGetItemDetails(libraryItemId);
  const transcriptionStatus = useBookTranscriptionStatus(libraryItemId);
  const [localTranscript, setLocalTranscript] = useState<{
    libraryItemId: string;
    isComplete: boolean;
  } | null>(null);

  // SQLite survives app restarts; runtime changes refresh this after completion or deletion.
  useEffect(() => {
    if (!libraryItemId) return;
    let cancelled = false;
    void getBookTranscriptUiStatus(libraryItemId)
      .catch(() => null)
      .then((transcript) => {
        if (!cancelled) {
          setLocalTranscript({
            libraryItemId,
            isComplete: transcript?.status === "complete",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [libraryItemId, transcriptionStatus]);

  const hasTranscript =
    hasTranscriptLibraryFile(bookData) ||
    (localTranscript?.libraryItemId === libraryItemId && localTranscript?.isComplete === true);
  const { data: userServerState } = useGetUserServerState();
  const isOffline = useAuthStore((state) => state.isOnline === false);
  // Signed out: show what is stored on the device; library-backed actions are unavailable.
  const isLocalOnly = useAuthStore((state) => isLocalOnlyAccessMode(selectAccessMode(state)));
  const localDownloadProgress = useLocalDownloadProgress();
  const activeLibraryItemId = usePlaybackStore((state) => state.libraryItemId);
  const currentTrackIndex = usePlaybackStore((state) => state.currentTrackIndex);
  const queue = usePlaybackStore((state) => state.queue);
  const hasPlayableLocalDownload = useDeviceBooksStore((state) => {
    if (!libraryItemId) return false;
    return selectHasPlayableBookDownload(state, libraryItemId);
  });
  const localCoverUri = useDeviceBooksStore((state) =>
    libraryItemId ? resolveStoredDownloadCoverUri(state.downloadedBookData[libraryItemId]) : null,
  );
  const defaultProgressTimeDisplay = useSettingsStore(
    (state) => state.defaultBookProgressTimeDisplay,
  );
  const openPlayerOnPlaybackStart = useSettingsStore((state) => state.openPlayerOnPlaybackStart);
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // The backdrop lives inside the ScrollView (see the render below) and is pinned to the
  // screen by translating it by the scroll offset. With the transparent header and automatic
  // insets, the list starts at contentOffset.y = -headerHeight, before any scroll event.
  const headerHeight = useHeaderHeight();
  const scrollOffsetY = useSharedValue(-headerHeight);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const reduceMotion = useReducedMotion();
  // Drives the page while a description closes. A finger on the page takes over from it.
  const revealScrollY = useSharedValue<number | null>(null);
  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollOffsetY.value = event.contentOffset.y;
    },
    onBeginDrag: () => {
      cancelAnimation(revealScrollY);
    },
  });
  useAnimatedReaction(
    () => revealScrollY.value,
    (y, previousY) => {
      if (y !== null && y !== previousY) scrollTo(scrollRef, 0, y, false);
    },
  );
  // Collapsing a long description can take away the part on screen. Go back to its heading then,
  // rather than wherever the shorter page happens to land.
  const revealCollapsedDescription = (descriptionPageY: number) => {
    const hiddenBy = headerHeight + SECTION_HEADING_SPACE - descriptionPageY;
    if (hiddenBy <= 0) return;
    const startY = scrollOffsetY.get();
    const targetY = startY - hiddenBy;
    if (reduceMotion) {
      // An instant animation to the same place as last time would not register as a change.
      scrollRef.current?.scrollTo({ y: targetY, animated: false });
      return;
    }
    revealScrollY.set(startY);
    revealScrollY.set(withTiming(targetY, DESCRIPTION_TIMING));
  };
  const pinnedBackdropStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: scrollOffsetY.value }],
  }));

  const bookTitle = bookData?.title ?? "Book";
  const metadata = bookData?.media?.metadata;
  const authorFromList = metadata?.authors
    ?.map((author) => author.name)
    .filter(Boolean)
    .join(", ");
  const author = metadata?.authorName ?? authorFromList ?? bookData?.author ?? null;
  const narratorFromList = metadata?.narrators?.filter(Boolean).join(", ");
  const narrator = metadata?.narratorName ?? narratorFromList ?? bookData?.narratedBy ?? null;
  const publishedYear =
    metadata?.publishedYear ??
    bookData?.publishedYear ??
    metadata?.publishedDate?.split("-")[0] ??
    null;
  const chapters = bookData?.media?.chapters ?? [];
  const totalAudioBytes = useMemo(
    () => resolveAudioFilesTotalBytes(bookData?.audioFiles),
    [bookData?.audioFiles],
  );
  const seriesEntries = useMemo(() => {
    return (metadata?.series ?? [])
      .filter((entry) => Boolean(entry?.id) && Boolean(entry?.name))
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        sequence: entry.sequence ?? null,
      }));
  }, [metadata?.series]);
  const authors = [
    ...new Set(
      metadata?.authors?.map((a) => a.name?.trim()).filter((name): name is string => Boolean(name)),
    ),
  ];
  if (!authors.length) authors.push(...splitAuthorNames(author));
  const related = useRelatedBooks({
    libraryItemId,
    primarySeriesId: seriesEntries[0]?.id ?? null,
    author: authors[0] ?? null,
    isLocalOnly,
    enabled: useFolio,
  });
  const coverMaxSize = Math.max(180, Math.min(320, viewportWidth - 116));
  const hasEbook = !useFolio && hasEbookAvailable(bookData);
  const seriesFromList = seriesEntries.map((item) => item.name).join(", ") || null;
  const series = metadata?.seriesName ?? seriesFromList ?? bookData?.series ?? null;
  const description = resolveBookDescription(
    metadata?.description,
    metadata?.descriptionPlain,
    bookData?.description,
  );
  const genres = useMemo(
    () => metadata?.genres ?? bookData?.genres ?? [],
    [bookData?.genres, metadata?.genres],
  );
  const tags = useMemo(
    () => bookData?.media?.tags ?? bookData?.tags ?? [],
    [bookData?.media?.tags, bookData?.tags],
  );
  // The item's own tags are the server truth for favorites — the toggle
  // mutation edits exactly these tags. The aggregated userServerState map is
  // a separate fetch that can cache an empty result after a transient failure
  // (seen on fresh installs), so it is only the fallback while details load.
  const storedUsername = useAuthStore((state) => state.storedUsername);
  const favoriteTagValue = favoritesApi.buildFavoriteTagValue(storedUsername);
  const favoriteByLibraryItemId = userServerState?.favoriteByLibraryItemId ?? {};
  const isFavorite =
    bookData && favoriteTagValue
      ? favoritesApi.hasFavoriteTag(tags, favoriteTagValue)
      : Boolean(libraryItemId ? favoriteByLibraryItemId[libraryItemId] : false);
  const durationSeconds = bookData?.media?.duration ?? bookData?.duration ?? 0;
  const progressByBookId = useMemo(
    () =>
      localDownloadProgress ??
      normalizeUserProgressByLibraryItemId<UserBookProgress>(
        userServerState as
          | (typeof userServerState & {
              progressByBookId?: Record<string, UserBookProgress>;
            })
          | undefined,
      ),
    [localDownloadProgress, userServerState],
  );
  const matchedProgress = (libraryItemId ? progressByBookId[libraryItemId] : null) ?? null;
  const fallbackProgress = bookData?.userMediaProgress;
  const isViewedBookActive = Boolean(libraryItemId) && activeLibraryItemId === libraryItemId;
  const {
    progressSeconds,
    remainingSeconds,
    visualProgressPercent,
    resolvedDurationSeconds,
    isFinished,
    isInProgress,
  } = useBookProgressDisplay({
    libraryItemId,
    matchedProgress,
    fallbackProgress,
    durationSeconds,
    isViewedBookActive,
  });
  const coverURL = bookData?.coverUri;
  const backgroundImage = useCoverImageSource({
    libraryItemId,
    coverUri: coverURL,
    localCoverUri,
    variant: "full",
  });
  const backgroundSource = coverURL || localCoverUri ? backgroundImage.source : DEFAULT_BOOK_COVER;
  const coverPalette = useCoverPalette({
    libraryItemId,
    coverUri: coverURL,
    localCoverUri,
  });
  // The sheets opened from here use it to show the same gradient.
  const bookPaletteKey = getCoverPaletteKey({ libraryItemId, coverUri: coverURL, localCoverUri });
  // The blurred-cover background stays as the fallback, and stays underneath when
  // the palette arrives after mount so the gradient fades in over it.
  const [paletteReadyOnMount] = useState(() => coverPalette != null);
  const showBlurredCoverBackground = !coverPalette || !paletteReadyOnMount;

  const gradientColors = useMemo<[string, string, string]>(
    () =>
      isDarkTheme
        ? ["rgba(6, 10, 11, 0.16)", "rgba(6, 10, 11, 0.5)", "rgba(6, 10, 11, 0.78)"]
        : ["rgba(248, 250, 252, 0.12)", "rgba(248, 250, 252, 0.56)", "rgba(248, 250, 252, 0.84)"],
    [isDarkTheme],
  );

  const activeTrackIsLocal = isViewedBookActive
    ? queue[currentTrackIndex]?.source.isLocal
    : undefined;
  const playbackSourceLabel = useMemo(
    () =>
      resolvePlaybackSourceBadge({
        isOffline,
        isLocalOnly,
        hasPlayableLocalDownload,
        isViewedBookActive,
        activeTrackIsLocal,
      }),
    [activeTrackIsLocal, hasPlayableLocalDownload, isLocalOnly, isOffline, isViewedBookActive],
  );

  const sourceTab = useMemo<BookDetailRouteSource>(
    () =>
      segments.some((segment) => segment === "search")
        ? "search"
        : segments.some((segment) => segment === "library")
          ? "library"
          : "home",
    [segments],
  );
  const menuBook = useMemo<LibraryItemSummary>(
    () => ({
      id: libraryItemId ?? "",
      title: bookData?.title ?? "Book",
      subtitle: bookData?.subtitle ?? metadata?.subtitle,
      author: author ?? undefined,
      series: series ?? undefined,
      publishedDate: bookData?.publishedDate ?? metadata?.publishedDate,
      publishedYear: publishedYear ?? undefined,
      narratedBy: narrator ?? undefined,
      description,
      duration: durationSeconds,
      addedAt: bookData?.addedAt ?? 0,
      updatedAt: bookData?.updatedAt ?? 0,
      cover: bookData?.cover ?? coverURL ?? "",
      coverFull: bookData?.coverFull ?? coverURL ?? "",
      numAudioFiles: bookData?.numAudioFiles ?? null,
      ebookFormat: bookData?.ebookFormat ?? null,
      genres,
      tags,
      asin: bookData?.asin ?? metadata?.asin ?? null,
    }),
    [
      author,
      bookData,
      coverURL,
      description,
      durationSeconds,
      genres,
      libraryItemId,
      metadata,
      narrator,
      publishedYear,
      series,
      tags,
    ],
  );
  const journalItemInfo = useMemo(
    () => ({
      title: bookData?.title ?? null,
      author,
      asin: bookData?.asin ?? metadata?.asin ?? null,
    }),
    [author, bookData?.asin, bookData?.title, metadata?.asin],
  );
  const menuProgress = libraryItemId ? progressByBookId[libraryItemId] : undefined;
  const {
    favoriteDisabled,
    favoriteLabel,
    favoriteSystemImage,
    finishDisabled,
    finishedLabel,
    finishedSystemImage,
    handleToggleFavorite,
    handleToggleFinished,
    upNextActions,
  } = useShelfBookCardMenuActions({
    book: menuBook,
    progress: menuProgress,
    isFavorite,
    includeShelfMembershipOptions: false,
  });
  const isMissingFromCurrentLibrary =
    Boolean(libraryItemId) &&
    !isLoading &&
    !bookData &&
    itemLoadError instanceof AbsApiError &&
    itemLoadError.status === 404;
  const hasItemLoadError =
    Boolean(libraryItemId) &&
    !isLoading &&
    !bookData &&
    Boolean(itemLoadError) &&
    !isMissingFromCurrentLibrary;

  const openSeriesSheet = (seriesId: string, seriesName: string) => {
    router.push({
      pathname: "/book-series",
      params: {
        seriesId,
        seriesName,
        bookPaletteKey,
        ...(libraryItemId ? { currentAudiobookId: libraryItemId } : {}),
        sourceTab,
      },
    });
  };

  const openFilterResultsSheet = (
    filterType: "genre" | "tag" | "author" | "narrator",
    filterValue: string,
  ) => {
    router.push({
      pathname: "/book-filter-results",
      params: {
        filterType,
        filterValue,
        bookPaletteKey,
        sourceTab,
      },
    });
  };

  const openDownloadsSheet = () => {
    if (!libraryItemId) return;
    router.push({
      pathname: "/book-downloads",
      params: { libraryItemId, sourceBookRoute: sourceTab, bookPaletteKey },
    });
  };

  const handleShareBook = () => {
    if (!libraryItemId) return;
    void shareBook({
      libraryItemId,
      title: bookTitle,
      author,
      coverUri: coverURL,
      localCoverUri,
      version: bookData?.updatedAt,
    });
  };

  return (
    // The tab bar only minimizes on scroll (and drops the mini player inline) when UIKit can
    // find this ScrollView by following first subviews from the screen. So the root must stay
    // a real native view (collapsable={false}), and the ScrollView must be its first child:
    // the cover backdrop lives inside the ScrollView, pinned in place, rather than before it.
    <View collapsable={false} style={{ flex: 1, backgroundColor: themeColors.bg }}>
      <Animated.ScrollView
        ref={scrollRef}
        contentInsetAdjustmentBehavior="automatic"
        style={{ flex: 1, backgroundColor: "transparent" }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 0,
          paddingBottom: Math.max(28, insets.bottom + 16),
        }}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              top: 0,
              left: 0,
              width: viewportWidth,
              height: viewportHeight,
            },
            pinnedBackdropStyle,
          ]}
        >
          {showBlurredCoverBackground ? (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image
                source={backgroundSource}
                onError={backgroundImage.onError}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={280}
              />
              <BlurView
                tint={isDarkTheme ? "dark" : "light"}
                intensity={95}
                blurMethod="dimezisBlurView"
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={gradientColors}
                locations={[0, 0.5, 1]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </View>
          ) : null}
          <CoverPaletteBackground
            palette={coverPalette}
            baseColor={themeColors.bg}
            variant="linear"
          />
        </Animated.View>
        <Stack.Screen
          options={
            useOpenFolio
              ? {
                  title: bookTitle,
                  headerTitle: () => <OpenFolioHeaderTitle title={bookData?.title ?? ""} />,
                  headerBackButtonDisplayMode: "minimal",
                }
              : useFolio
              ? { headerTitle: "Book Details", headerBackButtonDisplayMode: "minimal" }
              : { headerTitle: bookTitle, headerBackButtonDisplayMode: "default" }
          }
        />
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon="ellipsis">
            <Stack.Toolbar.MenuAction
              disabled={!libraryItemId}
              icon="square.and.arrow.up"
              onPress={() => {
                handleShareBook();
              }}
            >
              Share Book
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              disabled={
                !libraryItemId ||
                favoriteDisabled ||
                isMissingFromCurrentLibrary ||
                hasItemLoadError
              }
              icon={favoriteSystemImage}
              isOn={isFavorite}
              onPress={() => {
                void handleToggleFavorite();
              }}
            >
              {favoriteLabel}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              disabled={
                !libraryItemId || finishDisabled || isMissingFromCurrentLibrary || hasItemLoadError
              }
              icon={finishedSystemImage}
              isOn={isFinished}
              onPress={() => {
                void handleToggleFinished();
              }}
            >
              {finishedLabel}
            </Stack.Toolbar.MenuAction>
            {isMissingFromCurrentLibrary || hasItemLoadError
              ? null
              : upNextActions.map((action) => (
                  <Stack.Toolbar.MenuAction
                    key={action.id}
                    icon={action.systemImage}
                    onPress={action.onPress}
                  >
                    {action.label}
                  </Stack.Toolbar.MenuAction>
                ))}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>

        <View style={{ alignItems: "center", gap: 6 }}>
          {isLoading ? (
            <Text selectable style={{ fontSize: 12, color: themeColors.textMuted }}>
              Loading details...
            </Text>
          ) : null}
        </View>
        {isOffline || isLocalOnly ? (
          <View
            style={{
              marginTop: 10,
              marginBottom: 12,
              borderWidth: 1,
              borderColor: themeColors.border,
              borderRadius: 12,
              borderCurve: "continuous",
              backgroundColor: themeColors.surface,
              paddingHorizontal: 12,
              paddingVertical: 8,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            <SymbolView
              name={isLocalOnly ? "person.crop.circle.badge.xmark" : "wifi.slash"}
              size={14}
              tintColor={themeColors.textMuted}
            />
            <Text
              style={{
                color: themeColors.textMuted,
                fontSize: 12,
                flexShrink: 1,
              }}
            >
              {isLocalOnly
                ? "Signed out. Showing details saved with this download; library features are unavailable."
                : hasPlayableLocalDownload
                  ? "Offline. Downloaded audio can still play."
                  : "Offline. Streaming is unavailable until connection returns."}
            </Text>
          </View>
        ) : null}

        {isMissingFromCurrentLibrary ? (
          <View
            style={{
              marginTop: 20,
              borderWidth: 1,
              borderColor: themeColors.border,
              borderRadius: 24,
              borderCurve: "continuous",
              backgroundColor: themeColors.surface,
              paddingHorizontal: 20,
              paddingVertical: 24,
              alignItems: "center",
              gap: 12,
            }}
          >
            <SymbolView name="book.closed" size={30} tintColor={themeColors.textMuted} />
            <Text
              selectable
              style={{
                color: themeColors.text,
                fontSize: 20,
                fontWeight: "700",
                textAlign: "center",
              }}
            >
              Book not found in this library
            </Text>
            <Text
              selectable
              style={{
                color: themeColors.textMuted,
                fontSize: 14,
                textAlign: "center",
                lineHeight: 20,
              }}
            >
              This shared book could not be loaded from your current library. Switch libraries and
              try again.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/library-picker")}
              style={({ pressed }) => ({
                borderRadius: 999,
                borderCurve: "continuous",
                backgroundColor: themeColors.accent,
                paddingHorizontal: 18,
                paddingVertical: 10,
                opacity: pressed ? 0.88 : 1,
              })}
            >
              <Text
                style={{
                  color: themeColors.accentForeground,
                  fontSize: 14,
                  fontWeight: "700",
                }}
              >
                Switch Library
              </Text>
            </Pressable>
          </View>
        ) : hasItemLoadError ? (
          <View
            style={{
              marginTop: 20,
              borderWidth: 1,
              borderColor: themeColors.border,
              borderRadius: 24,
              borderCurve: "continuous",
              backgroundColor: themeColors.surface,
              paddingHorizontal: 20,
              paddingVertical: 24,
              alignItems: "center",
              gap: 10,
            }}
          >
            <SymbolView
              name="exclamationmark.triangle"
              size={28}
              tintColor={themeColors.textMuted}
            />
            <Text
              selectable
              style={{
                color: themeColors.text,
                fontSize: 18,
                fontWeight: "700",
              }}
            >
              Unable to load this book
            </Text>
            <Text
              selectable
              style={{
                color: themeColors.textMuted,
                fontSize: 14,
                textAlign: "center",
                lineHeight: 20,
              }}
            >
              Please try again after your connection and library access are available.
            </Text>
          </View>
        ) : useOpenFolio ? (
          <>
            <OpenFolioHero
              libraryItemId={libraryItemId}
              title={bookTitle}
              authors={authors}
              narrator={narrator}
              durationSeconds={resolvedDurationSeconds}
              coverURL={coverURL}
              localCoverUri={localCoverUri}
              seriesEntries={seriesEntries}
              seriesBooks={related.seriesBooks}
              sourceTab={sourceTab}
              isLocalOnly={isLocalOnly}
              isFavorite={isFavorite}
              onSeriesPress={openSeriesSheet}
              onAuthorPress={(name) => openFilterResultsSheet("author", name)}
            />
            <OpenFolioListening
              key={`listening-${libraryItemId}`}
              bookPaletteKey={bookPaletteKey}
              libraryItemId={libraryItemId}
              openPlayerOnPlaybackStart={openPlayerOnPlaybackStart}
              playbackSourceLabel={playbackSourceLabel}
              chapters={chapters}
              progressSeconds={progressSeconds}
              remainingSeconds={remainingSeconds}
              visualProgressPercent={visualProgressPercent}
              isInProgress={isInProgress}
              isFinished={isFinished}
              defaultProgressTimeDisplay={defaultProgressTimeDisplay}
            />
            <OpenFolioActions
              bookPaletteKey={bookPaletteKey}
              libraryItemId={libraryItemId}
              sourceTab={sourceTab}
              totalAudioBytes={totalAudioBytes}
            />
            <OpenFolioAbout
              key={`about-${libraryItemId}`}
              description={description}
              genres={genres}
              tags={tags}
              narrator={narrator}
              publishedYear={publishedYear}
              durationSeconds={resolvedDurationSeconds}
              book={bookData}
              hasTranscript={hasTranscript}
              onEbookPress={openDownloadsSheet}
              onDescriptionCollapse={revealCollapsedDescription}
              {...(isLocalOnly
                ? {}
                : {
                    onGenrePress: (genre: string) => openFilterResultsSheet("genre", genre),
                    onTagPress: (tag: string) => openFilterResultsSheet("tag", tag),
                    onNarratorPress: (name: string) => openFilterResultsSheet("narrator", name),
                  })}
            />
            {!isLocalOnly ? (
              <>
                <OpenFolioRelated
                  libraryItemId={libraryItemId}
                  related={related}
                  series={seriesEntries[0] ?? null}
                  author={authors[0] ?? null}
                  sourceTab={sourceTab}
                  onSeriesPress={openSeriesSheet}
                  onAuthorPress={(name) => openFilterResultsSheet("author", name)}
                />
                <BookRating
                  libraryItemId={libraryItemId}
                  item={journalItemInfo}
                  renderSection={(content) => (
                    <OpenFolioSection title="Your Rating">{content}</OpenFolioSection>
                  )}
                />
              </>
            ) : null}
          </>
        ) : useFolio ? (
          <>
            <FolioHero
              libraryItemId={libraryItemId}
              title={bookTitle}
              authors={authors}
              narrator={narrator}
              durationSeconds={resolvedDurationSeconds}
              coverURL={coverURL}
              localCoverUri={localCoverUri}
              seriesEntries={seriesEntries}
              seriesBooks={related.seriesBooks}
              sourceTab={sourceTab}
              isLocalOnly={isLocalOnly}
              isFavorite={isFavorite}
              onSeriesPress={openSeriesSheet}
              onAuthorPress={(name) => openFilterResultsSheet("author", name)}
            />

            <EditorialListeningBar
              bookPaletteKey={bookPaletteKey}
              libraryItemId={libraryItemId}
              openPlayerOnPlaybackStart={openPlayerOnPlaybackStart}
              playbackSourceLabel={playbackSourceLabel}
              chapters={chapters}
              progressSeconds={progressSeconds}
              remainingSeconds={remainingSeconds}
              visualProgressPercent={visualProgressPercent}
              isInProgress={isInProgress}
              isFinished={isFinished}
              defaultProgressTimeDisplay={defaultProgressTimeDisplay}
            />

            <EditorialActionStrip
              bookPaletteKey={bookPaletteKey}
              libraryItemId={libraryItemId}
              sourceTab={sourceTab}
              totalAudioBytes={totalAudioBytes}
            />

            <EditorialAboutAndInfo
              description={description}
              genres={genres}
              tags={tags}
              narrator={narrator}
              publishedYear={publishedYear}
              durationSeconds={resolvedDurationSeconds}
              book={bookData}
              hasTranscript={hasTranscript}
              isLocalOnly={isLocalOnly}
              onGenrePress={
                isLocalOnly ? undefined : (genre) => openFilterResultsSheet("genre", genre)
              }
              onTagPress={isLocalOnly ? undefined : (tag) => openFilterResultsSheet("tag", tag)}
              onNarratorPress={
                isLocalOnly
                  ? undefined
                  : (narratorName) => openFilterResultsSheet("narrator", narratorName)
              }
              onEbookPress={openDownloadsSheet}
              onDescriptionCollapse={revealCollapsedDescription}
            />

            <EditorialRelatedCarousels
              libraryItemId={libraryItemId}
              related={related}
              seriesEntries={seriesEntries}
              author={authors[0] ?? null}
              isLocalOnly={isLocalOnly}
              sourceTab={sourceTab}
              onSeriesPress={openSeriesSheet}
              onAuthorPress={(authorName) => openFilterResultsSheet("author", authorName)}
            />

            {!isLocalOnly && (
              <View style={{ alignItems: "center", marginTop: 16 }}>
                <BookRating libraryItemId={libraryItemId} item={journalItemInfo} />
              </View>
            )}
          </>
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <BookImage
                libraryItemId={libraryItemId}
                coverURL={coverURL}
                localCoverUri={localCoverUri}
                leftAccessory={<BookRateSetter libraryItemId={libraryItemId} />}
                showFavoriteIndicator={isFavorite}
                showFinishedIndicator={isFinished}
                showDownloadStatus
                showProgressLine={progressSeconds > 0 || isFinished}
                progressPercent={visualProgressPercent}
                maxSize={coverMaxSize}
              />

              <BookQuickActions
                libraryItemId={libraryItemId}
                bookPaletteKey={bookPaletteKey}
              />
            </View>
            <View className="h-[12]" />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <BookKeyDetails
                  authors={authors}
                  narrator={narrator}
                  publishedYear={publishedYear}
                  hasEbook={hasEbook}
                  hasTranscript={hasTranscript}
                  onEbookPress={openDownloadsSheet}
                  series={series}
                  durationSeconds={resolvedDurationSeconds}
                  progressSeconds={progressSeconds}
                  remainingSeconds={remainingSeconds}
                  isInProgress={isInProgress}
                  defaultProgressTimeDisplay={defaultProgressTimeDisplay}
                  progressResetKey={libraryItemId}
                  onAuthorPress={
                    isLocalOnly
                      ? undefined
                      : (authorName) => openFilterResultsSheet("author", authorName)
                  }
                  onNarratorPress={
                    isLocalOnly
                      ? undefined
                      : (narratorName) => openFilterResultsSheet("narrator", narratorName)
                  }
                  footer={
                    isLocalOnly ? null : (
                      <BookRating libraryItemId={libraryItemId} item={journalItemInfo} />
                    )
                  }
                />
              </View>
              <View style={{ alignItems: "center", gap: 6 }}>
                <BookControls
                  libraryItemId={libraryItemId}
                  variant="play-only"
                  openMainPlayerOnStart={openPlayerOnPlaybackStart}
                />
                <Text
                  selectable
                  style={{ color: themeColors.textMuted, fontSize: 11, fontWeight: "500" }}
                >
                  {playbackSourceLabel === "On Device" ? "Local" : playbackSourceLabel}
                </Text>
              </View>
            </View>
            <View className="h-[10]" />
            {seriesEntries.length > 0 ? (
              <View style={{ gap: 8 }}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 8, paddingVertical: 2 }}>
                    {seriesEntries.map((seriesEntry) => (
                      <Pressable
                        key={`${seriesEntry.id}:${seriesEntry.sequence ?? "none"}`}
                        onPress={() => openSeriesSheet(seriesEntry.id, seriesEntry.name)}
                        disabled={isLocalOnly}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${seriesEntry.name} series`}
                        style={({ pressed }) => ({
                          borderRadius: 999,
                          borderCurve: "continuous",
                          borderWidth: 1,
                          borderColor: themeColors.accent,
                          backgroundColor: themeColors.surface,
                          paddingHorizontal: 12,
                          paddingVertical: 7,
                          opacity: isLocalOnly ? 0.45 : pressed ? 0.82 : 1,
                        })}
                      >
                        <Text
                          selectable
                          style={{ fontSize: 12, fontWeight: "600", color: themeColors.accent }}
                        >
                          {seriesEntry.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
            ) : null}

            <BookDetails
              title={bookTitle}
              description={description}
              genres={genres}
              tags={tags}
              onGenrePress={
                isLocalOnly ? undefined : (genre) => openFilterResultsSheet("genre", genre)
              }
              onTagPress={isLocalOnly ? undefined : (tag) => openFilterResultsSheet("tag", tag)}
              onDescriptionCollapse={revealCollapsedDescription}
            />
          </>
        )}
        {!isMissingFromCurrentLibrary && !hasItemLoadError && (
          <BookListeningCard
            bookPaletteKey={bookPaletteKey}
            libraryItemId={libraryItemId}
            positionSeconds={progressSeconds}
            durationSeconds={resolvedDurationSeconds}
            // `isFinished` stays false while this book is loaded in the player.
            isFinished={isFinished || Boolean(matchedProgress?.isFinished)}
            finishedAt={matchedProgress?.finishedAt ?? null}
            renderSection={
              useOpenFolio
                ? (content) => (
                    <OpenFolioSection title="Your Listening">{content}</OpenFolioSection>
                  )
                : undefined
            }
          />
        )}
      </Animated.ScrollView>
      {useOpenFolio ? (
        <OpenFolioHeaderBlur
          scrollOffsetY={scrollOffsetY}
          headerHeight={headerHeight}
          tintColor={coverPalette?.colors[0] ?? themeColors.bg}
        />
      ) : null}
    </View>
  );
};

export default BookContainer;
