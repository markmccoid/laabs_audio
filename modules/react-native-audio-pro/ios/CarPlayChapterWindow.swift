import Foundation

/// Which chapters the car's list shows. CarPlay opens every list at the top and drops the rows past its
/// limit, so the list starts just before the current chapter. "Earlier" and "Later" rows, which count
/// towards the limit, lead to the rest.
enum CarPlayChapterWindow {
	/// A start above 0 puts the "Earlier" row first, so the current chapter is never below the third row.
	static func openingStart(current: Int?) -> Int {
		guard let current, current > 2 else { return 0 }
		return current - 1
	}

	static func earlierStart(before start: Int, limit: Int) -> Int {
		let step = limit > 0 ? min(10, max(1, limit - 2)) : 10
		let newStart = start - step
		// Starting at 1 would swap one chapter for a row that only brings it back.
		return newStart > 1 ? newStart : 0
	}

	static func range(count: Int, start: Int, limit: Int) -> Range<Int> {
		let first = min(max(0, start), count)
		guard limit > 0 else { return first..<count }
		var rows = first > 0 ? limit - 1 : limit
		if count - first > rows { rows -= 1 }
		return first..<min(count, first + max(1, rows))
	}
}
