// Report Controller: lets authenticated users report posts. Report counting and auto-flagging
// (3+ unique reports => FLAGGED) are handled by the trg_report_inserted database trigger.
import pool from '../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { notifyUser, NOTIFICATION_TYPES } from '../services/notifications.js';

const UNIQUE_VIOLATION = '23505';

/**
 * @desc    Report a post
 * @route   POST /api/posts/:id/report
 * @access  Private (Authenticated users, not the post author)
 */
const reportPost = asyncHandler(async (req, res) => {
  const { id: postId } = req.params;
  const { reason, description } = req.body;
  const reporterId = req.user.id;

  // Lock the post row so a concurrent moderator removal cannot leave this report pending.
  const client = await pool.connect();
  let report;
  let post;
  try {
    await client.query('BEGIN');

    const postCheck = await client.query(
      `SELECT id, user_id, status FROM posts WHERE id = $1 AND status NOT IN ('REMOVED', 'REJECTED') FOR UPDATE;`,
      [postId]
    );

    if (postCheck.rows.length === 0) {
      throw new ApiError(404, 'Post not found or has been removed');
    }

    if (postCheck.rows[0].user_id === reporterId) {
      throw new ApiError(403, 'Forbidden: You cannot report your own post.');
    }

    try {
      const insertResult = await client.query(
        `
        INSERT INTO reports (post_id, reporter_id, reason, description)
        VALUES ($1, $2, $3::report_reason, $4)
        RETURNING id, post_id, reason, description, status, created_at;
        `,
        [postId, reporterId, reason, description || null]
      );
      report = insertResult.rows[0];
    } catch (err) {
      if (err.code === UNIQUE_VIOLATION) {
        throw new ApiError(409, 'You have already reported this post.');
      }
      throw err;
    }

    const postResult = await client.query(
      'SELECT id, title, user_id, status, reports_count FROM posts WHERE id = $1;',
      [postId]
    );
    post = postResult.rows[0];

    // Notify the author without revealing the reporter's identity.
    // First report -> "reported"; auto-flag threshold -> "under review".
    if (post.status === 'FLAGGED') {
      await notifyUser(client, {
        userId: post.user_id,
        type: NOTIFICATION_TYPES.POST_HELD,
        title: 'Your post is under review.',
        message: `Your post "${post.title}" has received multiple community reports and is temporarily hidden from the feed while moderators review it.`,
        postId,
        link: `/posts/${postId}`,
      });
    } else if (post.reports_count === 1) {
      await notifyUser(client, {
        userId: post.user_id,
        type: NOTIFICATION_TYPES.POST_REPORTED,
        title: 'Your post was reported',
        message: `A community member reported your post "${post.title}". Moderators will review it.`,
        postId,
        link: `/posts/${postId}`,
      });
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return res.status(201).json(
    new ApiResponse(
      201,
      { report, post },
      'Post reported successfully'
    )
  );
});

export { reportPost };
