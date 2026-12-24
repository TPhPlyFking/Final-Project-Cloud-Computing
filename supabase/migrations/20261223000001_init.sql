-- Mini Notebook: bảng tài liệu, đoạn văn (chunk) có embedding, RLS và hàm tìm kiếm.
-- Embedding: @cf/baai/bge-m3 -> 1024 chiều.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------- documents
create table public.documents (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 200),
  file_type  text not null check (file_type in ('pdf', 'txt', 'md')),
  status     text not null default 'processing' check (status in ('processing', 'ready', 'error')),
  created_at timestamptz not null default now()
);
create index documents_owner_created_idx on public.documents (owner_id, created_at desc);

-- ------------------------------------------------------------------- chunks
create table public.chunks (
  id          bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  page        integer not null check (page >= 1),
  chunk_index integer not null check (chunk_index >= 0),
  content     text not null check (char_length(content) between 1 and 4000),
  embedding   extensions.vector(1024) not null,
  -- Khóa duy nhất để upsert idempotent: gửi lại cùng một lô không sinh bản ghi trùng.
  constraint chunks_document_page_chunk_key unique (document_id, page, chunk_index)
);
-- Không tạo chỉ mục ANN (HNSW): dữ liệu mỗi người nhỏ và luôn lọc theo tài liệu,
-- quét tuần tự cho kết quả chính xác; khi dữ liệu lớn có thể thêm
-- `create index on public.chunks using hnsw (embedding extensions.vector_cosine_ops);`

-- ---------------------------------------------------------------------- RLS
alter table public.documents enable row level security;
alter table public.chunks enable row level security;

create policy documents_select_own on public.documents
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy documents_insert_own on public.documents
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy documents_update_own on public.documents
  for update to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy documents_delete_own on public.documents
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Chunk thuộc về người sở hữu tài liệu cha.
create policy chunks_select_own on public.chunks
  for select to authenticated using (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));
create policy chunks_insert_own on public.chunks
  for insert to authenticated with check (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));
create policy chunks_update_own on public.chunks
  for update to authenticated
  using (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())))
  with check (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));
create policy chunks_delete_own on public.chunks
  for delete to authenticated using (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));

-- Quyền rõ ràng (theo hướng dẫn "Securing your API" của Supabase): thu hồi mọi quyền mặc định
-- (kể cả TRUNCATE/TRIGGER/REFERENCES; TRUNCATE bỏ qua RLS) rồi chỉ cấp lại đúng 4 quyền cần dùng.
-- Cách này đúng cả khi project bật hay tắt "Automatically expose new tables".
revoke all on table public.documents, public.chunks from anon, authenticated;
grant select, insert, update, delete on table public.documents, public.chunks to authenticated;

-- ---------------------------------------------------------- match_documents
-- SECURITY INVOKER: chạy với quyền người gọi -> RLS vẫn áp dụng, không đọc được chunk của người khác.
-- Lọc theo danh sách tài liệu ngay trong SQL, trả tối đa match_count đoạn có độ tương đồng >= ngưỡng.
create or replace function public.match_documents(
  query_embedding extensions.vector(1024),
  document_ids    uuid[],
  match_threshold double precision default 0.45,
  match_count     integer default 5
)
returns table (
  id          bigint,
  document_id uuid,
  title       text,
  page        integer,
  chunk_index integer,
  content     text,
  similarity  double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id,
    c.document_id,
    d.title,
    c.page,
    c.chunk_index,
    c.content,
    1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.chunks c
  join public.documents d on d.id = c.document_id
  where c.document_id = any (document_ids)
    and 1 - (c.embedding operator(extensions.<=>) query_embedding) >= match_threshold
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(greatest(match_count, 1), 20);
$$;

revoke execute on function public.match_documents(extensions.vector, uuid[], double precision, integer) from public, anon;
grant execute on function public.match_documents(extensions.vector, uuid[], double precision, integer) to authenticated;
