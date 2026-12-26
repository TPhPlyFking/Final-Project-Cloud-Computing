import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PARTICLES, SEASONS, SEASON_MONTHS, SUNLIGHT, isChristmas, seasonOf } from "../design-kit/seasons";

const day = (month: number, date = 1, hour = 12) => new Date(2026, month - 1, date, hour);

describe("chọn mùa theo tháng", () => {
  it("đúng mùa cho cả 12 tháng", () => {
    const expected = ["winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter", "winter"];
    expect(expected.map((_, i) => seasonOf(day(i + 1)))).toEqual(expected);
  });
  it("mỗi tháng thuộc đúng một mùa", () => {
    expect(SEASONS.flatMap((s) => SEASON_MONTHS[s]).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
  it("đổi đúng lúc nửa đêm theo giờ của máy", () => {
    expect(seasonOf(new Date(2026, 0, 31, 23, 59, 59))).toBe("winter");
    expect(seasonOf(new Date(2026, 1, 1, 0, 0, 0))).toBe("spring");
  });
  it("Giáng Sinh: từ 15 đến hết 31/12", () => {
    const inside = [day(12, 15, 0), day(12, 24), new Date(2026, 11, 31, 23, 59)];
    const outside = [new Date(2026, 11, 14, 23, 59), new Date(2027, 0, 1, 0, 0), day(11, 20)];
    expect(inside.map(isChristmas)).toEqual([true, true, true]);
    expect(outside.map(isChristmas)).toEqual([false, false, false]);
  });
});

describe("màu của hạt", () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const luminance = (hex: string) => {
    const [r, g, b] = rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const css = readFileSync(join(__dirname, "../src/web/styles.css"), "utf8");
  const light = Object.fromEntries([...css.split(":root {")[1]!.split("}")[0]!.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]));

  it("nền sáng: chữ nằm trên hạt vẫn đạt AA (4,5:1)", () => {
    for (const color of [SUNLIGHT, ...SEASONS.flatMap((s) => PARTICLES[s].light.map((p) => p.color))]) {
      for (const text of ["text", "muted", "accent", "error"]) {
        const ratio = (luminance(color) + 0.05) / (luminance(light[text]!) + 0.05);
        expect(ratio, `${text} trên ${color}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it("không dùng tông tím (sắc độ 250–330)", () => {
    for (const { color } of SEASONS.flatMap((s) => [...PARTICLES[s].light, ...PARTICLES[s].dark])) {
      const [r, g, b] = rgb(color);
      const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      const hue = (((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) + 360) % 360;
      expect(hue > 250 && hue < 330, color).toBe(false);
    }
  });
  it("tuyết và đom đóm chỉ có ở nền tối", () => {
    expect(PARTICLES.winter.light).toEqual([]);
    expect(PARTICLES.summer.light.map((p) => p.shape)).not.toContain("firefly");
    expect(PARTICLES.summer.dark.map((p) => p.shape)).toEqual(["firefly"]);
  });
});
