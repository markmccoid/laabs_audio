import type { LibraryItemSummary } from "@/api/library-items-api";
import type { UserBookProgress } from "@/api/me-api";
import { useImportedBookCoverMenuItems } from "@/components/imported/imported-book-cover-menu-items";
import { isImportedAudiobookId } from "@/imported/imported-audiobook-identity";
import { Link } from "expo-router";
import type { ReactElement } from "react";
import { toCoverMenuItems, type CoverMenuItem } from "./cover-menu-items";
import { useShelfBookCardMenuActions } from "./shelf-book-card-menu-shared";

type ShelfBookCoverLinkProps = {
  book: LibraryItemSummary;
  isFavorite: boolean;
  progress?: UserBookProgress;
  /** False until Home has settled after startup; the menu's hooks are skipped until then. */
  renderMenu: boolean;
  /** The pressable cover. Receives the Link's onPress via asChild. */
  children: ReactElement;
};

const coverHref = (libraryItemId: string) => ({
  pathname: "/(tabs)/(home)/[libraryItemId]" as const,
  params: { libraryItemId },
});

const renderMenuItem = (item: CoverMenuItem) =>
  item.submenu ? (
    <Link.Menu key={item.key} title={item.label} icon={item.icon}>
      {item.submenu.map(renderMenuItem)}
    </Link.Menu>
  ) : (
    <Link.MenuAction
      key={item.key}
      icon={item.icon}
      disabled={item.disabled}
      destructive={item.destructive}
      onPress={item.onPress}
    >
      {item.label}
    </Link.MenuAction>
  );

// The long-press menu is UIKit's native context menu (UIContextMenuInteraction via Link.Menu).
// UIKit decides tap vs. long press, so a long press never also navigates; it lifts the cover
// and plays the system haptic as the menu opens. Tap still zooms into book detail.
const CoverLinkWithMenu = ({
  book,
  items,
  children,
}: {
  book: LibraryItemSummary;
  items: readonly CoverMenuItem[];
  children: ReactElement;
}) => (
  <Link href={coverHref(book.id)} asChild>
    <Link.Trigger withAppleZoom>{children}</Link.Trigger>
    <Link.Menu title={book.title}>{items.map(renderMenuItem)}</Link.Menu>
  </Link>
);

const LibraryBookCoverLink = ({
  book,
  isFavorite,
  progress,
  children,
}: Omit<ShelfBookCoverLinkProps, "renderMenu">) => {
  const { resolvedActions } = useShelfBookCardMenuActions({ book, isFavorite, progress });
  return (
    <CoverLinkWithMenu book={book} items={toCoverMenuItems(resolvedActions)}>
      {children}
    </CoverLinkWithMenu>
  );
};

const ImportedBookCoverLink = ({
  book,
  progress,
  children,
}: Omit<ShelfBookCoverLinkProps, "renderMenu" | "isFavorite">) => {
  const items = useImportedBookCoverMenuItems(book, progress);
  return (
    <CoverLinkWithMenu book={book} items={items}>
      {children}
    </CoverLinkWithMenu>
  );
};

export const ShelfBookCoverLink = ({ renderMenu, ...props }: ShelfBookCoverLinkProps) => {
  if (!renderMenu) {
    return (
      <Link href={coverHref(props.book.id)} asChild>
        <Link.AppleZoom>{props.children}</Link.AppleZoom>
      </Link>
    );
  }

  return isImportedAudiobookId(props.book.id) ? (
    <ImportedBookCoverLink book={props.book} progress={props.progress}>
      {props.children}
    </ImportedBookCoverLink>
  ) : (
    <LibraryBookCoverLink {...props} />
  );
};
