# `react-native-screens` patches — catalog

**Current state: no patch.** As of `react-native-screens@4.31.0` (Expo SDK 58) the app runs
the stock library. The last patch was removed on 2026-12-17 (see history below).

> How patches reach an EAS build (CNG / gitignored `ios/`) is documented in
> [`eas-patch-package-cng-builds.md`](./eas-patch-package-cng-builds.md), in case a patch is
> ever needed again.

## Upgrade regression check

Whenever Expo, React Native, Expo Router, or `react-native-screens` is upgraded, check the iOS 26+
`NativeTabs.BottomAccessory` (mini player) on a simulator or device:

1. Play media so the mini player shows as the full-width bar.
2. Open `/main-player` from the bar and close it by **swiping down**, then with the close button.
   Repeat at least twice. Exactly one cover, title, and play/pause control must remain.
3. Scroll Home down until the tab bar minimizes and the mini player becomes the inline pill.
   Repeat step 2 from the pill; it must come back as one pill.
4. Scroll up and down a few times: the bar ↔ pill switch should morph with the tab bar, with no
   flash or overlapping copies.
5. Check the zoom transition grows out of and shrinks back into both the bar and the pill.

Stock `TabsHost` mounts two copies of the accessory (`regular` and `inline`
`TabsBottomAccessoryContent`) and natively toggles `hidden` on the inactive one. In a native view
dump, exactly one `RNSTabsBottomAccessoryContentComponentView` should have `hidden = NO`.

---

## History

### Single-content BottomAccessory path (removed 2026-12-17, on 4.31.0)

**Problem it fixed:** with the stock dual-content path, opening and dismissing `/main-player`
left both copies of the mini player visible (doubled). Seen on 4.25.2 and again on 4.26.2.
**Fix:** patched `src/components/tabs/host/TabsHost.ios.tsx` (the file Metro runs, via the
package's `"react-native": "src/index"` field) to mount one content tree and swap the placement in
JS from `onEnvironmentChange`.
**Why removed:** every regular ↔ inline switch became a JS round trip plus a relayout after
UIKit's animation, so the transition stuttered. On 4.31.0 the stock path was retested (open/close
from bar and pill, swipe-down and button dismiss, tab switches, repeated scroll toggles) with no
duplication, and the switch is smooth again. Upstream changes that likely helped: content views are
toggled with `hidden` instead of `opacity` (react-native-screens #4196) and the accessory is no
longer invalidated on window re-entry (#4155).
**If doubling returns:** look first at react-native-screens PR #5405 (keeps the last regular/inline
environment while UIKit reports `none`) before reinstating a single-tree patch.

### Earlier native patches (removed before 4.31.0)

On 4.25.2 the patch also carried a tab-bar minimize fix (`contentScrollViewForEdge:` BFS in
`RNSTabsScreenViewController.mm`, see `ROLLBACK_ACCESSORY_INLINE.md`) and four stuck-inline fixes
in `RNSTabsBottomAccessory{ComponentView,Helper}.mm` (react-native-screens #4176, fixed upstream by
#4155). Both were dropped in later upgrades. Minimize now depends on the screen's scroll view being
on the `subviews[0]` chain; see the `collapsable={false}` screen roots and
`patches/expo-router+58.0.35.patch`.
