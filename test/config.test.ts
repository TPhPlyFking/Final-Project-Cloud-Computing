// Cấu hình trong wrangler.jsonc phải khớp với những gì code thật sự dùng.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chunkText } from "../src/worker/chunk";
import { readModelConfig } from "../src/worker/config";
import { makeEnv } from "./helpers";

type Vars = Record<string, string>;
const source = readFileSync(join(__dirname, "../wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
const wrangler = JSON.parse(source) as { vars: Vars; env: { offline: { vars: Vars } } };

describe("cấu hình", () => {
  it("cắt đoạn chỉ có min, max, overlap (không có biến thừa CHUNK_SIZE)", () => {
    expect(readModelConfig(makeEnv()).chunk).toEqual({ min: 800, max: 1000, overlap: 150 });
    expect(Object.keys(wrangler.vars)).not.toContain("CHUNK_SIZE");
  });

  it("mọi biến CHUNK_* trong wrangler.jsonc đều làm thay đổi kết quả cắt đoạn", () => {
    const text = Array.from({ length: 900 }, (_, i) => `từ${i}`).join(" ");
    const cut = (vars: Vars) => chunkText(text, readModelConfig({ ...makeEnv(), ...vars }).chunk);
    const base = cut(wrangler.vars);
    for (const name of Object.keys(wrangler.vars).filter((k) => k.startsWith("CHUNK_"))) {
      const changed = String(Math.round(Number(wrangler.vars[name]) / 3));
      expect(cut({ ...wrangler.vars, [name]: changed }), name).not.toEqual(base);
    }
  });

  it("env.offline lặp lại đúng các biến ở phần gốc", () => {
    expect(wrangler.env.offline.vars).toEqual(wrangler.vars);
  });
});
