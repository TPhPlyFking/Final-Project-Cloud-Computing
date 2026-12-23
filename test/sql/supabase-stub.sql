-- Giả lập tối thiểu những gì Supabase có sẵn, CHỈ dùng cho test với PGlite.
create schema if not exists extensions;
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;
create table auth.users (id uuid primary key);
-- Supabase đọc auth.uid() từ JWT; ở đây đọc từ biến phiên request.jwt.claim.sub.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema public, extensions, auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
