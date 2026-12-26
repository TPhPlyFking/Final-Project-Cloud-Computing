import { describe, expect, it } from "vitest";
import { GENERIC_QUESTIONS, pickSuggestions } from "../src/web/suggestions";

describe("pickSuggestions", () => {
  it("không có tài liệu nào có câu riêng: dùng câu chung", () => {
    expect(pickSuggestions([])).toEqual([...GENERIC_QUESTIONS]);
    expect(pickSuggestions([[], []])).toEqual([...GENERIC_QUESTIONS]);
  });
  it("một tài liệu: đủ 3 câu của nó", () => expect(pickSuggestions([["a", "b", "c"]])).toEqual(["a", "b", "c"]));
  it("nhiều tài liệu: xoay vòng để tài liệu nào cũng có câu", () => {
    expect(pickSuggestions([["a1", "a2", "a3"], ["b1", "b2"]])).toEqual(["a1", "b1", "a2"]);
  });
  it("thiếu câu hoặc trùng câu thì bù bằng câu chung", () => {
    expect(pickSuggestions([["a"], ["a"]])).toEqual(["a", GENERIC_QUESTIONS[0], GENERIC_QUESTIONS[1]]);
  });
});
