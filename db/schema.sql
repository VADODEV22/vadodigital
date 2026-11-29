-- Vado database (Postgres / Supabase).
-- Only the backend (service role) reads and writes these tables.

create table accounts (
  wallet      text primary key check (wallet = lower(wallet)),
  created_at  timestamptz not null default now()
);

-- One eSIM per wallet in v1.
create table sims (
  id            uuid primary key default gen_random_uuid(),
  wallet        text not null unique references accounts(wallet),
  supplier      text not null default 'citrus',
  iccid         text not null unique,
  install_url   text,
  status        text not null default 'active' check (status in ('active','disabled','terminated')),
  -- last balance the supplier reported; lags real usage by minutes
  balance_usd   numeric(12,2),
  balance_at    timestamptz,
  created_at    timestamptz not null default now()
);

-- One row per on-chain Payment event. (chain_id, tx_hash, log_index) makes
-- fulfilment idempotent: the same event can never credit a SIM twice.
create table payments (
  id              bigint primary key,            -- Payment.id from the contract
  chain_id        integer not null,
  tx_hash         text not null,
  log_index       integer not null,
  block_number    bigint not null,
  payer           text not null,
  recipient       text not null,
  kind            text not null check (kind in ('sim_purchase','top_up','drop','auto_refill')),
  amount_units    numeric(40,0) not null,        -- token units paid toward balance
  sim_fee_units   numeric(40,0) not null default 0,
  credit_usd      numeric(12,2) not null,        -- what we fund at the supplier, after our fee
  status          text not null default 'pending' check (status in ('pending','fulfilled','failed')),
  attempts        integer not null default 0,
  last_error      text,
  created_at      timestamptz not null default now(),
  fulfilled_at    timestamptz,
  unique (chain_id, tx_hash, log_index)
);
create index payments_pending on payments (status) where status <> 'fulfilled';
create index payments_recipient on payments (recipient);

-- Data Drops waiting for a recipient who has no eSIM yet.
create table drops (
  payment_id      bigint primary key references payments(id),
  recipient       text not null,
  credit_usd      numeric(12,2) not null,
  sim_fee_covered boolean not null,
  status          text not null default 'pending' check (status in ('pending','claimed')),
  claimed_at      timestamptz
);
create index drops_recipient_pending on drops (recipient) where status = 'pending';

-- Where the event watcher got to, so a restart resumes instead of rescanning.
create table indexer_cursor (
  chain_id      integer primary key,
  last_block    bigint not null
);

alter table accounts enable row level security;
alter table sims enable row level security;
alter table payments enable row level security;
alter table drops enable row level security;
alter table indexer_cursor enable row level security;
