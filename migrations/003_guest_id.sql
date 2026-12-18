-- Guest ID photos (front, back, passport, visa) and the check-in ID rule.
-- Additive only: a new file kind and three new booking columns. No existing data changes.
alter table files drop constraint files_kind_check;
alter table files add constraint files_kind_check check (kind in ('room_photo', 'upi_qr', 'logo', 'expense_receipt', 'guest_id'));
alter table bookings add column id_type text check (id_type is null or id_type in ('aadhaar', 'passport', 'driving_licence', 'voter_id', 'other'));
alter table bookings add column id_skip_reason text check (id_skip_reason is null or length(id_skip_reason) between 1 and 200);
alter table bookings add column foreign_guest boolean not null default false;
