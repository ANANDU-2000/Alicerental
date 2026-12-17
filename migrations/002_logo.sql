-- Business logo for bills, receipts and invoices (Admin & settings > Business details).
alter table files drop constraint files_kind_check;
alter table files add constraint files_kind_check check (kind in ('room_photo', 'upi_qr', 'logo', 'expense_receipt'));
