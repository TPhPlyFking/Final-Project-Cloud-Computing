import { describe, expect, it } from "vitest";
import { passwordError, passwordStrength } from "../src/web/password";

describe("mật khẩu", () => {
  it("từ 8 ký tự, không quá 72 byte", () => {
    expect(passwordError("")).toMatch(/nhập mật khẩu/);
    expect(passwordError("1234567")).toMatch(/ít nhất 8/);
    expect(passwordError("12345678")).toBeNull();
    expect(passwordError("ố".repeat(30))).toMatch(/quá dài/); // 30 ký tự nhưng 90 byte
  });
  it("độ mạnh tăng theo độ dài và loại ký tự, mật khẩu dễ đoán bị xếp yếu", () => {
    const score = (p: string) => passwordStrength(p).score;
    expect(score("")).toBe(0);
    expect([score("abc"), score("matkhau123"), score("aaaaaaaaaaaa")]).toEqual([1, 1, 1]);
    expect(score("hoasenxanh")).toBeLessThan(score("hoasen72xanh"));
    expect(score("Hoasen-72-xanh")).toBe(4);
  });
});
