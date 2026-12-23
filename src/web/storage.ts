// Lưu file gốc lên Supabase Storage bằng phiên đăng nhập của người dùng (RLS theo thư mục user id).
import { CONTENT_TYPES, STORAGE_BUCKET, originalPath } from "../shared/storage-path";
import { supabase } from "./auth";
import type { DocumentItem } from "./types";

async function userId(): Promise<string> {
  const { data } = await supabase().auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error("Bạn cần đăng nhập.");
  return id;
}

/** Tải file gốc lên; upsert để gửi lại an toàn. */
export async function uploadOriginal(doc: DocumentItem, file: File): Promise<void> {
  const path = originalPath(await userId(), doc.id, doc.file_type);
  const { error } = await supabase()
    .storage.from(STORAGE_BUCKET)
    .upload(path, file, { contentType: CONTENT_TYPES[doc.file_type], upsert: true });
  if (error) throw new Error("Không lưu được file gốc.");
}

/** Mở file gốc bằng signed URL có hạn 60 giây. */
export async function openOriginal(doc: DocumentItem): Promise<void> {
  const tab = window.open("about:blank", "_blank");
  try {
    const path = originalPath(await userId(), doc.id, doc.file_type);
    const { data, error } = await supabase().storage.from(STORAGE_BUCKET).createSignedUrl(path, 60);
    if (error || !data) throw new Error("Không có file gốc cho tài liệu này.");
    if (tab) {
      tab.opener = null;
      tab.location.href = data.signedUrl;
    } else {
      window.location.assign(data.signedUrl);
    }
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/** Xóa file gốc (cố gắng hết sức, gọi sau khi đã xóa bản ghi trong database). */
export async function removeOriginal(doc: DocumentItem): Promise<boolean> {
  try {
    const path = originalPath(await userId(), doc.id, doc.file_type);
    const { error } = await supabase().storage.from(STORAGE_BUCKET).remove([path]);
    return !error;
  } catch {
    return false;
  }
}
