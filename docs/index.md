# LAABS Audio Documentation Index

Routing guide for the `docs/` folder. Domain vocabulary lives in
[../CONTEXT.md](../CONTEXT.md) — use its terms when reading or writing any doc here.

## Start here

| Doc | Read it when you need… |
| --- | --- |
| [repo-onboarding.md](./repo-onboarding.md) | the codebase tour: folders, conventions, working rules for agents |
| [marketing-feature-overview.md](./marketing-feature-overview.md) | a user-facing description of what the app does |

## Data & state architecture

| Doc | Read it when you need… |
| --- | --- |
| [data-state-architecture.md](./data-state-architecture.md) | where data lives (SQLite read model vs React Query/MMKV vs Zustand) and what triggers fetches |
| [shadow-sqlite-architecture.md](./shadow-sqlite-architecture.md) | the SQLite module map (`src/data/sqlite/`), conventions, and read paths |
| [shadow-sqlite-tables.md](./shadow-sqlite-tables.md) | the SQLite schema: tables, columns, views, indexes |
| [ReactQueryPersister.md](./ReactQueryPersister.md) | which queries persist to MMKV and the `meta.persist` invariants |
| [abs-data-hooks.md](./abs-data-hooks.md) | the shared hooks in `src/hooks/abs-data-hooks.ts` (user state, item details, series) |
| [absAPIAccess.md](./absAPIAccess.md) | the Audiobookshelf API module map (`src/api/`) |
| [startup-task-map.md](./startup-task-map.md) | what runs at app startup and which tasks can block first render |

## Auth, sessions & libraries

| Doc | Read it when you need… |
| --- | --- |
| [absAuthFlow.md](./absAuthFlow.md) | the auth flow: multiple sign-ins, User Session Entry & switching, storage, token handling |
| [auth-library-flow-technical.md](./auth-library-flow-technical.md) | Library Resolution / Selection / Activation implementation details |
| [auth-library-flow-user.md](./auth-library-flow-user.md) | the same flows described from the user's perspective |
| [future-auth-flow-enhancements.md](./future-auth-flow-enhancements.md) | deferred auth/session ideas |

## Playback & progress

| Doc | Read it when you need… |
| --- | --- |
| [audioPlayerFlow.md](./audioPlayerFlow.md) | the player service, AudioPro integration, and playback lifecycle |
| [listening-position-sync.md](./listening-position-sync.md) | how the Displayed Listening Position resolves and syncs |
| [progress-cache-lifecycle.md](./progress-cache-lifecycle.md) | end-to-end progress data flow: caches, reconcile, write-through |
| [progress-sync-queue.md](./progress-sync-queue.md) | the offline progress sync intent queue |
| [sleep-timer.md](./sleep-timer.md) | sleep timer architecture |
| [up-next-implementation-plan.md](./up-next-implementation-plan.md) | the Up Next list (books the listener picks to play after the current one): what is built and what is planned |

## Home, shelves & browsing

| Doc | Read it when you need… |
| --- | --- |
| [bookshelves-concept-flow-code.md](./bookshelves-concept-flow-code.md) | Home Shelf Display: derived/custom/playlist shelves, Discover, settings |
| [home-book-card-menu.md](./home-book-card-menu.md) | the Home card context menu |

## Features & UX

| Doc | Read it when you need… |
| --- | --- |
| [assistant-surfaces-handoff.md](./assistant-surfaces-handoff.md) | the current Siri, Shortcuts, and Spotlight implementation status, module map, verification gaps, and next-session handoff |
| [assistant-search-implementation-plan.md](./assistant-search-implementation-plan.md) | implement robust Siri book/author search in bounded Sol/Terra work packages, with coordinator review gates and an execution evidence record |
| [assistant-search-next-phase-handoff.md](./assistant-search-next-phase-handoff.md) | start the next Assistant search package (P4 in-app results, then P2/P5/P6) after P3 shipped interactive iOS 26 snippets and raised the iOS floor to 17.4 |
| [download-ux.md](./download-ux.md) | the Downloaded Audio Asset UX |
| [offline-handling.md](./offline-handling.md) | offline detection, the connection banner, and retry behavior |
| [DEEP_LINKING.md](./DEEP_LINKING.md) | shared-book deep links and cold-start handling |
| [form-sheet-layout.md](./form-sheet-layout.md) | form-sheet layout conventions |
| [future-enhancements.md](./future-enhancements.md) | general deferred ideas |

## Theming

| Doc | Read it when you need… |
| --- | --- |
| [theming-style-guide.md](./theming-style-guide.md) | theme tokens and how to style components |
| [theming-implementation-plan.md](./theming-implementation-plan.md) | the original token plan and Uniwind references |

## Book Transcripts

| Doc | Read it when you need… |
| --- | --- |
| [book-transcript-implementation-plan.md](./book-transcript-implementation-plan.md) | the approved v1 plan for whole-book transcription + EPUB export (see ADR-0034 and CONTEXT.md terms) |
| [read-along-implementation-plan.md](./read-along-implementation-plan.md) | the approved plan for the synchronized Read-Along reading view built on Book Transcripts |
| [epub-read-along-implementation-plan.md](./epub-read-along-implementation-plan.md) | the phased plan for EPUB Read-Along, and which phases are done |
| [epub-read-along.md](./epub-read-along.md) | **how EPUB Read-Along actually works** — module map, the Readium binding facts earned on device, what every log line means, and what is still open |
| [epub-read-along-todo.md](./epub-read-along-todo.md) | the follow-on work after v1 — tap-to-seek, clip marks, appearance — with the decisions already taken |
| [pdf-read-along.md](./pdf-read-along.md) | PDF Read-Along behavior, storage, synchronization, and validation |
| [pdf-read-along-implementation-plan.md](./pdf-read-along-implementation-plan.md) | the confirmed page-only PDF implementation scope |
| [research/pdf-read-along-options.md](./research/pdf-read-along-options.md) | PDF extraction and reader options, page following versus word highlighting, download size, and performance tradeoffs |

## Decisions (ADRs)

Architecture Decision Records in [adr/](./adr/). Don't re-litigate these; if one blocks you,
propose superseding it.

| ADR | Decision |
| --- | --- |
| [0001](./adr/0001-local-bookmark-records.md) | Local Bookmark Records own bookmark state |
| [0002](./adr/0002-clip-export-from-downloaded-media.md) | Clip exports start from downloaded media |
| [0003](./adr/0003-ios-first-clip-transcription.md) | iOS-first clip transcription uses Apple Speech |
| [0004](./adr/0004-library-resolution-before-browsing.md) | Library Resolution happens before browsing |
| [0005](./adr/0005-durable-progress-sync-intents-before-remote-sync.md) | Durable progress sync intents before remote sync |
| [0006](./adr/0006-identity-scoped-downloaded-progress-survives-logout.md) | Identity-scoped downloaded progress survives logout |
| [0007](./adr/0007-provisional-streamed-playback-start-attempts.md) | Provisional streamed playback start attempts |
| [0008](./adr/0008-separate-session-state-from-download-access-mode.md) | Separate session state from download access mode |
| [0009](./adr/0009-library-activation-before-active-library-commit.md) | Library Activation before Active Library commit |
| [0010](./adr/0010-explicit-logout-clears-session-snapshots.md) | Explicit logout clears session snapshots |
| [0011](./adr/0011-explicit-logout-requires-sign-in-before-playback.md) | Explicit logout requires sign-in before playback |
| [0012](./adr/0012-playback-control-intents-settle-on-audible-state.md) | Playback control intents settle on audible state |
| [0013](./adr/0013-observable-resume-resolution-for-displayed-listening-position.md) | Observable resume resolution for Displayed Listening Position |
| [0014](./adr/0014-remembered-user-sessions-for-sign-in-switching.md) | Remembered User Sessions for sign-in switching |
| [0015](./adr/0015-audiobookshelf-user-identity-owns-local-listening-state.md) | Audiobookshelf User Identity owns local listening state |
| [0016](./adr/0016-cache-first-search-result-sets.md) | Cache-first Search Result Sets |
| [0017](./adr/0017-local-sqlite-read-model-for-large-audiobookshelf-libraries.md) | Local SQLite read model for large libraries (phased cutover) |
| [0018](./adr/0018-accumulated-skip-bursts.md) | Accumulated skip bursts |
| [0019](./adr/0019-shadow-sqlite-concern-modules.md) | Shadow SQLite concern modules with ids-first search reads |
| [0020](./adr/0020-single-user-session-entry-module.md) | Single User Session Entry module crosses the boundary after identity is confirmed |
| [0023](./adr/0023-sqlite-read-model-for-collections.md) | Server-owned Collections use a normalized SQLite read model |
| [0032](./adr/0032-local-episode-bookmarks-and-clips.md) | Episode bookmarks and clips remain local until ABS supports Episode identity |
| [0035](./adr/0035-read-along-clip-selections-produce-ordinary-clip-bookmarks.md) | Read-Along Clip Selections produce ordinary Clip Bookmarks |
| [0036](./adr/0036-clip-text-prefers-the-book-transcript.md) | Clip text prefers the Book Transcript over re-recognition |
| [0037](./adr/0037-ingested-book-transcripts-are-library-assets.md) | Ingested Book Transcripts are library assets, not download assets |
| [0038](./adr/0038-alignment-maps-are-paired-by-enumeration-not-by-name.md) | Alignment Maps are paired by enumeration, not by constructing a filename |
| [0039](./adr/0039-epub-read-along-is-a-second-surface-over-ingested-alignment-maps.md) | EPUB Read-Along is a second Read-Along surface over an ingested Alignment Map |
| [0040](./adr/0040-assistant-actions-live-in-the-app-target-over-an-assistant-catalog.md) | Assistant Actions live in the app target over a session-isolated Assistant Catalog |

| [0043](./adr/0043-pdf-read-along-follows-physical-pages.md) | PDF Read-Along follows physical pages with strict document validation and reader-led seeking |

Note: ADRs are point-in-time records. ADR-0017's phased-cutover details are completed and
superseded in part by ADR-0019; read 0017 for the why, 0019 plus
[shadow-sqlite-architecture.md](./shadow-sqlite-architecture.md) for the current shape.

## Native modules & patches

| Doc | Read it when you need… |
| --- | --- |
| [react-native-audio-pro-changes.md](./react-native-audio-pro-changes.md) | the catalog of local changes to the vendored `react-native-audio-pro` module |
| [react-native-readium-ios.md](./react-native-readium-ios.md) | how `react-native-readium` is wired for iOS (spec repo, Minizip, Nitro 0.35) |
| [react-native-screens-patches.md](./react-native-screens-patches.md) | removed `react-native-screens` patch history + mini-player upgrade regression check |
| [eas-patch-package-cng-builds.md](./eas-patch-package-cng-builds.md) | how `patch-package` native edits survive EAS/CNG builds |

## Agents & tooling

| Doc | Read it when you need… |
| --- | --- |
| [agents/domain.md](./agents/domain.md) | domain guidance for coding agents |
| [agents/issue-tracker.md](./agents/issue-tracker.md) | issue tracker conventions |
| [agents/triage-labels.md](./agents/triage-labels.md) | triage label definitions |
| [argent-screenshot-brief.md](./argent-screenshot-brief.md) | simulator screenshot conventions for QA tooling |
