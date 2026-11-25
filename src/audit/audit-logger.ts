import { randomUUID } from 'node:crypto';
import type { AppLogger } from '../logger.js';
import type { Db } from '../db/transaction.js';
import { currentRequestScope } from './request-scope.js';

/** The audit events the monolith still records. Sign-in events moved to bp-identity in T041. */
export type AuditEvent =
  | { type: 'venue.pause'; venueId: string; staffId: string; duration: string }
  | { type: 'venue.resume'; venueId: string; staffId: string };

/**
 * Writes one audit row. Pass the connection of the transaction that holds the change, so the
 * row commits or rolls back with it. A failed insert rejects, and the caller's transaction
 * rolls back with it.
 */
export interface AuditLogger {
  record(event: AuditEvent, db: Db): Promise<void>;
}

/** The allow-listed detail fields of an event. Raw event objects are never logged, so nothing else can leak. */
function detailsOf(event: AuditEvent): Record<string, string> {
  switch (event.type) {
    case 'venue.pause':
      return { staffId: event.staffId, duration: event.duration };
    case 'venue.resume':
      return { staffId: event.staffId };
    default:
      throw new Error('Unknown audit event type');
  }
}

export function createAuditLogger(logger: AppLogger): AuditLogger {
  return {
    async record(event: AuditEvent, db: Db): Promise<void> {
      const details = detailsOf(event);
      const scope = currentRequestScope();

      await db.execute(
        `INSERT INTO ops_audit_log
           (id, venue_id, actor_kind, actor_id, action, entity, entity_id, data, ip_hash, request_id)
         VALUES (?, ?, 'staff', ?, ?, 'venue', ?, ?, ?, ?)`,
        [
          randomUUID(),
          event.venueId,
          event.staffId,
          event.type,
          event.venueId,
          JSON.stringify(details),
          scope.ipHash,
          scope.requestId,
        ],
      );

      // Logged only after the row is written, so a rolled-back change leaves no log line.
      logger.info({ audit: true, event: event.type, ...details }, 'audit event');
    },
  };
}
