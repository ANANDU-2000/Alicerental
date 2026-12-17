-- Alico Haven schema.
-- Runs inside the schema chosen by DB_SCHEMA (default "public"), so a demo copy can live
-- in its own schema in the same database without touching real records.
create extension if not exists btree_gist with schema public;

create sequence staff_id_seq start 1;

create table users (
  id            serial primary key,
  staff_id      text not null unique default ('S' || lpad(nextval('staff_id_seq')::text, 3, '0')),
  username      text not null unique check (username ~ '^[a-z0-9._-]{3,32}$'),
  name          text not null check (length(name) between 1 and 80),
  phone         text check (phone is null or length(phone) <= 20),
  password_hash text not null,
  role          text not null check (role in ('owner', 'staff')),
  permissions   jsonb not null default '{}'::jsonb,
  active        boolean not null default true,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table sessions (
  id          text primary key,              -- sha256 of the cookie token
  user_id     integer not null references users(id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  user_agent  text
);
create index sessions_user_idx on sessions(user_id);

create table login_attempts (
  id        bigserial primary key,
  username  text not null,
  ip        text,
  success   boolean not null,
  at        timestamptz not null default now()
);
create index login_attempts_user_at on login_attempts(username, at);

create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by integer references users(id)
);

-- Uploaded images (room photos, UPI QR, expense receipts). Kept in the database so
-- backups include them and no extra storage service is needed.
create table files (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('room_photo', 'upi_qr', 'expense_receipt')),
  ref_id      integer,
  mime        text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size        integer not null check (size > 0 and size <= 2000000),
  data        bytea not null,
  created_by  integer references users(id),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index files_ref_idx on files(kind, ref_id);

create table rooms (
  id               serial primary key,
  number           text not null unique check (length(number) between 1 and 10),
  floor            smallint not null check (floor in (0, 1)),
  description      text check (description is null or length(description) <= 300),
  rate_ac_paise    integer not null check (rate_ac_paise > 0 and rate_ac_paise <= 10000000),
  rate_nonac_paise integer not null check (rate_nonac_paise > 0 and rate_nonac_paise <= 10000000),
  status           text not null default 'active' check (status in ('active', 'maintenance')),
  maintenance_note text check (maintenance_note is null or length(maintenance_note) <= 300),
  cleaning_status  text not null default 'ready' check (cleaning_status in ('ready', 'needs_cleaning', 'in_progress', 'inspection')),
  cleaning_at      timestamptz,
  cleaning_by      integer references users(id),
  archived         boolean not null default false,
  sort_order       integer not null default 0,
  version          integer not null default 1,
  updated_at       timestamptz not null default now()
);

create table cleaning_log (
  id          bigserial primary key,
  room_id     integer not null references rooms(id),
  from_status text not null,
  to_status   text not null,
  reason      text,
  at          timestamptz not null default now(),
  by_user     integer references users(id)
);
create index cleaning_log_room_idx on cleaning_log(room_id, at desc);

create sequence booking_code_seq start 1001;

create table bookings (
  id                  serial primary key,
  code                text not null unique default ('AH' || nextval('booking_code_seq')::text),
  client_ref          uuid unique,
  source              text not null default 'reservation' check (source in ('walk_in', 'reservation')),
  room_id             integer not null references rooms(id),
  ac                  boolean not null,
  guest_name          text not null check (length(guest_name) between 1 and 100),
  guest_phone         text check (guest_phone is null or guest_phone ~ '^[0-9+ -]{6,20}$'),
  guest_address       text check (guest_address is null or length(guest_address) <= 300),
  adults              smallint not null default 1 check (adults between 1 and 10),
  children            smallint not null default 0 check (children between 0 and 10),
  extra_beds          smallint not null default 0 check (extra_beds between 0 and 4),
  id_proof            text check (id_proof is null or length(id_proof) <= 60),
  notes               text check (notes is null or length(notes) <= 500),
  company_name        text check (company_name is null or length(company_name) <= 120),
  company_address     text check (company_address is null or length(company_address) <= 300),
  company_contact     text check (company_contact is null or length(company_contact) <= 100),
  company_gstin       text check (company_gstin is null or company_gstin ~ '^[0-9A-Z]{15}$'),
  check_in            date not null,
  check_out           date not null,
  arrival_time        time,
  check_in_time       time not null default '12:00',
  check_out_time      time not null default '11:00',
  status              text not null default 'confirmed'
                      check (status in ('confirmed', 'checked_in', 'checked_out', 'cancelled')),
  cancel_type         text check (cancel_type is null or cancel_type in ('cancelled', 'no_show')),
  -- Price snapshot: everything needed to recompute this bill without today's prices.
  billing_mode        text not null check (billing_mode in ('nights', 'hours24')),
  grace_minutes       integer not null default 60,
  base_occupancy      smallint not null default 2,
  rate_paise          integer not null check (rate_paise >= 0),
  bed_rate_paise      integer not null default 0 check (bed_rate_paise >= 0),
  guest_rate_paise    integer not null default 0 check (guest_rate_paise >= 0),
  units               integer not null check (units >= 1),
  room_charge_paise   integer not null check (room_charge_paise >= 0),
  bed_charge_paise    integer not null default 0 check (bed_charge_paise >= 0),
  guest_charge_paise  integer not null default 0 check (guest_charge_paise >= 0),
  extra_paise         integer not null default 0 check (extra_paise >= 0),
  extra_note          text check (extra_note is null or length(extra_note) <= 200),
  discount_paise      integer not null default 0 check (discount_paise >= 0),
  cancel_charge_paise integer not null default 0 check (cancel_charge_paise >= 0),
  total_paise         integer not null check (total_paise >= 0),
  actual_check_in_at  timestamptz,
  actual_check_out_at timestamptz,
  cancelled_at        timestamptz,
  cancel_reason       text check (cancel_reason is null or length(cancel_reason) <= 300),
  created_by          integer references users(id),
  updated_by          integer references users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             integer not null default 1,
  stay                daterange generated always as (daterange(check_in, check_out, '[)')) stored,
  constraint stay_valid check (check_out > check_in),
  -- No two active bookings of one room may share a night. Postgres enforces this, so two
  -- staff booking at the same moment cannot both succeed.
  constraint no_overlap exclude using gist (room_id with =, stay with &&)
    where (status in ('confirmed', 'checked_in'))
);
create index bookings_dates_idx on bookings(check_in, check_out);
create index bookings_status_idx on bookings(status);
create index bookings_guest_idx on bookings(lower(guest_name));
create index bookings_phone_idx on bookings(guest_phone);

create sequence receipt_seq start 1;

create table payments (
  id            serial primary key,
  receipt_no    text not null unique default ('R' || lpad(nextval('receipt_seq')::text, 5, '0')),
  client_ref    uuid unique,
  booking_id    integer not null references bookings(id),
  kind          text not null check (kind in ('advance', 'partial', 'final', 'refund')),
  method        text not null check (method in ('cash', 'upi', 'bank', 'other')),
  amount_paise  integer not null check (amount_paise > 0 and amount_paise <= 100000000),
  -- received: counted. pending: waiting for staff to see it arrive. not_received: never arrived.
  status        text not null default 'received' check (status in ('received', 'pending', 'not_received')),
  reference     text check (reference is null or length(reference) <= 80),
  note          text check (note is null or length(note) <= 200),
  received_at   timestamptz not null default now(),
  recorded_by   integer references users(id),
  verified_by   integer references users(id),
  verified_at   timestamptz,
  voided        boolean not null default false,
  void_reason   text,
  voided_by     integer references users(id),
  voided_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index payments_booking_idx on payments(booking_id);
create index payments_received_idx on payments(received_at);

create sequence bill_seq start 1;
create sequence invoice_seq start 1;

create table bills (
  id            serial primary key,
  number        text not null unique,
  booking_id    integer not null references bookings(id),
  kind          text not null check (kind in ('guest', 'invoice')),
  company       jsonb,
  issued_at     timestamptz not null default now(),
  issued_by     integer references users(id),
  superseded_at timestamptz,
  superseded_by integer references bills(id),
  reason        text
);
create unique index bills_one_active on bills(booking_id, kind) where superseded_at is null;

create table expenses (
  id             serial primary key,
  client_ref     uuid unique,
  title          text not null check (length(title) between 1 and 120),
  category       text not null check (category in ('electricity', 'water', 'cleaning', 'maintenance', 'staff', 'supplies', 'other')),
  amount_paise   integer not null check (amount_paise > 0 and amount_paise <= 100000000),
  spent_on       date not null,
  method         text not null check (method in ('cash', 'upi', 'bank', 'other')),
  notes          text check (notes is null or length(notes) <= 500),
  receipt_file   uuid references files(id),
  created_by     integer references users(id),
  updated_by     integer references users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  deleted_by     integer references users(id),
  delete_reason  text,
  version        integer not null default 1
);
create index expenses_day_idx on expenses(spent_on);

create table cash_days (
  day                 date primary key,
  opening_cash_paise  integer check (opening_cash_paise is null or opening_cash_paise >= 0),
  opening_set_by      integer references users(id),
  opening_set_at      timestamptz,
  closed_at           timestamptz,
  closed_by           integer references users(id),
  close_note          text check (close_note is null or length(close_note) <= 500),
  snapshot            jsonb,
  version             integer not null default 1
);

create table cash_adjustments (
  id            serial primary key,
  day           date not null,
  kind          text not null check (kind in ('adjustment', 'withdrawal', 'deposit')),
  amount_paise  integer not null check (amount_paise <> 0 and abs(amount_paise) <= 100000000),
  reason        text not null check (length(reason) between 3 and 300),
  by_user       integer references users(id),
  at            timestamptz not null default now()
);
create index cash_adjustments_day_idx on cash_adjustments(day);

-- Audit trail: who did what, with old and new values.
create table activity (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  user_id     integer references users(id),
  staff_id    text,
  user_name   text,
  action      text not null,
  entity      text,
  entity_id   text,
  booking_id  integer references bookings(id),
  detail      text,
  before      jsonb,
  after       jsonb
);
create index activity_at_idx on activity(at desc);
create index activity_entity_idx on activity(entity, entity_id);
create index activity_user_idx on activity(user_id, at desc);

-- Financial records and the audit trail are append-only.
create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'Records in % cannot be removed or rewritten; record a correction instead', TG_TABLE_NAME;
end $$;
create trigger bookings_no_delete before delete on bookings for each row execute function forbid_change();
create trigger payments_no_delete before delete on payments for each row execute function forbid_change();
create trigger expenses_no_delete before delete on expenses for each row execute function forbid_change();
create trigger bills_no_delete before delete on bills for each row execute function forbid_change();
create trigger activity_no_change before update or delete on activity for each row execute function forbid_change();
create trigger cash_adjustments_no_change before update or delete on cash_adjustments for each row execute function forbid_change();

-- Starting configuration for the owner to confirm and edit.
insert into rooms (number, floor, rate_ac_paise, rate_nonac_paise, sort_order) values
  ('01', 0, 200000, 150000, 1),
  ('02', 0, 200000, 150000, 2),
  ('03', 0, 200000, 150000, 3),
  ('04', 1, 200000, 150000, 4),
  ('05', 1, 200000, 150000, 5),
  ('06', 1, 200000, 150000, 6),
  ('07', 1, 200000, 150000, 7);

insert into settings (key, value) values
  ('property', '{"name":"Alico Haven","address":"Vadanappally, Thrissur, Kerala","phone":"","email":"","gstin":"","whatsapp":"","billFooter":"Thank you for staying with us."}'),
  ('stay', '{"billingMode":"nights","billingModeConfirmed":false,"checkInTime":"12:00","checkOutTime":"11:00","graceMinutes":60,"floorsConfirmed":false}'),
  ('pricing', '{"baseOccupancy":2,"extraBedPaise":0,"extraGuestPaise":0,"confirmed":false}'),
  ('payments', '{"upiId":"","upiName":"","qrFileId":null}');
