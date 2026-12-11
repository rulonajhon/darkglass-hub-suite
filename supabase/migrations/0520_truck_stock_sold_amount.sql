-- =====================================================================
-- 0520 — Truck Stock: Amount and Order ID on a part sold another way.
--
-- (0508 in Angelo's repo; renumbered here past 0508_distributor_statements.)
--
-- Run AFTER 0501. Safe to rerun. Changes no existing line.
--
-- Mark as Sold → "No, sold another way" now asks for the Amount ($) and
-- an optional Order ID. They are saved on the Sold line and show on the
-- Sold tab (Amount under Earnings, Order ID with the Note). eBay sales
-- are unchanged: their amount and order ID stay on the eBay order.
-- =====================================================================

set lock_timeout = '5s';

alter table truck_stock_status_lines
  add column if not exists sale_amount numeric(12,2) check (sale_amount is null or sale_amount >= 0);
alter table truck_stock_status_lines
  add column if not exists order_ref text;

reset lock_timeout;

notify pgrst, 'reload schema';

-- Result (Results grid): both new columns are there.
select
  (select count(*) from information_schema.columns
    where table_name = 'truck_stock_status_lines'
      and column_name in ('sale_amount', 'order_ref')) as new_columns_of_2;
