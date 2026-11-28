-- Reverses 0011_staff_ids_only.sql. Run by hand or by `pnpm migrate down`, never at startup.
ALTER TABLE venue_settings ADD CONSTRAINT fk_venue_settings_updated_by FOREIGN KEY (updated_by) REFERENCES identity_staff_members (id);
ALTER TABLE venue_order_pauses ADD CONSTRAINT fk_venue_order_pauses_by FOREIGN KEY (paused_by) REFERENCES identity_staff_members (id);
ALTER TABLE venue_order_pauses ADD CONSTRAINT fk_venue_order_pauses_ended_by FOREIGN KEY (ended_by) REFERENCES identity_staff_members (id);
ALTER TABLE ordering_orders ADD CONSTRAINT fk_ordering_orders_taken_by FOREIGN KEY (taken_by) REFERENCES identity_staff_members (id);
ALTER TABLE ordering_orders ADD CONSTRAINT fk_ordering_orders_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES identity_staff_members (id);
