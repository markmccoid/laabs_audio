import { bookRatingStars } from "./book-rating-scale";

describe("bookRatingStars", () => {
  it("reads 5-star values as stars", () => {
    expect(bookRatingStars({ value: 4, scale: "5-star", updatedAt: 1 })).toBe(4);
  });

  it("treats unrated and cleared ratings as null", () => {
    expect(bookRatingStars(null)).toBeNull();
    expect(bookRatingStars({ value: null, scale: "5-star", updatedAt: 1 })).toBeNull();
    expect(bookRatingStars({ value: 0, scale: "5-star", updatedAt: 1 })).toBeNull();
  });

  it("halves 10-star values, rounding up", () => {
    expect(bookRatingStars({ value: 7, scale: "10-star", updatedAt: 1 })).toBe(4);
    expect(bookRatingStars({ value: 10, scale: "10-star", updatedAt: 1 })).toBe(5);
    expect(bookRatingStars({ value: 1, scale: "10-star", updatedAt: 1 })).toBe(1);
  });

  it("rounds half stars up and halves unlabelled values above 5", () => {
    expect(bookRatingStars({ value: 3.5, scale: "5-star-half", updatedAt: 1 })).toBe(4);
    expect(bookRatingStars({ value: 8, updatedAt: 1 })).toBe(4);
    expect(bookRatingStars({ value: 3, updatedAt: 1 })).toBe(3);
  });
});
