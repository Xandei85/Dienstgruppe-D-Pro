-- =====================================================================
--  Dienstgruppe D Pro – Datenbank-Schema für ein NEUES Supabase-Projekt
--  Einmal komplett im Supabase "SQL Editor" ausführen.
--  (Bitte NICHT im alten Original-Projekt ausführen!)
-- =====================================================================

create extension if not exists pgcrypto;

-- Mitarbeiter
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short text,
  role text default 'beamter',
  in_pattern boolean default true,      -- automatisch im Schichtrhythmus
  grade text,                           -- Besoldungsgruppe für Mehrarbeit (A5-A8 / A9-A12 / A13-A16)
  weekly_hours numeric default 40,
  carry_hours numeric default 0,        -- Stundenkonto laut Dienstrechner
  carry_date date,                      -- Stand vom (ab hier rechnet die App weiter)
  active boolean default true,
  sort int default 0,
  created_at timestamptz default now()
);

-- Eintragungen (U, AZA, K, Tausch …) je Person und Tag
create table if not exists public.entries (
  member_id uuid not null references public.members(id) on delete cascade,
  date date not null,
  code text not null,
  note text,
  shifts text,                          -- bei Tausch übernommen: welche Schicht(en), z. B. 'N' oder 'FN'
  updated_by text,
  updated_at timestamptz default now(),
  primary key (member_id, date)
);

-- Tagesbemerkungen
create table if not exists public.day_notes (
  date date primary key,
  text text not null,
  updated_by text,
  updated_at timestamptz default now()
);

-- Termine / Veranstaltungen
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  time text,
  title text not null,
  kind text default 'sonstiges',
  created_by text,
  created_at timestamptz default now()
);

-- Aushilfen aus anderen Dienstgruppen
create table if not exists public.helpers (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  name text not null,
  shifts text,
  note text,
  created_by text,
  created_at timestamptz default now()
);

-- Wachhänger je Nacht (Datum = Tag, an dem der Nachtdienst beginnt)
create table if not exists public.watch (
  date date primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  set_by text,
  updated_at timestamptz default now()
);

-- Einstellungen (eine Zeile)
create table if not exists public.settings (
  id int primary key default 1,
  data jsonb not null default '{}'::jsonb
);

-- Änderungsprotokoll
create table if not exists public.change_log (
  id bigserial primary key,
  ts timestamptz default now(),
  who text,
  what text
);

create index if not exists entries_date_idx on public.entries(date);
create index if not exists events_date_idx on public.events(date);
create index if not exists helpers_date_idx on public.helpers(date);

-- ---------------------------------------------------------------------
--  Zugriff OHNE Anmeldung (Wunsch der Dienstgruppe): jeder mit dem Link
--  darf lesen und schreiben. Das Protokoll kann nur ergänzt werden.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['members','entries','day_notes','events','helpers','watch','settings','change_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "nur angemeldet" on public.%I', t);
    execute format('drop policy if exists "alle" on public.%I', t);
    execute format('create policy "alle" on public.%I for all to anon, authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Protokoll darf nur ergänzt, nicht geändert/gelöscht werden
drop policy if exists "nur angemeldet" on public.change_log;
drop policy if exists "alle" on public.change_log;
drop policy if exists "protokoll lesen" on public.change_log;
drop policy if exists "protokoll schreiben" on public.change_log;
create policy "protokoll lesen" on public.change_log for select to anon, authenticated using (true);
create policy "protokoll schreiben" on public.change_log for insert to anon, authenticated with check (true);

-- Live-Aktualisierung für alle Geräte
do $$
declare t text;
begin
  foreach t in array array['members','entries','day_notes','events','helpers','watch','settings'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

insert into public.settings (id, data) values (1, '{}'::jsonb) on conflict (id) do nothing;

-- Nachrüsten für ältere Installationen
alter table public.members add column if not exists carry_date date;
