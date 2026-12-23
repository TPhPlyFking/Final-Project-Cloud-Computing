-- Lưu file gốc trong Supabase Storage.
-- Bucket riêng tư "documents"; đường dẫn: <user_id>/<document_id>/original.<pdf|txt|md>
-- storage.objects đã bật RLS sẵn trên Supabase (bảng thuộc supabase_storage_admin nên không ALTER ở đây);
-- các policy dưới đây chỉ cho mỗi người đọc/ghi/xóa trong thư mục mang user id của mình.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  10485760, -- 10 MB, khớp LIMITS.maxFileBytes
  array['application/pdf', 'text/plain', 'text/markdown', 'application/octet-stream']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy documents_storage_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy documents_storage_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy documents_storage_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy documents_storage_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
