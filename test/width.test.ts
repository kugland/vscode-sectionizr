import { describe, expect, it } from "vitest";
import { displayWidth } from "../src/width";

describe("displayWidth", () => {
  it("counts ASCII one column per character", () => {
    expect(displayWidth("")).toBe(0);
    expect(displayWidth("Database Helpers")).toBe(16);
  });

  it("counts CJK ideographs, kana, and hangul as two columns", () => {
    expect(displayWidth("漢字")).toBe(4);
    expect(displayWidth("ひらがな")).toBe(8);
    expect(displayWidth("カタカナ")).toBe(8);
    expect(displayWidth("한국어")).toBe(6);
    expect(displayWidth("、。")).toBe(4); // CJK punctuation
  });

  it("counts fullwidth forms as two columns and halfwidth forms as one", () => {
    expect(displayWidth("ＡＢＣ")).toBe(6); // fullwidth ASCII, FF01-FF5E
    expect(displayWidth("￥")).toBe(2); // fullwidth symbol variant, FFE0-FFE6
    expect(displayWidth("ｱｲｳ")).toBe(3); // halfwidth katakana
  });

  it("mixes narrow and wide characters", () => {
    expect(displayWidth("DB 漢字 helpers")).toBe(15);
  });

  it("counts a base character plus non-spacing marks as the width of the base", () => {
    expect(displayWidth("Café")).toBe(4); // e + combining acute
    expect(displayWidth("ệ")).toBe(1); // Vietnamese ệ, decomposed
    expect(displayWidth("à́̂̃̄")).toBe(1); // stacked marks
    expect(displayWidth("שָׁ")).toBe(1); // Hebrew shin + qamats + shin dot
    expect(displayWidth("กิ")).toBe(1); // Thai ko kai + sara i
    expect(displayWidth("が")).toBe(2); // か + combining dakuten
    expect(displayWidth("漢́")).toBe(2); // ideograph + combining acute
  });

  it("counts emoji as two columns, including multi-code-point sequences", () => {
    expect(displayWidth("🚀")).toBe(2);
    expect(displayWidth("👨‍👩‍👧")).toBe(2); // ZWJ family
    expect(displayWidth("🇧🇷")).toBe(2); // regional-indicator flag
    expect(displayWidth("👍🏽")).toBe(2); // skin-tone modifier
  });
});
