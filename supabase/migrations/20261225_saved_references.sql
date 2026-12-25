create table if not exists public.saved_references (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 200),
  type text not null check (type in ('quran', 'hadith')),
  label text not null check (char_length(label) between 1 and 500),
  source_url text check (source_url is null or source_url like 'https://%'),
  saved_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.saved_references enable row level security;

grant select, insert, update, delete on public.saved_references to authenticated;

create policy "Users can read their own saved references"
  on public.saved_references for select
  using (auth.uid() = user_id);

create policy "Users can add their own saved references"
  on public.saved_references for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own saved references"
  on public.saved_references for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own saved references"
  on public.saved_references for delete
  using (auth.uid() = user_id);
