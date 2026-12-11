// Moderation Audit Service: append-only record of every moderator action.
// Rows are inserted inside the same transaction as the action they describe;
// application code never updates or deletes them.

export const AUDIT_ACTIONS = {
  POST_FLAGGED: 'POST_FLAGGED',
  POST_APPROVED: 'POST_APPROVED',
  POST_REJECTED: 'POST_REJECTED',
  POST_REMOVED: 'POST_REMOVED',
  POST_RESTORED: 'POST_RESTORED',
  POST_HELD: 'POST_HELD',
  REPORT_DISMISSED: 'REPORT_DISMISSED',
  REPORT_RESOLVED_REMOVED: 'REPORT_RESOLVED_REMOVED',
  USER_WARNED: 'USER_WARNED',
  WARNING_REVERSED: 'WARNING_REVERSED',
  USER_SUSPENDED: 'USER_SUSPENDED',
  SUSPENSION_LIFTED: 'SUSPENSION_LIFTED',
  APPEAL_ACCEPTED: 'APPEAL_ACCEPTED',
  APPEAL_REJECTED: 'APPEAL_REJECTED',
};

/**
 * @param {import('pg').PoolClient|import('pg').Pool} db
 * @param {{moderatorId:string, action:string, postId?:string|null, userId?:string|null,
 *          previousStatus?:string|null, newStatus?:string|null, reason?:string|null,
 *          metadata?:object|null}} entry
 */
export const recordAction = async (db, entry) => {
  const result = await db.query(
    `
    INSERT INTO moderation_actions
      (moderator_id, action, post_id, user_id, previous_status, new_status, reason, metadata)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
    RETURNING id, created_at;
    `,
    [
      entry.moderatorId,
      entry.action,
      entry.postId ?? null,
      entry.userId ?? null,
      entry.previousStatus ?? null,
      entry.newStatus ?? null,
      entry.reason ?? null,
      entry.metadata ? JSON.stringify(entry.metadata) : null,
    ]
  );
  return result.rows[0];
};
