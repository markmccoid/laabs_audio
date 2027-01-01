import {
  HOME_BOOK_ACTIONS,
  LIBRARY_BOOK_ACTIONS,
} from "../book-action-types";

describe("book action contracts", () => {
  it("keeps library book actions in the standard order", () => {
    expect(LIBRARY_BOOK_ACTIONS).toEqual([
      "playPause",
      "upNext",
      "bookshelves",
      "viewAuthor",
      "favorite",
      "readUnread",
      "share",
    ]);
  });

  it("keeps home book actions and includes Continue Listening visibility", () => {
    expect(HOME_BOOK_ACTIONS).toEqual([
      "playPause",
      "upNext",
      "bookshelves",
      "viewAuthor",
      "favorite",
      "readUnread",
      "share",
      "continueListeningVisibility",
    ]);
  });
});
