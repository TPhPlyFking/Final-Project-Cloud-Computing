// Đọc file TXT/MD: UTF-8, hoặc UTF-16 có BOM (Notepad "Unicode").
export function decodeText(bytes: Uint8Array): string {
  let encoding = "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = "utf-16le";
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = "utf-16be";
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    // Mã cũ (TCVN3, VNI, Windows-1258...): báo rõ thay vì nạp chữ rác.
    throw new Error("File không dùng mã UTF-8. Hãy mở file, lưu lại với mã UTF-8 rồi tải lên.");
  }
}
