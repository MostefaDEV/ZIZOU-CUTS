-- The booking form asks for a family name instead of an Instagram username.
ALTER TABLE clients  ADD COLUMN family_name TEXT;
ALTER TABLE bookings ADD COLUMN family_name TEXT;
ALTER TABLE bookings ALTER COLUMN instagram DROP NOT NULL;
