-- Alico Haven: initial schema
create extension if not exists btree_gist;

create table users (
  id            serial primary key,
  username      text not null unique check (username ~ '^[a-z0-9._-]{3,32}$'),
  name          text not null check (length(name) between 1 and 80),
  password_hash text not null,
  role          text not null check (role in ('owner', 'staff')),
  active        boolean not null default true,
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
  id          bigserial primary key,
  username    text not null,
  ip          text,
  success     boolean not null,
  at          timestamptz not null default now()
);
create index login_attempts_user_at on login_attempts(username, at);

create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by integer references users(id)
);

create table rooms (
  id          serial primary key,
  number      text not null unique check (length(number) between 1 and 10),
  floor       smallint not null check (floor in (0, 1)),
  type        text not null check (type in ('AC', 'NON_AC')),
  rate_paise  integer not null check (rate_paise > 0 and rate_paise <= 10000000),
  status      text not null default 'active' check (status in ('active', 'maintenance')),
  notes       text,
  sort_order  integer not null default 0,
  version     integer not null default 1,
  updated_at  timestamptz not null default now()
);

create sequence booking_code_seq start 1001;

create table bookings (
  id                  serial primary key,
  code                text not null unique default ('AH' || nextval('booking_code_seq')::text),
  client_ref          uuid unique,
  room_id             integer not null references rooms(id),
  guest_name          text not null check (length(guest_name) between 1 and 100),
  guest_phone         text check (guest_phone is null or guest_phone ~ '^[0-9+ -]{6,20}$'),
  guest_address       text check (guest_address is null or length(guest_address) <= 300),
  guest_count         smallint not null default 1 check (guest_count between 1 and 10),
  id_proof            text check (id_proof is null or length(id_proof) <= 60),
  notes               text check (notes is null or length(notes) <= 500),
  check_in            date not null,
  check_out           date not null,
  check_in_time       time not null default '12:00',
  check_out_time      time not null default '11:00',
  status              text not null default 'confirmed'
                      check (status in ('confirmed', 'checked_in', 'checked_out', 'cancelled')),
  billing_mode        text not null check (billing_mode in ('nights', 'hours24')),
  rate_paise          integer not null check (rate_paise >= 0),
  units               integer not null check (units >= 1),
  room_charge_paise   integer not null check (room_charge_paise >= 0),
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
  -- No two active bookings of one room may share a night. Enforced by Postgres,
  -- so two staff booking at the same moment cannot both succeed.
  constraint no_overlap exclude using gist (room_id with =, stay with &&)
    where (status in ('confirmed', 'checked_in'))
);
create index bookings_dates_idx on bookings(check_in, check_out);
create index bookings_status_idx on bookings(status);
create index bookings_guest_idx on bookings(lower(guest_name));
create index bookings_phone_idx on bookings(guest_phone);

create table payments (
  id            serial primary key,
  client_ref    uuid unique,
  booking_id    integer not null references bookings(id),
  kind          text not null check (kind in ('advance', 'partial', 'final', 'refund')),
  method        text not null check (method in ('cash', 'upi', 'bank')),
  amount_paise  integer not null check (amount_paise > 0 and amount_paise <= 100000000),
  reference     text check (reference is null or length(reference) <= 80),
  note          text check (note is null or length(note) <= 200),
  received_at   timestamptz not null default now(),
  recorded_by   integer references users(id),
  voided        boolean not null default false,
  void_reason   text,
  voided_by     integer references users(id),
  voided_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index payments_booking_idx on payments(booking_id);
create index payments_received_idx on payments(received_at);

create table activity (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_id    integer references users(id),
  action     text not null,
  booking_id integer references bookings(id),
  detail     text
);
create index activity_at_idx on activity(at desc);

-- Financial records are append-only: block deletes of bookings and payments.
create function forbid_delete() returns trigger language plpgsql as $$
begin
  raise exception 'Deleting % records is not allowed; cancel or void instead', TG_TABLE_NAME;
end $$;
create trigger bookings_no_delete before delete on bookings for each row execute function forbid_delete();
create trigger payments_no_delete before delete on payments for each row execute function forbid_delete();

-- Default configuration. Room numbers, types and rates are starting values for
-- the owner to confirm and edit in Rooms.
insert into rooms (number, floor, type, rate_paise, sort_order) values
  ('101', 0, 'AC',     200000, 1),
  ('102', 0, 'AC',     200000, 2),
  ('103', 0, 'NON_AC', 150000, 3),
  ('201', 1, 'AC',     220000, 4),
  ('202', 1, 'AC',     220000, 5),
  ('203', 1, 'NON_AC', 150000, 6),
  ('204', 1, 'NON_AC', 150000, 7);

insert into settings (key, value) values
  ('property', '{"name":"Alico Haven","address":"Vadanappally, Thrissur, Kerala","phone":"","email":"","gstin":"","billFooter":"Thank you for staying with us."}'),
  ('stay', '{"billingMode":"nights","billingModeConfirmed":false,"checkInTime":"12:00","checkOutTime":"11:00","graceMinutes":60}');
