import type { LibraryItemSummary } from "@/api/library-items-api";
import type { BookDetailRouteSource } from "@/navigation/book-links";
import { ScrollView } from "react-native";
import { RelatedBookCard } from "../editorial-related-carousels";
import type { EditorialSeriesEntry } from "../folio-hero";
import type { RelatedBooksResult } from "../use-related-books";
import { OpenFolioSection } from "./open-folio-section";
import { PAGE_GUTTER } from "./open-folio-type";

const Covers = ({
  books,
  currentId,
  sourceTab,
}: {
  books: LibraryItemSummary[];
  currentId?: string;
  sourceTab: BookDetailRouteSource;
}) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    style={{ marginHorizontal: -PAGE_GUTTER }}
    contentContainerStyle={{ paddingHorizontal: PAGE_GUTTER, gap: 12 }}
  >
    {books.map((book) => (
      <RelatedBookCard
        key={book.id}
        book={book}
        sourceTab={sourceTab}
        isCurrentBook={book.id === currentId}
      />
    ))}
  </ScrollView>
);

type Props = {
  related: RelatedBooksResult;
  libraryItemId: string | undefined;
  series: EditorialSeriesEntry | null;
  author: string | null;
  sourceTab: BookDetailRouteSource;
  onSeriesPress: (seriesId: string, seriesName: string) => void;
  onAuthorPress: (authorName: string) => void;
};

export const OpenFolioRelated = ({
  related: { seriesBooks, authorBooks, totalAuthorCount },
  libraryItemId,
  series,
  author,
  sourceTab,
  onSeriesPress,
  onAuthorPress,
}: Props) => (
  <>
    {series && seriesBooks.length > 0 ? (
      <OpenFolioSection
        title={series.name}
        action={{
          accessibilityLabel: `See all books in ${series.name}`,
          onPress: () => onSeriesPress(series.id, series.name),
        }}
      >
        <Covers books={seriesBooks} currentId={libraryItemId} sourceTab={sourceTab} />
      </OpenFolioSection>
    ) : null}
    {author && authorBooks.length > 0 ? (
      <OpenFolioSection
        title={`More by ${author}`}
        action={{
          accessibilityLabel: `See all ${totalAuthorCount} books by ${author}`,
          onPress: () => onAuthorPress(author),
        }}
      >
        <Covers books={authorBooks} sourceTab={sourceTab} />
      </OpenFolioSection>
    ) : null}
  </>
);
