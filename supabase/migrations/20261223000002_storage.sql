-- Lưu file gốc trong Supabase Storage.
-- Bucket riêng tư "documents"; đường dẫn: <user_id>/<document_id>/original.<pdf|txt|md>
-- Viết theo tài liệu Supabase (Storage > Buckets > Creating buckets, Storage > Access control):
-- - Storage từ chối mọi thao tác cho tới khi có policy trên storage.objects cho phép.
-- - Thư mục đầu tiên của đường dẫn phải là user id (claim `sub` trong JWT).
-- Giới hạn dung lượng / loại file của bucket: đặt trên Dashboard (xem VIECCUAMINH.md);
-- app vẫn tự kiểm tra 10 MB và đuôi PDF/TXT/MD ở trình duyệt.

insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do update set public = false;

create policy documents_storage_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy documents_storage_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy documents_storage_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'))
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));

create policy documents_storage_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub'));
