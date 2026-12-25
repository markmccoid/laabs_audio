# Authentication and Library Selection

This document describes what a user should experience when signing in, returning to the app, choosing a Library, and switching Libraries.

## Key Ideas

LAABS Audio connects to an Audiobookshelf Server. A signed-in user has a User Session. That User Session may have zero, one, or many Libraries.

Only one Library is active at a time. The Active Library is the Library used for Home, Search, shelves, and audiobook browsing.

Changing Libraries is a visible transition:

1. The user chooses a Library.
2. The app shows immediate feedback that the Library was chosen.
3. The app prepares the Library for browsing.
4. Home opens with a blocking loading state until the chosen Library is ready.

## App States

| User state | What the user can do |
| --- | --- |
| App is restoring saved state | Wait for startup to finish. |
| No sign-in and no downloads | Sign in before using the app. |
| No sign-in, but downloads exist | Listen to downloaded audiobooks and sign in when needed. |
| Previous session needs sign-in, but downloads exist | Keep using session downloads and sign in again before server browsing. |
| Signed in, no Library selected | Choose a Library before Home, Search, and server browsing work. |
| Signed in with an Active Library | Use Home, Search, streaming, sync, shelves, and server browsing. |
| Library is loading | Wait on the blocking loading state; browsing controls stay unavailable until loading finishes. |
| Library loading failed | Retry the selected Library or cancel back to the previous safe state. |

## First Sign-In

When the user signs in for the first time:

- If the Audiobookshelf Server returns no Libraries, the app explains that no Libraries are available.
- If the server returns one Library, the app can choose it automatically.
- If the server returns multiple Libraries, the app asks the user to choose one.

The user should not see normal server browsing until a Library has been chosen and prepared.

## Returning to the App

When the app starts:

- If the user has a remembered User Session and Active Library, the app opens into normal server browsing.
- If the user has a remembered User Session but no Active Library, the app asks them to choose a Library.
- If the user is not signed in but has downloaded audiobooks, the app still opens downloaded content.
- If there is no User Session and no downloaded content, the app requires sign-in.

## Switching Libraries from Home

From Home, the user can open the menu and choose another Library.

Expected flow:

1. The user chooses a Library from the Home menu.
2. The app shows a blocking loading screen.
3. The previous Library remains valid until the new Library is ready.
4. The new Library becomes active.
5. Home shows the new Library.

## Sign-Ins: Switching Sign-In and Library

Settings > Sign-Ins shows every remembered sign-in, and which one is active. Libraries are shown inside the sign-in they belong to, never in a separate sheet.

- Choosing a Library of the active sign-in opens that Library and goes to Home.
- Choosing a Library of another sign-in switches to that sign-in and opens the Library, in one step. Looking at another sign-in's Libraries does not switch to it.
- Switching to a sign-in without choosing a Library reopens the Library it was last on.
- After adding a sign-in with several Libraries, the user picks one in Sign-Ins. A single Library opens by itself.
- Changing a sign-in's name, color, or password stays on the Sign-Ins screens. A new password is checked with the server before it is saved.
- If a switch cannot finish, the sign-in that was active stays active.
- Signing out also signs out other sign-ins of the same Audiobookshelf user, and the confirmation names them.

A user who leaves Sign-Ins without choosing a Library sees "No Library Selected" on Home, with a button back to Sign-Ins. The Library sheet is still used from a book page, and by Home's sign-in switcher when a sign-in has no last Library.

## If Loading Fails

If the chosen Library cannot be prepared:

- Retry attempts to load the same chosen Library again.
- Cancel keeps the previous Active Library if one exists.
- If no previous Active Library exists, Cancel returns to Library Selection.

The app should not leave the user on a half-loaded Home screen.

## Downloaded Content

Downloaded audiobooks remain available even when the user is not fully signed in. In downloaded-only experiences, server browsing, Library Selection, search, streaming, and sync are not available until the User Session is restored.
