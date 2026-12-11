// Notifications Controller: lets authenticated users list their own notifications,
// read the unread count, and mark notifications as read.
import pool from '../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

const MAX_PAGE_LIMIT = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const parsePagination = (query = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    MAX_PAGE_LIMIT,
    Math.max(1, Number.parseInt(query.limit, 10) || 20)
  );
  return { page, limit, offset: (page - 1) * limit };
};

/**
 * @desc    List the authenticated user's notifications (newest first)
 * @route   GET /api/notifications
 * @access  Private
 */
const listNotifications = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { page, limit, offset } = parsePagination(req.query);
  const unreadOnly = req.query.unread === 'true';

  const where = unreadOnly ? 'WHERE n.user_id = $1 AND n.is_read = FALSE' : 'WHERE n.user_id = $1';
  const params = [userId];

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM notifications n ${where};`,
    params
  );
  const total = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT n.id, n.type, n.title, n.message, n.post_id, n.link, n.is_read, n.created_at,
           p.title AS post_title, p.status AS post_status
    FROM notifications n
    LEFT JOIN posts p ON n.post_id = p.id
    ${where}
    ORDER BY n.created_at DESC
    LIMIT $2 OFFSET $3;
    `,
    [...params, limit, offset]
  );

  const totalPages = Math.ceil(total / limit) || 1;
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        notifications: result.rows,
        pagination: {
          total,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
      'Notifications retrieved successfully'
    )
  );
});

/**
 * @desc    Get the authenticated user's unread notification count
 * @route   GET /api/notifications/unread-count
 * @access  Private
 */
const getUnreadCount = asyncHandler(async (req, res) => {
  const result = await pool.query(
    'SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id = $1 AND is_read = FALSE;',
    [req.user.id]
  );
  return res.status(200).json(
    new ApiResponse(200, { unread: result.rows[0]?.unread || 0 }, 'Unread count retrieved')
  );
});

/**
 * @desc    Mark a single notification as read (owner only)
 * @route   PATCH /api/notifications/:id/read
 * @access  Private
 */
const markRead = asyncHandler(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) {
    throw new ApiError(400, 'Invalid notification id.');
  }
  const result = await pool.query(
    `
    UPDATE notifications
    SET is_read = TRUE
    WHERE id = $1 AND user_id = $2
    RETURNING id, is_read;
    `,
    [req.params.id, req.user.id]
  );

  if (result.rows.length === 0) {
    throw new ApiError(404, 'Notification not found.');
  }

  return res.status(200).json(
    new ApiResponse(200, result.rows[0], 'Notification marked as read')
  );
});

/**
 * @desc    Mark all of the authenticated user's notifications as read
 * @route   POST /api/notifications/read-all
 * @access  Private
 */
const markAllRead = asyncHandler(async (req, res) => {
  const result = await pool.query(
    `
    UPDATE notifications
    SET is_read = TRUE
    WHERE user_id = $1 AND is_read = FALSE;
    `,
    [req.user.id]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { marked: result.rowCount },
      'All notifications marked as read'
    )
  );
});

export { listNotifications, getUnreadCount, markRead, markAllRead };
