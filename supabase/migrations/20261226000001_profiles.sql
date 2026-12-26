-- Hồ sơ người dùng: 1 hàng cho mỗi tài khoản, chỉ chủ tài khoản xem và sửa được.
-- Trigger tạo hồ sơ từ metadata khi đăng ký. Tài khoản cũ (chưa có hồ sơ) tự bổ sung qua app.

create table public.profiles (
  id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  full_name    text not null check (char_length(btrim(full_name)) >= 1 and char_length(full_name) <= 100),
  birth_date   date not null check (birth_date >= date '1900-01-01' and birth_date <= current_date),
  organization text not null check (char_length(btrim(organization)) >= 1 and char_length(organization) <= 150),
  phone        text check (phone ~ '^\+?[0-9]{9,15}$'),
  consented_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Quyền tường minh: không dựa vào "Automatically expose new tables" của project (đang tắt).
-- Chỉ cấp cột người dùng được nhập; consented_at, created_at, updated_at do database đặt.
-- Không cấp DELETE: hồ sơ bị xóa theo tài khoản.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant insert (full_name, birth_date, organization, phone) on table public.profiles to authenticated;
grant update (full_name, birth_date, organization, phone) on table public.profiles to authenticated;

-- --------------------------------------------------------------- updated_at
create function public.set_profile_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.set_profile_updated_at() from public, anon, authenticated;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_profile_updated_at();

-- ------------------------------------------------- Tạo hồ sơ lúc đăng ký
-- SECURITY DEFINER: lúc đăng ký chưa có auth.uid() nên RLS sẽ chặn nếu chạy bằng quyền người gọi.
-- Metadata do trình duyệt gửi nên không đáng tin: thiếu, sai định dạng hoặc chưa đồng ý thì BỎ QUA hồ sơ
-- (người dùng bổ sung sau), tuyệt đối không ném lỗi vì trigger lỗi sẽ chặn luôn việc đăng ký.
create function public.create_profile_for_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  begin
    if meta ->> 'profile_consent' = 'true' then
      insert into public.profiles (id, full_name, birth_date, organization, phone)
      values (
        new.id,
        btrim(meta ->> 'full_name'),
        (meta ->> 'birth_date')::date,
        btrim(meta ->> 'organization'),
        nullif(btrim(meta ->> 'phone'), '')
      )
      on conflict (id) do nothing;
    end if;
  exception when others then
    -- Chỉ ghi mã lỗi, không ghi dữ liệu cá nhân vào log.
    raise warning 'create_profile_for_new_user: bỏ qua hồ sơ (SQLSTATE %)', sqlstate;
  end;
  return new;
end;
$$;
revoke execute on function public.create_profile_for_new_user() from public, anon, authenticated;
create trigger on_auth_user_created_profile after insert on auth.users
  for each row execute function public.create_profile_for_new_user();
