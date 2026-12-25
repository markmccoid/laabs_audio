import { getSessionBaseColor, getUnusedSessionColor, SESSION_COLOR_PALETTE } from "../session-color";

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
