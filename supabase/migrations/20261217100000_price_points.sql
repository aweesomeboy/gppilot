create table if not exists public.price_points (
  item_id integer not null,
  ts timestamptz not null,
  source text not null check (source in ('wiki', 'ge-tracker')),
  step text not null check (step in ('1h', '6h')),
  avg_high integer,
  avg_low integer,
  high_volume integer not null default 0,
  low_volume integer not null default 0,
  primary key (item_id, ts, source, step)
);

create index if not exists price_points_item_id_ts_idx
  on public.price_points (item_id, ts);

alter table public.price_points enable row level security;
