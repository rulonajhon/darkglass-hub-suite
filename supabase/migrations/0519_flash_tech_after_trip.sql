-- =====================================================================
-- 0519 — Flash Tech trips: what happens on the last day.
--
-- Adds two blank columns to flash_tech_trips:
--   after_trip          — 'home' (going home), 'transfer' (to another
--                         location) or 'extend' (extending the stay).
--                         Empty = not picked; the app then goes by the
--                         technician's next trip, when it's back-to-back.
--   after_trip_location — the branch a transfer goes to, when known.
-- The Flash Tech Calendar shows it as an icon on the trip's last day.
--
-- No existing trip is changed. Who can edit is unchanged (0267's policies).
-- Safe to run again. Run once in the Supabase SQL Editor, after 0518.
-- =====================================================================

alter table flash_tech_trips add column if not exists after_trip text;
alter table flash_tech_trips add column if not exists after_trip_location text;

alter table flash_tech_trips drop constraint if exists flash_tech_trips_after_trip_check;
alter table flash_tech_trips add constraint flash_tech_trips_after_trip_check
  check (after_trip is null or after_trip in ('home', 'transfer', 'extend'));

notify pgrst, 'reload schema';
