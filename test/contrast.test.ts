// Tương phản chữ/nền theo WCAG 2.x, đọc thẳng từ biến màu trong styles.css (cả sáng và tối).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "../src/web/styles.css"), "utf8").replace(/\/\*[^]*?\*\//g, "");
function tokens(selector: string): Record<string, string> {
  const block = css.split(`${selector} {`)[1]!.split("}")[0]!;
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]));
}
function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: [string, string][] = [
  ...["bg", "panel", "subtle"].flatMap((bg): [string, string][] => [["text", bg], ["muted", bg], ["accent", bg]]),
  ["accent-ink", "accent"], ["accent-ink", "accent-hover"],
  ["error", "error-bg"], ["error", "panel"], ["error", "bg"], ["ok", "ok-bg"], ["mark-ink", "mark"], ["mark-ink", "panel"], ["mark", "mark-ink"],
];

describe.each([["sáng", ":root"], ["tối", ':root[data-theme="dark"]']])("màu chế độ %s", (_name, selector) => {
  const t = tokens(selector);
  it.each(TEXT_PAIRS)("chữ %s trên nền %s đạt AA (4,5:1)", (fg, bg) => {
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });
  it("viền ô nhập và vòng focus đạt 3:1", () => {
    for (const bg of ["panel", "bg"]) {
      expect(contrast(t["field-line"]!, t[bg]!)).toBeGreaterThanOrEqual(3);
      expect(contrast(t.accent!, t[bg]!)).toBeGreaterThanOrEqual(3);
    }
  });
  it("không dùng tông tím (sắc độ 250–330)", () => {
    for (const [name, hex] of Object.entries(t)) {
      const [r, g, b] = rgb(hex) as [number, number, number];
      const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      if (d < 0.05) continue;
      const hue = (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
      expect((hue + 360) % 360 > 250 && (hue + 360) % 360 < 330, name).toBe(false);
    }
  });
});

it("mọi màu nằm trong biến: ngoài hai khối màu không còn mã màu nào", () => {
  const rest = css.replace(/:root(\[data-theme="dark"\])? \{[^}]*color-scheme[^}]*\}/g, "");
  expect(rest.match(/#[0-9a-f]{3,8}\b(?!-)|rgba?\(|hsla?\(/gi)).toBeNull();
});
