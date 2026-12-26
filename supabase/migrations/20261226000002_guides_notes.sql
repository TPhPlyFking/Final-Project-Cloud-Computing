-- Tóm tắt + câu hỏi gợi ý của từng tài liệu (document_guides) và ghi chú của người dùng (notes).

-- ---------------------------------------------------------- document_guides
-- Một hàng cho mỗi tài liệu. Worker chèn hàng 'pending' TRƯỚC khi gọi LLM: khóa chính bảo đảm
-- mỗi tài liệu chỉ gọi LLM đúng một lần, kể cả khi hai yêu cầu đến cùng lúc.
create table public.document_guides (
  document_id uuid primary key references public.documents (id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  summary     text check (char_length(summary) between 1 and 1500),
  questions   text[] not null default '{}'
              check (cardinality(questions) <= 3 and char_length(array_to_string(questions, '')) <= 900),
  created_at  timestamptz not null default now(),
  constraint document_guides_ready_has_content
    check (status <> 'ready' or (summary is not null and cardinality(questions) >= 1))
);

alter table public.document_guides enable row level security;

-- Thuộc về người sở hữu tài liệu cha, giống bảng chunks.
create policy document_guides_select_own on public.document_guides
  for select to authenticated using (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));
create policy document_guides_insert_own on public.document_guides
  for insert to authenticated with check (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));
create policy document_guides_update_own on public.document_guides
  for update to authenticated
  using (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())))
  with check (exists (
    select 1 from public.documents d where d.id = document_id and d.owner_id = (select auth.uid())));

-- Không cấp DELETE: tóm tắt bị xóa theo tài liệu.
revoke all on table public.document_guides from anon, authenticated;
grant select on table public.document_guides to authenticated;
grant insert (document_id) on table public.document_guides to authenticated;
grant update (status, summary, questions) on table public.document_guides to authenticated;

-- -------------------------------------------------------------------- notes
-- sources chỉ lưu số trích dẫn, tên file và trang; ghi chú vẫn đọc được sau khi tài liệu bị xóa.
create table public.notes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  question   text not null check (char_length(question) between 1 and 500),
  answer     text not null check (char_length(answer) between 1 and 8000),
  sources    jsonb not null default '[]'::jsonb
             check (jsonb_typeof(sources) = 'array' and char_length(sources::text) <= 8000),
  created_at timestamptz not null default now()
);
create index notes_owner_created_idx on public.notes (owner_id, created_at desc);

alter table public.notes enable row level security;

create policy notes_select_own on public.notes
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy notes_insert_own on public.notes
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy notes_delete_own on public.notes
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Ghi chú chỉ thêm và xóa, không sửa. owner_id và created_at do database đặt.
revoke all on table public.notes from anon, authenticated;
grant select, delete on table public.notes to authenticated;
grant insert (question, answer, sources) on table public.notes to authenticated;
