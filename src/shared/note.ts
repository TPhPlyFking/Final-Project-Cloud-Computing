/** Nguồn của một câu trả lời, phần được lưu trong ghi chú (không lưu nguyên văn đoạn trích). */
export interface NoteSource {
  n: number;
  title: string;
  page: number;
}
export interface NoteInput {
  question: string;
  answer: string;
  sources: NoteSource[];
}
export interface Note extends NoteInput {
  id: string;
  created_at: string;
}
