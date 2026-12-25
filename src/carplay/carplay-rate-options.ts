export const CARPLAY_RATES = [1, 1.25, 1.5, 1.75, 2, 2.25] as const;

export type CarPlayRateOption = {
	value: number;
	label: string;
	isCurrent: boolean;
	isPreset: boolean;
};

const ratesMatch = (left: number, right: number) => Math.abs(left - right) < 0.01;

export const formatCarPlayRateLabel = (rate: number) =>
	`${Number(rate.toFixed(2))}x`;

export const buildCarPlayRateOptions = ({
	currentRate,
	minimumRate,
	maximumRate,
}: {
	currentRate: number;
	minimumRate: number;
	maximumRate: number;
}): CarPlayRateOption[] => {
	const presets = CARPLAY_RATES.filter(
		(rate) => rate >= minimumRate && rate <= maximumRate,
	);
	const currentIsPreset = presets.some((rate) => ratesMatch(rate, currentRate));
	const values = currentIsPreset
		? [...presets]
		: [...presets, currentRate].sort((left, right) => left - right);

	return values.map((value) => ({
		value,
		label: formatCarPlayRateLabel(value),
		isCurrent: ratesMatch(value, currentRate),
		// A custom rate set on the phone shows on the button, but isn't offered as a choice.
		isPreset: presets.some((rate) => ratesMatch(rate, value)),
	}));
};
