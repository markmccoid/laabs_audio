// Pure color math for cover backgrounds: cluster sampled cover pixels into a few
// swatches, then turn them into theme-safe background colors. No React/native here.

/** OKLab color plus the share of the cover's pixels it represents (0..1). */
export type Swatch = { l: number; a: number; b: number; weight: number };

export type ThemeMode = "light" | "dark";

export type CoverBackgroundPalette = {
  /** Background colors, most prominent first: [primary, secondary, accent, depth]. */
  colors: [string, string, string, string];
  /** One solid, deep color from the cover's main hue. White text stays readable on it in both themes. */
  deep: string;
  /** The cover's own dominant color, untamed — for placeholders behind the image. */
  dominant: string;
  /** True when the cover had no usable color and the fallback hue was used. */
  isNeutral: boolean;
};

// ---------------------------------------------------------------------------
// sRGB <-> OKLab (https://bottosson.github.io/posts/oklab/)

const srgbToLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const linearToSrgb = (v: number) =>
  255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export const rgbToOklab = (r: number, g: number, b: number): [number, number, number] => {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

/** Linear sRGB (unclamped, so callers can test whether a color is in gamut). */
const oklabToLinearRgb = (L: number, a: number, b: number): [number, number, number] => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

const inGamut = ([r, g, b]: [number, number, number]) =>
  [r, g, b].every((v) => v >= -0.0001 && v <= 1.0001);

const toHex = (v: number) =>
  Math.round(Math.min(255, Math.max(0, v)))
    .toString(16)
    .padStart(2, "0");

export const oklabToHex = (L: number, a: number, b: number) => {
  const [r, g, bl] = oklabToLinearRgb(L, a, b);
  return `#${toHex(linearToSrgb(r))}${toHex(linearToSrgb(g))}${toHex(linearToSrgb(bl))}`;
};

/** OKLCH -> hex, lowering chroma until the color fits in sRGB (keeps L and hue). */
export const oklchToHex = (L: number, C: number, h: number) => {
  let chroma = C;
  for (let i = 0; i < 24; i += 1) {
    const a = chroma * Math.cos(h);
    const b = chroma * Math.sin(h);
    if (inGamut(oklabToLinearRgb(L, a, b)) || chroma < 0.001) return oklabToHex(L, a, b);
    chroma *= 0.85;
  }
  return oklabToHex(L, 0, 0);
};

export const hexToOklab = (hex: string): [number, number, number] | null => {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const n = parseInt(match[1], 16);
  return rgbToOklab((n >> 16) & 255, (n >> 8) & 255, n & 255);
};

const chromaOf = (s: Pick<Swatch, "a" | "b">) => Math.hypot(s.a, s.b);
const hueOf = (s: Pick<Swatch, "a" | "b">) => Math.atan2(s.b, s.a);

// ---------------------------------------------------------------------------
// Clustering

const distanceSq = (p: ArrayLike<number>, i: number, c: [number, number, number]) => {
  const dl = p[i] - c[0];
  const da = p[i + 1] - c[1];
  const db = p[i + 2] - c[2];
  // Weight lightness less so a cover's light and dark areas of one hue merge less
  // eagerly than two genuinely different hues.
  return dl * dl * 0.6 + da * da + db * db;
};

/**
 * K-means over flat [r, g, b, ...] pixels in OKLab. Deterministic (farthest-point
 * seeding from the mean) so the same cover always yields the same palette.
 * Returns swatches sorted by weight, largest first; empty clusters are dropped.
 */
export const extractSwatches = (rgb: ArrayLike<number>, k = 6, iterations = 10): Swatch[] => {
  const count = Math.floor(rgb.length / 3);
  if (count === 0) return [];

  const points = new Float64Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const [L, a, b] = rgbToOklab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    points[i * 3] = L;
    points[i * 3 + 1] = a;
    points[i * 3 + 2] = b;
  }

  const mean: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < count; i += 1) {
    mean[0] += points[i * 3] / count;
    mean[1] += points[i * 3 + 1] / count;
    mean[2] += points[i * 3 + 2] / count;
  }

  const centers: [number, number, number][] = [];
  const nearest = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
  let seed: [number, number, number] = mean;
  for (let c = 0; c < Math.min(k, count); c += 1) {
    let best = -1;
    let bestDistance = -1;
    for (let i = 0; i < count; i += 1) {
      nearest[i] = Math.min(nearest[i], distanceSq(points, i * 3, seed));
      if (nearest[i] > bestDistance) {
        bestDistance = nearest[i];
        best = i;
      }
    }
    if (c > 0 && bestDistance <= 1e-6) break; // Fewer distinct colors than k.
    seed = [points[best * 3], points[best * 3 + 1], points[best * 3 + 2]];
    centers.push(seed);
  }

  const assignment = new Int32Array(count);
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    let moved = false;
    for (let i = 0; i < count; i += 1) {
      let best = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let c = 0; c < centers.length; c += 1) {
        const d = distanceSq(points, i * 3, centers[c]);
        if (d < bestDistance) {
          bestDistance = d;
          best = c;
        }
      }
      if (assignment[i] !== best) moved = true;
      assignment[i] = best;
      const sum = sums[best];
      sum[0] += points[i * 3];
      sum[1] += points[i * 3 + 1];
      sum[2] += points[i * 3 + 2];
      sum[3] += 1;
    }
    sums.forEach((sum, c) => {
      if (sum[3] > 0) centers[c] = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]];
    });
    if (!moved && iteration > 0) break;
  }

  const sizes = new Array<number>(centers.length).fill(0);
  for (let i = 0; i < count; i += 1) sizes[assignment[i]] += 1;

  return centers
    .map(([l, a, b], c) => ({ l, a, b, weight: sizes[c] / count }))
    .filter((swatch) => swatch.weight > 0)
    .sort((x, y) => y.weight - x.weight);
};

// ---------------------------------------------------------------------------
// Taming swatches into backgrounds

const MIN_COLORFUL_CHROMA = 0.035;
const NEUTRAL_CHROMA = 0.02;
/** A different hue needs this share of the cover (and of the primary) to be used. */
const MIN_SECONDARY_WEIGHT = 0.12;
const SECONDARY_SHARE_OF_PRIMARY = 0.25;
/** Hue offset (radians) for neighbouring colors when the cover has one main hue. */
const ANALOGOUS_STEP = 0.3;

/** Prominence with a bonus for colorfulness, so a bold red title beats grey paper. */
const score = (s: Swatch) => s.weight * (0.35 + Math.min(chromaOf(s), 0.2) * 5);

type Slot = { lightness: number; maxChroma: number };

// Primary sits at the top of a screen, depth at the bottom behind controls.
const SLOTS: Record<ThemeMode, [Slot, Slot, Slot, Slot]> = {
  light: [
    { lightness: 0.87, maxChroma: 0.11 },
    { lightness: 0.84, maxChroma: 0.1 },
    { lightness: 0.8, maxChroma: 0.1 },
    { lightness: 0.95, maxChroma: 0.04 },
  ],
  dark: [
    { lightness: 0.34, maxChroma: 0.1 },
    { lightness: 0.28, maxChroma: 0.085 },
    { lightness: 0.38, maxChroma: 0.1 },
    { lightness: 0.2, maxChroma: 0.045 },
  ],
};

const DEEP_SLOT: Slot = { lightness: 0.31, maxChroma: 0.075 };

/** Hue distance in radians, 0..π. */
const hueGap = (x: number, y: number) => {
  const d = Math.abs(x - y) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
};

/**
 * Turns cover swatches into four background colors for one theme.
 * Lightness is fixed per slot (so text contrast never depends on the cover);
 * only hue and a capped chroma come from the cover. `fallbackHex` (the app accent)
 * tints covers that are effectively black-and-white.
 */
export const buildBackgroundPalette = (
  swatches: Swatch[],
  mode: ThemeMode,
  fallbackHex: string,
): CoverBackgroundPalette => {
  const slots = SLOTS[mode];
  const fallback = hexToOklab(fallbackHex) ?? [0.6, -0.1, 0.03];
  const fallbackHue = Math.atan2(fallback[2], fallback[1]);
  const dominant = swatches[0]
    ? oklabToHex(swatches[0].l, swatches[0].a, swatches[0].b)
    : oklchToHex(slots[0].lightness, NEUTRAL_CHROMA, fallbackHue);

  const colorful = swatches
    .filter((s) => chromaOf(s) >= MIN_COLORFUL_CHROMA && s.weight >= 0.03)
    .sort((x, y) => score(y) - score(x));

  if (colorful.length === 0) {
    const colors = slots.map((slot, i) =>
      oklchToHex(slot.lightness, NEUTRAL_CHROMA * (i === 3 ? 0.5 : 1), fallbackHue),
    ) as CoverBackgroundPalette["colors"];
    const deep = oklchToHex(DEEP_SLOT.lightness, NEUTRAL_CHROMA, fallbackHue);
    return { colors, deep, dominant, isNeutral: true };
  }

  // A second hue only joins when it is a real part of the cover; a small yellow
  // arrow or blue band must not take over a mostly red background. Otherwise the
  // gradient moves through hues next to the primary (red -> orange / magenta).
  const primary = colorful[0];
  const minWeight = Math.max(MIN_SECONDARY_WEIGHT, primary.weight * SECONDARY_SHARE_OF_PRIMARY);
  const hues: { hue: number; chroma: number }[] = [
    { hue: hueOf(primary), chroma: chromaOf(primary) },
  ];
  for (const candidate of colorful.slice(1)) {
    if (hues.length >= 3) break;
    if (candidate.weight < minWeight) continue;
    if (hues.every((h) => hueGap(h.hue, hueOf(candidate)) > 0.35)) {
      hues.push({ hue: hueOf(candidate), chroma: chromaOf(candidate) });
    }
  }
  const analogous = [ANALOGOUS_STEP, -ANALOGOUS_STEP];
  while (hues.length < 3) {
    hues.push({ hue: hues[0].hue + analogous[hues.length - 1], chroma: hues[0].chroma });
  }

  const colors = [hues[0], hues[1], hues[2], hues[0]].map(({ hue, chroma }, i) => {
    const slot = slots[i];
    return oklchToHex(slot.lightness, Math.min(chroma, slot.maxChroma), hue);
  }) as CoverBackgroundPalette["colors"];

  // A solid color has to read as the cover's main color, so a small detail (a yellow
  // badge on a grey cover) does not get to set it.
  const deepSource = primary.weight >= MIN_SECONDARY_WEIGHT ? primary : swatches[0];
  const deep = oklchToHex(
    DEEP_SLOT.lightness,
    Math.min(chromaOf(deepSource), DEEP_SLOT.maxChroma),
    hueOf(deepSource),
  );

  return { colors, deep, dominant, isNeutral: false };
};

// ---------------------------------------------------------------------------
// Linear background layout, shared by the book page and the sheets opened from it

/** Where primary, secondary and the screen's base color sit, as fractions of the height. */
export const BACKGROUND_STOPS = [0, 0.38, 0.8] as const;
/** The accent glow runs from the top-right corner to this point. */
export const GLOW_END = { x: 0.35, y: 0.45 } as const;
export const GLOW_OPACITY = 0.4;

export const withAlpha = (hex: string, alpha: number) =>
  `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;

/**
 * The linear background as view styles, for surfaces that can only take a style.
 * Sized for a full screen, so a sheet shows the same gradient as the page and it stays
 * put while the sheet is dragged between heights. (Stops past the end of a shorter
 * gradient would not work instead: iOS clamps them to its edge.)
 *
 * `solidTop` keeps that many points at the top in the primary color, without the glow,
 * to continue an opaque title bar.
 */
export const linearBackgroundStyle = (
  { colors: [primary, secondary, accent] }: CoverBackgroundPalette,
  baseColor: string,
  { width, height }: { width: number; height: number },
  solidTop = 0,
) => {
  const [, middle, end] = BACKGROUND_STOPS.map((stop) => Math.round(stop * height));
  const layers = [
    `linear-gradient(180deg, ${primary} ${solidTop}px, ${secondary} ${middle}px, ${baseColor} ${end}px)`,
  ];
  if (solidTop === 0) {
    const glowX = (GLOW_END.x - 1) * width;
    const glowY = GLOW_END.y * height;
    // CSS angles run clockwise from straight up.
    const glowAngle = (Math.atan2(glowX, -glowY) * 180) / Math.PI + 360;
    const glowLength = Math.round(Math.hypot(glowX, glowY));
    layers.unshift(
      `linear-gradient(${glowAngle.toFixed(1)}deg, ${withAlpha(accent, GLOW_OPACITY)} 0px, ${withAlpha(accent, 0)} ${glowLength}px)`,
    );
  }
  return {
    backgroundImage: layers.join(", "),
    backgroundSize: `100% ${Math.round(height)}px`,
    backgroundRepeat: "no-repeat",
  };
};

// ---------------------------------------------------------------------------
// Compact persistence form

/** Rounded tuples keep the MMKV entry small: [[l, a, b, weight], ...]. */
export const serializeSwatches = (swatches: Swatch[]) =>
  JSON.stringify(
    swatches.map((s) => [s.l, s.a, s.b, s.weight].map((v) => Math.round(v * 10000) / 10000)),
  );

export const parseSwatches = (value: string | undefined | null): Swatch[] | null => {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    const swatches = parsed.flatMap((entry) =>
      Array.isArray(entry) && entry.length === 4 && entry.every((v) => typeof v === "number")
        ? [{ l: entry[0], a: entry[1], b: entry[2], weight: entry[3] }]
        : [],
    );
    return swatches.length > 0 ? swatches : null;
  } catch {
    return null;
  }
};
