-- ============================================================
-- 智能刷题工具 · 进度同步云端初始化（Supabase）
-- 使用方法：Supabase 控制台 → SQL Editor → New query → 粘贴本文件 → Run
-- 只需执行一次。
-- ============================================================

-- 1. 进度表：每行 = 一个同步码的加密进度包
--    code_hash = SHA-256(同步码)，服务器拿不到同步码本身，无法解密 payload
create table if not exists public.progress_vault (
  code_hash   text primary key,
  payload     text not null,
  updated_at  timestamptz not null default now()
);

-- 2. 行级安全：默认拒绝一切直接访问（anon Key 也读不到表）
alter table public.progress_vault enable row level security;
revoke all on table public.progress_vault from anon, authenticated;

-- 3. 两个 SECURITY DEFINER 函数作为唯一出入口：
--    - 只能按精确的 code_hash 取/写自己那一行，无法枚举他人数据
--    - push 限制 payload 大小，防滥用
create or replace function public.pull_progress(p_hash text)
returns table (payload text, updated_at timestamptz)
language sql
security definer
set search_path = public
as $$
  select v.payload, v.updated_at
  from public.progress_vault v
  where v.code_hash = p_hash
  limit 1;
$$;

create or replace function public.push_progress(p_hash text, p_payload text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid code_hash';
  end if;
  if p_payload is null or length(p_payload) > 1200000 then
    raise exception 'payload too large';
  end if;
  insert into public.progress_vault (code_hash, payload, updated_at)
  values (p_hash, p_payload, now())
  on conflict (code_hash) do update
    set payload = excluded.payload,
        updated_at = now();
end;
$$;

-- 4. 匿名访问授权（前端用 Anon Key 调用）
grant execute on function public.pull_progress(text) to anon, authenticated;
grant execute on function public.push_progress(text, text) to anon, authenticated;

-- 完成后：把项目 URL 和 anon key 填进网页「⚙️ 设置」的 Supabase 两栏
--   Project URL:  Settings → API → Project URL   (https://xxxx.supabase.co)
--   Anon key:     Settings → API → anon public
