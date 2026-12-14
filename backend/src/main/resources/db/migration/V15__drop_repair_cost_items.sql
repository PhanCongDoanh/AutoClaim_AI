-- V15: repair costs are no longer entered in the system; they are written by hand on the printed report.
-- bookings.completed_at (V14) is kept: the report's "Ngày lập" uses it.
DROP TABLE IF EXISTS repair_cost_items;
