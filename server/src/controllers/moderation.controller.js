// Moderation Controller: lets moderators review the report queue, inspect flagged posts,
// approve or remove posts, resolve reports, and penalize user reputation scores.
import pool from '../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

const DEFAULT_REPUTATION_PENALTY = 15;
const DEFAULT_WARN_POINTS = 10;
const MAX_PAGE_LIMIT = 50;
const ALLOWED_REPORT_STATUSES = ['PENDING', 'RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const ALLOWED_RESOLUTION_STATUSES = ['RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const ALLOWED_POST_STATUSES = ['ACTIVE', 'REMOVED', 'FLAGGED'];

const parsePagination = (query = {}) => {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_PAGE_LIMIT)
      : 20;

  return {
    page,
    limit,
    offset: (page - 1) * limit,
  };
};

const buildPagination = (total, page, limit) => {
  const totalPages = Math.ceil(total / limit) || 1;
  return {
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
};

const runTransaction = async (callback) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const validatePenaltyPoints = (points, errorMessage = 'Invalid reputation penalty.') => {
  if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > 100) {
    throw new ApiError(400, errorMessage);
  }
};

const resolvePenaltyPoints = (penalizeAuthor, reputationPenalty) => {
  if (reputationPenalty !== undefined) {
    validatePenaltyPoints(
      reputationPenalty,
      'Invalid reputation penalty. Must be an integer between 1 and 100.'
    );
    return reputationPenalty;
  }
  return penalizeAuthor ? DEFAULT_REPUTATION_PENALTY : 0;
};

/**
 * Recalculate posts.reports_count from remaining PENDING reports so counts stay consistent.
 */
const syncPendingReportsCount = async (client, postId) => {
  const result = await client.query(
    `
    UPDATE posts
    SET reports_count = (
      SELECT COUNT(*)::int
      FROM reports
      WHERE post_id = $1 AND status = 'PENDING'
    )
    WHERE id = $1
    RETURNING reports_count;
    `,
    [postId]
  );

  return result.rows[0]?.reports_count ?? 0;
};

/**
 * Decrease a user's reputation_score within [0, 100] and record an audit row in user_warnings.
 * Blocks penalties against moderator accounts.
 */
const applyReputationPenalty = async (
  client,
  targetUserId,
  points,
  moderatorId,
  reason = null
) => {
  validatePenaltyPoints(points);

  const userResult = await client.query(
    'SELECT id, name, role, reputation_score, is_verified FROM users WHERE id = $1 FOR UPDATE;',
    [targetUserId]
  );

  if (userResult.rows.length === 0) {
    throw new ApiError(404, 'User not found.');
  }

  const targetUser = userResult.rows[0];
  if (targetUser.role === 'MODERATOR') {
    throw new ApiError(403, 'Cannot penalize reputation of a moderator account.');
  }

  const updatedUser = await client.query(
    `
    UPDATE users
    SET reputation_score = GREATEST(0, reputation_score - $2)
    WHERE id = $1
    RETURNING id, name, role, reputation_score, is_verified;
    `,
    [targetUserId, points]
  );

  const normalizedReason = typeof reason === 'string' ? reason.trim() || null : null;

  const warningResult = await client.query(
    `
    INSERT INTO user_warnings (user_id, moderator_id, reason, points_deducted)
    VALUES ($1, $2, $3, $4)
    RETURNING id, user_id, moderator_id, reason, points_deducted, created_at;
    `,
    [targetUserId, moderatorId, normalizedReason, points]
  );

  return {
    user: updatedUser.rows[0],
    warning: warningResult.rows[0],
  };
};

/**
 * @desc    List reports by status with post and reporter details
 * @route   GET /api/moderation/reports
 * @access  Private (MODERATOR)
 */
const listReports = asyncHandler(async (req, res) => {
  const status = req.query.status || 'PENDING';
  if (!ALLOWED_REPORT_STATUSES.includes(status)) {
    throw new ApiError(
      400,
      `Invalid status. Must be one of: ${ALLOWED_REPORT_STATUSES.join(', ')}`
    );
  }

  const { page, limit, offset } = parsePagination(req.query);

  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM reports WHERE status = $1::report_status;',
    [status]
  );
  const totalReports = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT
      r.id,
      r.reason,
      r.description,
      r.status,
      r.reviewed_by,
      r.reviewed_at,
      r.created_at,
      json_build_object(
        'id', p.id,
        'title', p.title,
        'content', p.content,
        'category', p.category,
        'locality_name', p.locality_name,
        'status', p.status,
        'reports_count', p.reports_count,
        'author_id', p.user_id
      ) AS post,
      json_build_object('id', u.id, 'name', u.name) AS reporter
    FROM reports r
    INNER JOIN posts p ON r.post_id = p.id
    INNER JOIN users u ON r.reporter_id = u.id
    WHERE r.status = $1::report_status
    ORDER BY r.created_at DESC
    LIMIT $2 OFFSET $3;
    `,
    [status, limit, offset]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        reports: result.rows,
        pagination: buildPagination(totalReports, page, limit),
      },
      'Reports retrieved successfully'
    )
  );
});

/**
 * @desc    Get all flagged posts awaiting moderator review, including their reports
 * @route   GET /api/moderation/posts/flagged
 * @access  Private (MODERATOR)
 */
const listFlaggedPosts = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM posts WHERE status = 'FLAGGED';`
  );
  const totalFlagged = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT
      p.id,
      p.title,
      p.content,
      p.category,
      p.locality_name,
      p.image_url,
      p.status,
      p.event_date,
      p.expires_at,
      p.confirmations_count,
      p.reports_count,
      p.created_at,
      p.updated_at,
      json_build_object(
        'id', u.id,
        'name', u.name,
        'reputation_score', u.reputation_score,
        'is_verified', u.is_verified
      ) AS author,
      COALESCE(
        (
          SELECT json_agg(
            json_build_object(
              'id', r.id,
              'reason', r.reason,
              'description', r.description,
              'status', r.status,
              'created_at', r.created_at,
              'reporter', json_build_object('id', ru.id, 'name', ru.name)
            )
            ORDER BY r.created_at DESC
          )
          FROM reports r
          INNER JOIN users ru ON r.reporter_id = ru.id
          WHERE r.post_id = p.id
        ),
        '[]'::json
      ) AS reports
    FROM posts p
    INNER JOIN users u ON p.user_id = u.id
    WHERE p.status = 'FLAGGED'
    ORDER BY p.reports_count DESC, p.created_at DESC
    LIMIT $1 OFFSET $2;
    `,
    [limit, offset]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        posts: result.rows,
        pagination: buildPagination(totalFlagged, page, limit),
      },
      'Flagged posts retrieved successfully'
    )
  );
});

/**
 * @desc    Update a post's moderation status (ACTIVE to approve, REMOVED to remove, or FLAGGED)
 * @route   PATCH /api/moderation/posts/:id/status
 * @access  Private (MODERATOR)
 */
const updatePostStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, penalize_author, reputation_penalty } = req.body;
  const moderatorId = req.user.id;

  if (!ALLOWED_POST_STATUSES.includes(status)) {
    throw new ApiError(
      400,
      `Invalid status. Must be one of: ${ALLOWED_POST_STATUSES.join(', ')}`
    );
  }

  const penaltyPoints =
    status === 'ACTIVE' ? 0 : resolvePenaltyPoints(penalize_author, reputation_penalty);

  const data = await runTransaction(async (client) => {
    const postResult = await client.query(
      'SELECT id, user_id, status, reports_count FROM posts WHERE id = $1 FOR UPDATE;',
      [id]
    );

    if (postResult.rows.length === 0) {
      throw new ApiError(404, 'Post not found.');
    }

    const existingPost = postResult.rows[0];
    if (existingPost.status === status) {
      throw new ApiError(409, `Post is already ${status}.`);
    }

    if (status === 'ACTIVE') {
      // Mark pending reports dismissed with reviewer metadata before restoring the post.
      await client.query(
        `
        UPDATE reports
        SET status = 'RESOLVED_DISMISSED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
        WHERE post_id = $1 AND status = 'PENDING';
        `,
        [id, moderatorId]
      );
      await client.query(
        `UPDATE posts SET status = 'ACTIVE', reports_count = 0 WHERE id = $1;`,
        [id]
      );
    } else if (status === 'REMOVED') {
      await client.query(
        `UPDATE posts SET status = 'REMOVED' WHERE id = $1;`,
        [id]
      );
      await client.query(
        `
        UPDATE reports
        SET status = 'RESOLVED_REMOVED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
        WHERE post_id = $1 AND status = 'PENDING';
        `,
        [id, moderatorId]
      );
      await syncPendingReportsCount(client, id);
    } else {
      await client.query(
        `UPDATE posts SET status = 'FLAGGED' WHERE id = $1;`,
        [id]
      );
    }

    let penaltyResult = null;
    if (penaltyPoints > 0) {
      penaltyResult = await applyReputationPenalty(
        client,
        existingPost.user_id,
        penaltyPoints,
        moderatorId,
        `Post ${status.toLowerCase()} by moderator (${id})`
      );
    }

    const updatedPostResult = await client.query(
      `
      SELECT
        p.id, p.user_id, p.title, p.content, p.category, p.locality_name,
        p.image_url, p.status, p.event_date, p.expires_at,
        p.confirmations_count, p.reports_count, p.created_at, p.updated_at,
        json_build_object(
          'id', u.id,
          'name', u.name,
          'reputation_score', u.reputation_score,
          'is_verified', u.is_verified
        ) AS author
      FROM posts p
      INNER JOIN users u ON p.user_id = u.id
      WHERE p.id = $1;
      `,
      [id]
    );

    return {
      post: updatedPostResult.rows[0],
      ...(penaltyResult && {
        reputationPenaltyApplied: penaltyPoints,
        warning: penaltyResult.warning,
      }),
    };
  });

  return res.status(200).json(
    new ApiResponse(200, data, `Post status updated to ${status}`)
  );
});

/**
 * @desc    Resolve a pending report. RESOLVED_REMOVED removes the post and resolves all of its
 *          pending reports; RESOLVED_DISMISSED resolves this report (and restores FLAGGED posts if none remain).
 * @route   PATCH /api/moderation/reports/:id
 * @access  Private (MODERATOR)
 */
const resolveReport = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, penalize_author, reputation_penalty } = req.body;
  const moderatorId = req.user.id;

  if (!ALLOWED_RESOLUTION_STATUSES.includes(status)) {
    throw new ApiError(
      400,
      `Invalid resolution status. Must be one of: ${ALLOWED_RESOLUTION_STATUSES.join(', ')}`
    );
  }

  const penaltyPoints =
    status === 'RESOLVED_REMOVED'
      ? resolvePenaltyPoints(penalize_author, reputation_penalty)
      : 0;

  const data = await runTransaction(async (client) => {
    // Look up post_id first so we always acquire row locks in canonical order: posts -> reports.
    const reportLookup = await client.query(
      'SELECT post_id FROM reports WHERE id = $1;',
      [id]
    );

    if (reportLookup.rows.length === 0) {
      throw new ApiError(404, 'Report not found.');
    }

    const postResult = await client.query(
      'SELECT id, user_id, status FROM posts WHERE id = $1 FOR UPDATE;',
      [reportLookup.rows[0].post_id]
    );

    if (postResult.rows.length === 0) {
      throw new ApiError(404, 'Associated post not found.');
    }
    const targetPost = postResult.rows[0];

    const reportResult = await client.query(
      'SELECT id, post_id, status FROM reports WHERE id = $1 FOR UPDATE;',
      [id]
    );

    if (reportResult.rows.length === 0) {
      throw new ApiError(404, 'Report not found.');
    }

    const report = reportResult.rows[0];
    if (report.status !== 'PENDING') {
      throw new ApiError(409, `Report has already been resolved (${report.status}).`);
    }

    let penaltyResult = null;

    if (status === 'RESOLVED_REMOVED') {
      await client.query(
        `UPDATE posts SET status = 'REMOVED' WHERE id = $1;`,
        [report.post_id]
      );
      await client.query(
        `
        UPDATE reports
        SET status = 'RESOLVED_REMOVED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
        WHERE post_id = $1 AND status = 'PENDING';
        `,
        [report.post_id, moderatorId]
      );
      await syncPendingReportsCount(client, report.post_id);

      if (penaltyPoints > 0) {
        penaltyResult = await applyReputationPenalty(
          client,
          targetPost.user_id,
          penaltyPoints,
          moderatorId,
          `Report ${id} resolved with post removal`
        );
      }
    } else {
      await client.query(
        `
        UPDATE reports
        SET status = 'RESOLVED_DISMISSED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [id, moderatorId]
      );

      const remainingPending = await syncPendingReportsCount(client, report.post_id);

      if (targetPost.status === 'FLAGGED' && remainingPending === 0) {
        await client.query(
          `UPDATE posts SET status = 'ACTIVE' WHERE id = $1;`,
          [report.post_id]
        );
      }
    }

    const updatedResult = await client.query(
      `
      SELECT
        r.id, r.post_id, r.reason, r.description, r.status, r.reviewed_by, r.reviewed_at, r.created_at,
        json_build_object('id', p.id, 'status', p.status, 'reports_count', p.reports_count) AS post
      FROM reports r
      INNER JOIN posts p ON r.post_id = p.id
      WHERE r.id = $1;
      `,
      [id]
    );

    return {
      report: updatedResult.rows[0],
      ...(penaltyResult && {
        author: {
          id: penaltyResult.user.id,
          reputation_score: penaltyResult.user.reputation_score,
        },
        reputationPenaltyApplied: penaltyPoints,
        warning: penaltyResult.warning,
      }),
    };
  });

  return res.status(200).json(
    new ApiResponse(200, data, 'Report resolved successfully')
  );
});

/**
 * @desc    Warn a user, decrease their reputation score, and record the warning in user_warnings
 * @route   POST /api/moderation/users/:id/warn
 * @access  Private (MODERATOR)
 */
const warnUser = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { points = DEFAULT_WARN_POINTS, reason } = req.body;
  const moderatorId = req.user.id;

  if (id === moderatorId) {
    throw new ApiError(400, 'You cannot warn your own account.');
  }

  validatePenaltyPoints(
    points,
    'Invalid warning points. Must be an integer between 1 and 100.'
  );

  const { user, warning } = await runTransaction((client) =>
    applyReputationPenalty(client, id, points, moderatorId, reason)
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        user,
        warning,
        penaltyApplied: points,
      },
      `User warned and reputation reduced by ${points} points`
    )
  );
});

/**
 * @desc    Get paginated warning history for a user
 * @route   GET /api/moderation/users/:id/warnings
 * @access  Private (MODERATOR)
 */
const listUserWarnings = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { page, limit, offset } = parsePagination(req.query);

  const userCheck = await pool.query(
    'SELECT id, name, role, reputation_score, is_verified FROM users WHERE id = $1;',
    [id]
  );

  if (userCheck.rows.length === 0) {
    throw new ApiError(404, 'User not found.');
  }

  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM user_warnings WHERE user_id = $1;',
    [id]
  );
  const totalWarnings = countResult.rows[0]?.total || 0;

  const warningsResult = await pool.query(
    `
    SELECT
      w.id,
      w.user_id,
      w.reason,
      w.points_deducted,
      w.created_at,
      json_build_object('id', m.id, 'name', m.name) AS moderator
    FROM user_warnings w
    INNER JOIN users m ON w.moderator_id = m.id
    WHERE w.user_id = $1
    ORDER BY w.created_at DESC
    LIMIT $2 OFFSET $3;
    `,
    [id, limit, offset]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        user: userCheck.rows[0],
        warnings: warningsResult.rows,
        pagination: buildPagination(totalWarnings, page, limit),
      },
      'User warnings retrieved successfully'
    )
  );
});

export {
  listReports,
  listFlaggedPosts,
  updatePostStatus,
  resolveReport,
  warnUser,
  listUserWarnings,
};
