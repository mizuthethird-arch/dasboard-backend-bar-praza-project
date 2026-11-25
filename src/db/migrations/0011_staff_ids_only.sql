-- Migration 0011 — staff ids only. Identity owns staff members since T041, so the
-- venue and ordering tables keep the staff id without a foreign key to identity_staff_members.
ALTER TABLE venue_settings DROP FOREIGN KEY fk_venue_settings_updated_by;
ALTER TABLE venue_order_pauses DROP FOREIGN KEY fk_venue_order_pauses_by;
ALTER TABLE venue_order_pauses DROP FOREIGN KEY fk_venue_order_pauses_ended_by;
ALTER TABLE ordering_orders DROP FOREIGN KEY fk_ordering_orders_taken_by;
ALTER TABLE ordering_orders DROP FOREIGN KEY fk_ordering_orders_cancelled_by;
