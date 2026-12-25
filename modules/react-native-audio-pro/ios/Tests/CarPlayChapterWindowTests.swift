import Foundation

@main
struct CarPlayChapterWindowTests {
    static func main() {
        func opened(_ count: Int, _ current: Int?, _ limit: Int) -> Range<Int> {
            CarPlayChapterWindow.range(
                count: count, start: CarPlayChapterWindow.openingStart(current: current), limit: limit)
        }
        precondition(opened(0, nil, 12) == 0..<0)
        precondition(opened(12, 0, 12) == 0..<12, "A list that fits needs no extra rows")
        precondition(opened(100, nil, 12) == 0..<11, "The Later row takes one of the 12")
        precondition(opened(100, 2, 12) == 0..<11, "The third row needs no Earlier row")
        precondition(opened(100, 3, 12) == 2..<12, "Both rows take one")
        precondition(opened(100, 99, 12) == 98..<100, "The last chapter stays near the top")
        precondition(opened(5, 4, 0) == 3..<5, "No usable limit leaves the trimming to CarPlay")

        // The current chapter is always within the first three rows.
        for count in 1...40 {
            for current in 0..<count {
                let range = opened(count, current, 12)
                let row = current - range.lowerBound + (range.lowerBound > 0 ? 1 : 0)
                precondition(range.contains(current) && row <= 2)
            }
        }

        // Every chapter can be reached both ways, with none skipped and no list over the limit.
        for limit in [3, 4, 12, 500] {
            func shown(_ start: Int) -> Range<Int> { CarPlayChapterWindow.range(count: 100, start: start, limit: limit) }
            func rows(_ range: Range<Int>) -> Int {
                range.count + (range.lowerBound > 0 ? 1 : 0) + (range.upperBound < 100 ? 1 : 0)
            }
            var range = shown(CarPlayChapterWindow.openingStart(current: 80))
            while range.lowerBound > 0 {
                let earlier = shown(CarPlayChapterWindow.earlierStart(before: range.lowerBound, limit: limit))
                precondition(earlier.lowerBound < range.lowerBound && earlier.upperBound >= range.lowerBound)
                precondition(rows(earlier) <= limit)
                range = earlier
            }
            while range.upperBound < 100 {
                let later = shown(range.upperBound)
                precondition(later.lowerBound == range.upperBound && !later.isEmpty && rows(later) <= limit)
                range = later
            }
        }
        precondition(CarPlayChapterWindow.earlierStart(before: 11, limit: 12) == 0, "Never starts at 1")
        print("CarPlayChapterWindow tests passed")
    }
}
