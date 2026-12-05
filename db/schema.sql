-- PRV portal schema (Base + Phase 4). Run once in the Neon SQL Editor. Safe to re-run (IF NOT EXISTS).
-- Money columns are intentionally absent: prices, tax and credit rules are not confirmed yet.

create table if not exists dealers (
  id          uuid primary key default gen_random_uuid(),
  company     text not null,
  address     text,
  gst_number  text,
  phone       text,
  status      text not null default 'active' check (status in ('active', 'suspended')),
  credit_days integer,                       -- NULL until the business confirms credit terms
  created_at  timestamptz not null default now()
);

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique check (email = lower(email)),
  name          text not null,
  password_hash text not null,
  role          text not null check (role in
                  ('dealer', 'super_admin', 'order_manager', 'catalog_manager', 'accounts', 'dispatch')),
  dealer_id     uuid references dealers (id),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  check ((role = 'dealer') = (dealer_id is not null))
);

-- Sessions store only a SHA-256 hash of the cookie token, never the token itself.
create table if not exists sessions (
  id         text primary key,
  user_id    uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists login_attempts (
  id    bigserial primary key,
  email text not null,
  ip    text,
  ok    boolean not null,
  at    timestamptz not null default now()
);
create index if not exists login_attempts_email_idx on login_attempts (email, at);
create index if not exists login_attempts_ip_idx on login_attempts (ip, at);

-- Order photos. Base64 text keeps this simple; move to private object storage when volume grows.
create table if not exists uploads (
  id          uuid primary key default gen_random_uuid(),
  dealer_id   uuid not null references dealers (id),
  uploaded_by uuid references users (id),
  mime        text not null,
  size_bytes  integer not null,
  data_b64    text not null,
  ocr_text    text,
  created_at  timestamptz not null default now()
);
create index if not exists uploads_dealer_idx on uploads (dealer_id, created_at);

create table if not exists orders (
  id                    uuid primary key default gen_random_uuid(),
  reference             text unique,
  dealer_id             uuid not null references dealers (id),
  created_by            uuid references users (id),
  status                text not null default 'draft' check (status in
                          ('draft', 'pending_approval', 'needs_clarification', 'approved', 'processing',
                           'ready_for_dispatch', 'dispatched', 'delivered', 'rejected', 'cancelled')),
  input_type            text not null default 'typed' check (input_type in ('typed', 'image', 'mixed')),
  raw_text              text,
  notes                 text,
  po_ref                text,
  delivery_address      text,                 -- copied from the dealer account when submitted
  attachment_id         uuid references uploads (id),
  clarification_message text,
  admin_note            text,                 -- internal only, never shown to dealers
  assigned_to           uuid references users (id),
  rejection_reason      text,                 -- also used for cancellation reasons
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  submitted_at          timestamptz
);
create index if not exists orders_dealer_idx on orders (dealer_id, updated_at desc);
create index if not exists orders_status_idx on orders (status);
create index if not exists orders_assigned_idx on orders (assigned_to);

create table if not exists order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references orders (id) on delete cascade,
  position     integer not null,
  source_text  text,
  name         text not null default '',
  match_name   text,
  sku          text,
  quantity     numeric(12, 2),
  unit         text not null default 'pcs' check (unit in ('carton', 'pcs', 'wholesale pack')),
  note         text,
  confidence   real,
  needs_review boolean not null default false,
  confirmed    boolean not null default false,
  source       text not null default 'manual'
);
create index if not exists order_items_order_idx on order_items (order_id, position);

create table if not exists order_status_history (
  id         bigserial primary key,
  order_id   uuid not null references orders (id) on delete cascade,
  old_status text,
  new_status text not null,
  actor_id   uuid references users (id),
  note       text,
  at         timestamptz not null default now()
);
create index if not exists order_history_idx on order_status_history (order_id, at);

create table if not exists audit_logs (
  id        bigserial primary key,
  actor_id  uuid references users (id),
  action    text not null,
  entity    text not null,
  entity_id text,
  detail    jsonb,
  at        timestamptz not null default now()
);

-- Phase 4 tables: snapshots, dispatches, notifications

create table if not exists order_snapshots (
  id         bigserial primary key,
  order_id   uuid not null references orders (id) on delete cascade,
  kind       text not null check (kind in ('submitted', 'approved')),
  items      jsonb not null,
  actor_id   uuid references users (id),
  created_at timestamptz not null default now()
);
create index if not exists order_snapshots_idx on order_snapshots (order_id, kind);

create table if not exists dispatches (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references orders (id) on delete cascade,
  transporter   text not null,
  tracking_no   text,
  dispatch_date date not null default current_date,
  note          text,
  dispatched_by uuid references users (id),
  delivered_at  timestamptz,
  delivered_by  uuid references users (id),
  created_at    timestamptz not null default now()
);
create index if not exists dispatches_order_idx on dispatches (order_id);

create table if not exists notifications (
  id         bigserial primary key,
  dealer_id  uuid not null references dealers (id),
  order_id   uuid references orders (id) on delete cascade,
  message    text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notifications_dealer_idx on notifications (dealer_id, id desc);

-- Phase 2: products + product images. Run once in the Neon SQL Editor. Safe to re-run.

create table if not exists product_images (
  id          uuid primary key default gen_random_uuid(),
  mime        text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  data_b64    text not null,
  uploaded_by uuid references users (id),
  created_at  timestamptz not null default now()
);

create table if not exists products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text not null unique,
  sku         text,
  category    text not null,
  description text,
  specs       jsonb not null default '[]'::jsonb,   -- [{ "label": "...", "value": "..." }]
  unit        text not null default 'pcs' check (unit in ('carton', 'pcs', 'wholesale pack')),
  price_text  text,                                  -- shown publicly only if staff typed it
  image_id    uuid references product_images (id),
  image_alt   text,
  focal_x     smallint not null default 50 check (focal_x between 0 and 100),
  focal_y     smallint not null default 50 check (focal_y between 0 and 100),
  active      boolean not null default true,
  created_by  uuid references users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists products_sku_uniq on products (lower(sku)) where sku is not null;
create index if not exists products_category_idx on products (category, active);

-- Starter data = the four products already on the website (images stay as bundled files until staff upload new ones).
insert into products (name, slug, category, price_text, unit) values
  ('PRV Wall Mixer',      'prv-wall-mixer',      'bath-fittings', '₹4,999', 'pcs'),
  ('PRV Basin Tap',       'prv-basin-tap',       'bath-fittings', '₹3,499', 'pcs'),
  ('PRV Concealed Mixer', 'prv-concealed-mixer', 'mixers',        '₹6,999', 'pcs'),
  ('PRV Cutting Wheel',   'prv-cutting-wheel',   'crafts',        '₹1,299', 'pcs')
on conflict (slug) do nothing;

-- Phase 5: billing
create sequence if not exists invoice_seq;

create table if not exists invoices (
  id            uuid primary key default gen_random_uuid(),
  invoice_no    text not null unique default ('INV-' || lpad(nextval('invoice_seq')::text, 6, '0')),
  dealer_id     uuid not null references dealers (id),
  order_id      uuid references orders (id),
  amount_paise  bigint not null check (amount_paise > 0),
  paid_paise    bigint not null default 0 check (paid_paise >= 0 and paid_paise <= amount_paise),
  invoice_date  date not null default current_date,
  due_date      date not null check (due_date >= invoice_date),
  status        text not null default 'open' check (status in ('open', 'cancelled')),
  note          text,
  cancel_reason text,
  created_by    uuid references users (id),
  created_at    timestamptz not null default now()
);
create index if not exists invoices_dealer_idx on invoices (dealer_id, due_date);
create index if not exists invoices_status_idx on invoices (status, due_date);
