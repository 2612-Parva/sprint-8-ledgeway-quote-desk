-- Ledgeway Quote Desk — run once in the new Supabase SQL editor

create extension if not exists pgcrypto;

create table if not exists public.quotes (
  id text primary key,
  received timestamptz,
  channel text default '',
  customer text default '',
  address text default '',
  phone text default '',
  email text default '',
  job_type text default '',
  job text default '',
  forwarded_to_tom text default '',
  quote_sent text default '',
  quote_amount text default '',
  status text default '',
  notes text default '',
  tom_has_it text default '',
  tom_plan_date text default '',
  chase_flag text default '',
  customer_promise text default '',
  promised_by text default '',
  updated_at timestamptz default now()
);

alter table public.quotes enable row level security;

drop policy if exists "quotes_public_read" on public.quotes;
create policy "quotes_public_read"
  on public.quotes for select
  to anon, authenticated
  using (true);

create table if not exists public.demo_access (
  token text primary key,
  label text default 'friday-edit'
);

alter table public.demo_access enable row level security;

-- Replace this placeholder in the SQL editor with a long random token.
-- Never commit the real token to this public repository.
insert into public.demo_access (token, label)
values ('REPLACE_WITH_RANDOM_PRIVATE_TOKEN', 'friday-edit')
on conflict (token) do nothing;

create or replace function public.demo_has_access(access_token text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.demo_access where token = access_token
  );
$$;

create or replace function public.demo_save_quote(access_token text, quote_row jsonb)
returns public.quotes
language plpgsql
security definer
set search_path = public
as $$
declare
  saved public.quotes;
begin
  if not public.demo_has_access(access_token) then
    raise exception 'Private Friday link required to save.';
  end if;

  insert into public.quotes as q (
    id, received, channel, customer, address, phone, email, job_type, job,
    forwarded_to_tom, quote_sent, quote_amount, status, notes,
    tom_has_it, tom_plan_date, chase_flag, customer_promise, promised_by, updated_at
  )
  values (
    quote_row->>'id',
    nullif(quote_row->>'received', '')::timestamptz,
    coalesce(quote_row->>'channel', ''),
    coalesce(quote_row->>'customer', ''),
    coalesce(quote_row->>'address', ''),
    coalesce(quote_row->>'phone', ''),
    coalesce(quote_row->>'email', ''),
    coalesce(quote_row->>'job_type', ''),
    coalesce(quote_row->>'job', ''),
    coalesce(quote_row->>'forwarded_to_tom', ''),
    coalesce(quote_row->>'quote_sent', ''),
    coalesce(quote_row->>'quote_amount', ''),
    coalesce(quote_row->>'status', ''),
    coalesce(quote_row->>'notes', ''),
    coalesce(quote_row->>'tom_has_it', ''),
    coalesce(quote_row->>'tom_plan_date', ''),
    coalesce(quote_row->>'chase_flag', ''),
    coalesce(quote_row->>'customer_promise', ''),
    coalesce(quote_row->>'promised_by', ''),
    now()
  )
  on conflict (id) do update set
    received = excluded.received,
    channel = excluded.channel,
    customer = excluded.customer,
    address = excluded.address,
    phone = excluded.phone,
    email = excluded.email,
    job_type = excluded.job_type,
    job = excluded.job,
    forwarded_to_tom = excluded.forwarded_to_tom,
    quote_sent = excluded.quote_sent,
    quote_amount = excluded.quote_amount,
    status = excluded.status,
    notes = excluded.notes,
    tom_has_it = excluded.tom_has_it,
    tom_plan_date = excluded.tom_plan_date,
    chase_flag = excluded.chase_flag,
    customer_promise = excluded.customer_promise,
    promised_by = excluded.promised_by,
    updated_at = now()
  returning * into saved;

  return saved;
end;
$$;

create or replace function public.demo_reset_quotes(access_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  quote_id text;
begin
  if not public.demo_has_access(access_token) then
    raise exception 'Private Friday link required to reset.';
  end if;

  for quote_id in select id from public.quotes loop
    delete from public.quotes where id = quote_id;
  end loop;
end;
$$;

grant usage on schema public to anon, authenticated;
grant select on public.quotes to anon, authenticated;
grant execute on function public.demo_has_access(text) to anon, authenticated;
grant execute on function public.demo_save_quote(text, jsonb) to anon, authenticated;
grant execute on function public.demo_reset_quotes(text) to anon, authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'quotes'
  ) then
    alter publication supabase_realtime add table public.quotes;
  end if;
end;
$$;
