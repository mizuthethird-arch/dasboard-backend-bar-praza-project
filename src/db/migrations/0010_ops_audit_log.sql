-- Migration 0010 — the audit log: one row per audited event, written in the same transaction
-- as the change it describes. Depends on 0001_identity_schema.sql (venue_venues).
-- Reversible: see migrations/down/0010_ops_audit_log.down.sql. Reviewed before running outside tests.
--
-- Payload fields are an allow-list chosen in src/audit/audit-logger.ts. Passwords, PINs,
-- tokens, codes and cookie values are never written here.

CREATE TABLE IF NOT EXISTS ops_audit_log (
  id          CHAR(36)     NOT NULL,
  venue_id    CHAR(36)     NULL,
  actor_kind  VARCHAR(12)  NULL,
  actor_id    CHAR(36)     NULL,
  action      VARCHAR(40)  NOT NULL,
  entity      VARCHAR(40)  NULL,
  entity_id   CHAR(36)     NULL,
  data        JSON         NULL,
  ip_hash     VARBINARY(32) NULL,
  request_id  VARCHAR(64)  NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_ops_audit_log_venue_time (venue_id, created_at),
  KEY idx_ops_audit_log_action_time (action, created_at),
  KEY idx_ops_audit_log_actor (actor_id),
  CONSTRAINT fk_ops_audit_log_venue FOREIGN KEY (venue_id) REFERENCES venue_venues (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
