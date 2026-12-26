-- Giả lập tối thiểu những gì Supabase có sẵn, CHỈ dùng cho test với PGlite.
create schema if not exists extensions;
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
-- Role mà Supabase Auth dùng để ghi auth.users (không có quyền gì trên bảng của app).
create role supabase_auth_admin nologin;
grant usage on schema auth to supabase_auth_admin;
grant select, insert, update on auth.users to supabase_auth_admin;
-- Supabase đọc auth.uid() từ JWT; ở đây đọc từ biến phiên request.jwt.claim.sub.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
-- auth.jwt(): các claim của JWT (ở đây chỉ có sub).
create function auth.jwt() returns jsonb language sql stable as $$
  select jsonb_build_object('sub', nullif(current_setting('request.jwt.claim.sub', true), ''))
$$;
grant usage on schema public, extensions, auth to anon, authenticated;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
-- Mô phỏng quyền mặc định của project Supabase hiện có (tài liệu "Securing your API"):
-- bảng mới trong public tự được cấp mọi quyền cho anon/authenticated. Migration phải tự thu hồi.
alter default privileges in schema public grant all on tables to anon, authenticated;

-- Storage tối thiểu (cột theo bảng storage.buckets / storage.objects của Supabase).
create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid default auth.uid(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
-- Giống storage.foldername của Supabase: các thư mục cha của đường dẫn.
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;
