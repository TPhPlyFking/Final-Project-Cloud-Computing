// Quy tắc chuyển động: chỉ animate transform/opacity, 150–300 ms, có tôn trọng prefers-reduced-motion.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_TYPING_MS, typingDuration } from "../src/web/typing-time";

const css = readFileSync(join(__dirname, "../src/web/styles.css"), "utf8").replace(/\/\*[^]*?\*\//g, "");
const vars = Object.fromEntries([...css.matchAll(/--(fast|slow): (\d+)ms/g)].map((m) => [m[1]!, Number(m[2])]));

describe("chuyển động trong CSS", () => {
  it("keyframes chỉ đổi transform và opacity", () => {
    const blocks = [...css.matchAll(/@keyframes [\w-]+ \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1]!);
    expect(blocks.length).toBeGreaterThan(4);
    for (const block of blocks) {
      for (const [, prop] of block.matchAll(/([\w-]+)\s*:/g)) expect(["transform", "opacity"]).toContain(prop);
    }
  });
  it("transition chỉ áp cho transform hoặc opacity", () => {
    const values = [...css.matchAll(/transition: ([^;]+);/g)].map((m) => m[1]!).filter((v) => !v.startsWith("none"));
    expect(values.length).toBeGreaterThan(1);
    for (const v of values) expect(v).toMatch(/^(transform|opacity) var\(--(fast|slow)\)/);
  });
  it("thời lượng 150–300 ms, trừ vòng lặp ba chấm chờ và hình trang đăng nhập (design-kit)", () => {
    const times = [...css.matchAll(/animation(?:-duration)?: ([^;]+);/g)].map((m) => m[1]!).filter((v) => !/^(none|dot |d-float |d-twinkle )/.test(v));
    expect(times.length).toBeGreaterThan(5);
    for (const v of times) {
      const ms = Number(/(\d+)ms/.exec(v)?.[1] ?? vars[/var\(--(fast|slow)\)/.exec(v)?.[1] ?? ""]);
      expect(ms, v).toBeGreaterThanOrEqual(150);
      expect(ms, v).toBeLessThanOrEqual(300);
    }
  });
  it("tắt hết khi máy bật giảm chuyển động", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/);
  });
});

it("chữ hiện dần không bao giờ quá 2 giây", () => {
  expect(typingDuration(10)).toBeLessThan(300);
  expect(typingDuration(5000)).toBe(MAX_TYPING_MS);
  expect(MAX_TYPING_MS).toBeLessThanOrEqual(2000);
});
