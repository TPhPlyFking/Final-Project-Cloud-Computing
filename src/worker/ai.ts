// Gọi Workers AI: sinh embedding (bge-m3) và sinh câu trả lời (LLM).
import type { AiBinding } from "./config";
import { AppError } from "./errors";
import { TransientError, withRetry, withTimeout } from "../shared/retry";

/** bge-m3 trả vector 1024 chiều (theo model card BAAI/bge-m3); kiểm tra lúc chạy. */
export const EMBEDDING_DIMENSIONS = 1024;
export const EMBED_TIMEOUT_MS = 20_000;
export const LLM_TIMEOUT_MS = 30_000;

const AI_DOWN = "Dịch vụ AI đang lỗi hoặc đã hết hạn mức miễn phí hôm nay. Tài liệu đã tải vẫn xem và xóa được; vui lòng thử lại sau.";

export function requireAi(ai: AiBinding | undefined): AiBinding {
  if (!ai) throw new AppError(503, "AI_UNAVAILABLE", AI_DOWN);
  return ai;
}

/**
 * Sinh embedding cho CẢ LÔ trong một lời gọi. Sinh embedding không thay đổi dữ liệu
 * (idempotent) nên được gửi lại tối đa 3 lần (chờ 0,5 s rồi 1 s).
 */
export async function embedTexts(ai: AiBinding | undefined, model: string, texts: string[]): Promise<number[][]> {
  const binding = requireAi(ai);
  if (texts.length === 0) return [];
  let output: unknown;
  try {
    output = await withRetry(async () => {
      try {
        return await withTimeout(binding.run(model, { text: texts }), EMBED_TIMEOUT_MS, "embedding");
      } catch (err) {
        if (err instanceof TransientError) throw err;
        // Lỗi từ Workers AI (quá tải, hết hạn mức, mạng...) không phân loại chắc được -> coi là tạm thời.
        throw new TransientError(err instanceof Error ? err.message : "AI error");
      }
    });
  } catch {
    throw new AppError(503, "AI_UNAVAILABLE", AI_DOWN);
  }
  const data = (output as { data?: unknown } | null)?.data;
  if (
    !Array.isArray(data) ||
    data.length !== texts.length ||
    !data.every((v) => Array.isArray(v) && v.length === EMBEDDING_DIMENSIONS && v.every((x) => typeof x === "number"))
  ) {
    throw new AppError(502, "AI_UNAVAILABLE", "Dịch vụ AI trả kết quả không hợp lệ. Vui lòng thử lại.");
  }
  return data as number[][];
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Sinh câu trả lời. KHÔNG tự gửi lại: tốn neuron và không cần thiết (người dùng có thể hỏi lại). */
export async function generateText(
  ai: AiBinding | undefined,
  model: string,
  messages: ChatMessage[],
  maxTokens: number,
): Promise<string> {
  const binding = requireAi(ai);
  let output: unknown;
  try {
    output = await withTimeout(
      binding.run(model, { messages, max_tokens: maxTokens, temperature: 0.2 }),
      LLM_TIMEOUT_MS,
      "llm",
    );
  } catch {
    throw new AppError(503, "AI_UNAVAILABLE", AI_DOWN);
  }
  const text = extractGeneratedText(output);
  if (!text) throw new AppError(502, "AI_UNAVAILABLE", "Dịch vụ AI không trả lời được. Vui lòng thử lại.");
  return text;
}

/**
 * Lấy chữ từ kết quả LLM. Workers AI có 2 dạng (theo trang model):
 * - `{ response: string }` (ví dụ Llama 4 Scout)
 * - kiểu OpenAI `{ choices: [{ message: { content } }] }` (ví dụ GLM 4.7 Flash, Gemma SEA-LION)
 * Hỗ trợ cả hai để đổi `LLM_MODEL` mà không phải sửa code.
 */
export function extractGeneratedText(output: unknown): string | null {
  if (typeof output !== "object" || output === null) return null;
  const o = output as { response?: unknown; choices?: unknown };
  if (typeof o.response === "string" && o.response.trim()) return o.response.trim();
  if (Array.isArray(o.choices)) {
    const content = (o.choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content;
    if (typeof content === "string" && content.trim()) return content.trim();
  }
  return null;
}
