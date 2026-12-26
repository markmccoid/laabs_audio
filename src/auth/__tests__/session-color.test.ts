import { getRelativeLuminance } from "@/theme/accent-color";
import {
  getSessionBaseColor,
  getSessionTrayColors,
  getUnusedSessionColor,
  SESSION_COLOR_PALETTE,
} from "../session-color";

const contrast = (a: string, b: string) => {
  const [light, dark] = [getRelativeLuminance(a), getRelativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

describe("getUnusedSessionColor", () => {
  it("skips chosen and automatic colors of other sign-ins", () => {
    const automatic = { key: "a", color: null };
    const chosen = {
      key: "b",
      color: SESSION_COLOR_PALETTE.find((color) => color !== getSessionBaseColor(automatic))!,
    };
    const color = getUnusedSessionColor([automatic, chosen]);
    expect(SESSION_COLOR_PALETTE).toContain(color);
    expect(color).not.toBe(getSessionBaseColor(automatic));
    expect(color).not.toBe(chosen.color);
  });

  it("returns null once the palette is used up", () => {
    expect(
      getUnusedSessionColor(SESSION_COLOR_PALETTE.map((color) => ({ key: color, color }))),
    ).toBeNull();
  });
});

describe("getSessionTrayColors", () => {
  const colors = [...SESSION_COLOR_PALETTE, "#FFFFFF", "#000000", "#FFE600", "#808080"];

  it.each(["light", "dark"] as const)("stays readable for any card color in %s", (scheme) => {
    const text = scheme === "dark" ? "#E9F3EC" : "#122017";
    for (const color of colors) {
      const { background, tint, muted } = getSessionTrayColors(color, scheme);
      expect(contrast(tint, background)).toBeGreaterThanOrEqual(3);
      expect(contrast(muted, background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
