// Appeal Controller: lets post authors appeal eligible moderation decisions
// (REJECTED or REMOVED posts) and view their own appeal history.
import pool from '../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

const UNIQUE_VIOLATION = '23505';
const APPEALABLE_STATUSES = ['REMOVED', 'REJECTED'];

/**
 * @desc    Submit an appeal for a rejected/removed post (author only)
 * @route   POST /api/posts/:id/appeal
 * @access  Private
 */
const createAppeal = asyncHandler(async (req, res) => {
  const { id: postId } = req.params;
  const { reason } = req.body;
  const userId = req.user.id;

  const postResult = await pool.query(
    'SELECT id, user_id, title, status FROM posts WHERE id = $1;',
    [postId]
  );

  if (postResult.rows.length === 0) {
    throw new ApiError(404, 'Post not found.');
  }

  const post = postResult.rows[0];
  if (post.user_id !== userId) {
    throw new ApiError(403, 'Only the post author can appeal this decision.');
  }
  if (!APPEALABLE_STATUSES.includes(post.status)) {
    throw new ApiError(
      400,
      `This post is not eligible for an appeal (current status: ${post.status}).`
    );
  }

  try {
    const result = await pool.query(
      `
      INSERT INTO appeals (post_id, user_id, reason)
      VALUES ($1, $2, $3)
      RETURNING id, post_id, user_id, reason, status, created_at;
      `,
      [postId, userId, reason.trim()]
    );

    return res.status(201).json(
      new ApiResponse(201, { appeal: result.rows[0] }, 'Appeal submitted successfully')
    );
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) {
      throw new ApiError(409, 'You already have a pending appeal for this post.');
    }
    throw err;
  }
});

/**
 * @desc    List the authenticated user's own appeals
 * @route   GET /api/appeals/mine
 * @access  Private
 */
const listMyAppeals = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM appeals WHERE user_id = $1;',
    [req.user.id]
  );
  const total = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT
      a.id, a.reason, a.status, a.decision_reason, a.decided_at, a.created_at,
      json_build_object('id', p.id, 'title', p.title, 'status', p.status, 'category', p.category) AS post
    FROM appeals a
    INNER JOIN posts p ON a.post_id = p.id
    WHERE a.user_id = $1
    ORDER BY a.created_at DESC
    LIMIT $2 OFFSET $3;
    `,
    [req.user.id, limit, offset]
  );

  const totalPages = Math.ceil(total / limit) || 1;
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        appeals: result.rows,
        pagination: { total, page, limit, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
      },
      'Your appeals retrieved successfully'
    )
  );
});

export { createAppeal, listMyAppeals };
