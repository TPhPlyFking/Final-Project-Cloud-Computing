// Workers AI giả: embedding dạng "túi từ" 1024 chiều (câu giống nhau -> vector gần nhau), LLM trả lời theo kịch bản.
import { vi } from "vitest";
import type { AiBinding } from "../src/worker/config";

export function fakeEmbedding(text: string): number[] {
  const v = new Array<number>(1024).fill(0);
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)) {
    let h = 2166136261;
    for (const ch of word) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
    v[h % 1024]! += 1;
  }
  return v;
}

export interface FakeAi extends AiBinding {
  run: ReturnType<typeof vi.fn<AiBinding["run"]>>;
  /** Số lần kế tiếp lời gọi embedding ném lỗi. */
  failEmbeddings: number;
  /** Chuỗi: [n] được đổi thành nhãn của đoạn thứ n trong prompt (LLM trích đúng). Hàm: trả nguyên văn. */
  llmReply: string | ((prompt: string) => string);
  llmFail: boolean;
  embedCalls: number;
  llmCalls: number;
  lastLlmMessages: { role: string; content: string }[];
}

/** Nhãn đứng đầu từng đoạn trong prompt: "[nhãn] (tên file, trang n)". */
export const labelsIn = (prompt: string): string[] => [...prompt.matchAll(/^\[([^\]]+)\] \(.+, trang \d+\)$/gm)].map((m) => m[1]!);

export function makeFakeAi(): FakeAi {
  const ai: FakeAi = {
    failEmbeddings: 0,
    llmReply: "Câu trả lời [1].",
    llmFail: false,
    embedCalls: 0,
    llmCalls: 0,
    lastLlmMessages: [],
    run: vi.fn<AiBinding["run"]>(async (model, inputs) => {
      if (model.includes("bge-m3")) {
        ai.embedCalls++;
        if (ai.failEmbeddings > 0) {
          ai.failEmbeddings--;
          throw new Error("AiError: 3040: Capacity temporarily exceeded");
        }
        const text = inputs.text as string[];
        return { shape: [text.length, 1024], data: text.map(fakeEmbedding), pooling: "cls" };
      }
      ai.llmCalls++;
      if (ai.llmFail) throw new Error("AiError: daily free allocation exceeded");
      const messages = inputs.messages as { role: string; content: string }[];
      ai.lastLlmMessages = messages;
      const prompt = messages.map((m) => m.content).join("\n");
      if (typeof ai.llmReply === "function") return { response: ai.llmReply(prompt) };
      const labels = labelsIn(prompt);
      return { response: ai.llmReply.replace(/\[(\d+)\]/g, (whole, n: string) => (labels[Number(n) - 1] ? `[${labels[Number(n) - 1]}]` : whole)) };
    }),
  };
  return ai;
}
