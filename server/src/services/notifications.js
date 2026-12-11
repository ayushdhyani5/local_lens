// Notification Service: persistent in-app notifications stored in PostgreSQL.
// Every moderation decision affecting a user must call notifyUser() inside the
// same transaction that performs the action, so notifications are only created
// after the underlying change succeeds.

/**
 * Insert a notification. Pass a transaction `client` when called inside
 * runTransaction so the notification commits atomically with the action.
 * @param {import('pg').PoolClient|import('pg').Pool} db
 */
export const notifyUser = async (
  db,
  { userId, type, title, message, postId = null, link = null }
) => {
  const result = await db.query(
    `
    INSERT INTO notifications (user_id, type, title, message, post_id, link)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id, user_id, type, title, message, post_id, link, is_read, created_at;
    `,
    [userId, type, title, message, postId, link]
  );
  return result.rows[0];
};

/** Notification type constants kept in one place. */
export const NOTIFICATION_TYPES = {
  POST_APPROVED: 'POST_APPROVED',
  POST_REJECTED: 'POST_REJECTED',
  POST_REMOVED: 'POST_REMOVED',
  POST_RESTORED: 'POST_RESTORED',
  POST_HELD: 'POST_HELD',
  POST_REPORTED: 'POST_REPORTED',
  APPEAL_ACCEPTED: 'APPEAL_ACCEPTED',
  APPEAL_REJECTED: 'APPEAL_REJECTED',
  USER_WARNED: 'USER_WARNED',
  USER_SUSPENDED: 'USER_SUSPENDED',
  SUSPENSION_LIFTED: 'SUSPENSION_LIFTED',
};
