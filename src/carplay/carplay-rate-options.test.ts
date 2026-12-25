import {
	buildCarPlayRateOptions,
	formatCarPlayRateLabel,
} from "./carplay-rate-options";

describe("CarPlay rate options", () => {
	it("offers 1x to 2.25x in steps of 0.25", () => {
		expect(
			buildCarPlayRateOptions({
				currentRate: 1.25,
				minimumRate: 0.5,
				maximumRate: 4,
			}),
		).toEqual([
			{ value: 1, label: "1x", isCurrent: false, isPreset: true },
			{ value: 1.25, label: "1.25x", isCurrent: true, isPreset: true },
			{ value: 1.5, label: "1.5x", isCurrent: false, isPreset: true },
			{ value: 1.75, label: "1.75x", isCurrent: false, isPreset: true },
			{ value: 2, label: "2x", isCurrent: false, isPreset: true },
			{ value: 2.25, label: "2.25x", isCurrent: false, isPreset: true },
		]);
	});

	it("shows a custom rate from the phone without offering it", () => {
		const options = buildCarPlayRateOptions({
			currentRate: 1.2,
			minimumRate: 0.5,
			maximumRate: 4,
		});

		expect(options.find((option) => option.isCurrent)).toEqual({
			value: 1.2,
			label: "1.2x",
			isCurrent: true,
			isPreset: false,
		});
	});

	it("honors the configured playback-rate range", () => {
		const options = buildCarPlayRateOptions({
			currentRate: 1.5,
			minimumRate: 1.3,
			maximumRate: 1.8,
		});

		expect(options.map((option) => option.value)).toEqual([1.5, 1.75]);
	});

	it.each([
		[1, "1x"],
		[1.2, "1.2x"],
		[1.25, "1.25x"],
		[1.5, "1.5x"],
		[1.05, "1.05x"],
		[0.1 + 0.2 + 1, "1.3x"],
		[2, "2x"],
	])("formats %s as %s", (rate, label) => {
		expect(formatCarPlayRateLabel(rate)).toBe(label);
	});
});
