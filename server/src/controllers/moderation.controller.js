// Moderation Controller: lets moderators review the report queue, inspect flagged posts,
// approve or remove posts, resolve reports, and penalize user reputation scores.
import pool from '../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { notifyUser, NOTIFICATION_TYPES } from '../services/notifications.js';
import { recordAction, AUDIT_ACTIONS } from '../services/audit.js';

const DEFAULT_REPUTATION_PENALTY = 15;
const DEFAULT_WARN_POINTS = 10;
const MAX_PAGE_LIMIT = 50;
const ALLOWED_REPORT_STATUSES = ['PENDING', 'RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const ALLOWED_RESOLUTION_STATUSES = ['RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const ALLOWED_POST_STATUSES = ['ACTIVE', 'REMOVED', 'FLAGGED', 'REJECTED'];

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

  await notifyUser(client, {
    userId: targetUserId,
    type: NOTIFICATION_TYPES.USER_WARNED,
    title: 'Moderation warning',
    message: `You received a moderation warning and lost ${points} reputation points.${normalizedReason ? ` Reason: ${normalizedReason}` : ''}`,
    link: '/profile',
  });

  await recordAction(client, {
    moderatorId,
    action: AUDIT_ACTIONS.USER_WARNED,
    userId: targetUserId,
    reason: normalizedReason,
    metadata: { points_deducted: points, warning_id: warningResult.rows[0].id },
  });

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

  const conditions = ['r.status = $1::report_status'];
  const params = [status];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (req.query.reason) conditions.push(`r.reason = ${addParam(req.query.reason)}::report_reason`);
  if (req.query.category) conditions.push(`p.category = ${addParam(req.query.category)}::post_category`);
  if (req.query.date_from) conditions.push(`r.created_at >= ${addParam(req.query.date_from)}`);
  if (req.query.date_to) conditions.push(`r.created_at <= ${addParam(req.query.date_to)}`);
  if (req.query.search) {
    const searchParam = addParam(req.query.search);
    conditions.push(`(p.title ILIKE '%' || ${searchParam} || '%' OR p.content ILIKE '%' || ${searchParam} || '%')`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM reports r INNER JOIN posts p ON r.post_id = p.id ${whereClause};`,
    params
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
    ${whereClause}
    ORDER BY r.created_at DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2};
    `,
    [...params, limit, offset]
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

  const conditions = [];
  const params = [];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  // Default queue shows held posts; moderators can also pull up REMOVED/REJECTED
  // posts to restore them.
  if (req.query.status) {
    conditions.push(`p.status = ${addParam(req.query.status)}::post_status`);
  } else {
    conditions.push(`p.status IN ('FLAGGED', 'PENDING_REVIEW')`);
  }
  if (req.query.category) conditions.push(`p.category = ${addParam(req.query.category)}::post_category`);
  if (req.query.date_from) conditions.push(`p.created_at >= ${addParam(req.query.date_from)}`);
  if (req.query.date_to) conditions.push(`p.created_at <= ${addParam(req.query.date_to)}`);
  if (req.query.search) {
    const searchParam = addParam(req.query.search);
    conditions.push(`(p.title ILIKE '%' || ${searchParam} || '%' OR p.content ILIKE '%' || ${searchParam} || '%')`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM posts p ${whereClause};`,
    params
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
      p.screening,
      p.screened_at,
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
    ${whereClause}
    ORDER BY (p.status IN ('FLAGGED', 'PENDING_REVIEW') AND p.category = 'ALERT') DESC,
             p.moderated_at DESC NULLS LAST,
             p.reports_count DESC,
             p.created_at DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2};
    `,
    [...params, limit, offset]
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
  const { status, reason, penalize_author, reputation_penalty } = req.body;
  const moderatorId = req.user.id;

  if (!ALLOWED_POST_STATUSES.includes(status)) {
    throw new ApiError(
      400,
      `Invalid status. Must be one of: ${ALLOWED_POST_STATUSES.join(', ')}`
    );
  }

  const normalizedReason = typeof reason === 'string' ? reason.trim() || null : null;
  if ((status === 'REMOVED' || status === 'REJECTED') && !normalizedReason) {
    throw new ApiError(400, 'A reason is required when removing or rejecting a post.');
  }

  const penaltyPoints =
    status === 'ACTIVE' || status === 'FLAGGED'
      ? 0
      : resolvePenaltyPoints(penalize_author, reputation_penalty);

  const data = await runTransaction(async (client) => {
    const postResult = await client.query(
      'SELECT id, user_id, title, category, status, reports_count FROM posts WHERE id = $1 FOR UPDATE;',
      [id]
    );

    if (postResult.rows.length === 0) {
      throw new ApiError(404, 'Post not found.');
    }

    const existingPost = postResult.rows[0];
    const previousStatus = existingPost.status;
    if (previousStatus === status) {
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
        `UPDATE posts SET status = 'ACTIVE', reports_count = 0, moderation_reason = NULL, moderated_by = NULL, moderated_at = NULL WHERE id = $1;`,
        [id]
      );
    } else if (status === 'REMOVED' || status === 'REJECTED') {
      // Both decisions hide the post from the feed; REMOVED takes it down,
      // REJECTED means it was not approved after review.
      await client.query(
        `UPDATE posts SET status = $2::post_status, moderation_reason = $3, moderated_by = $4, moderated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
        [id, status, normalizedReason, moderatorId]
      );
      if (status === 'REMOVED') {
        await client.query(
          `
          UPDATE reports
          SET status = 'RESOLVED_REMOVED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
          WHERE post_id = $1 AND status = 'PENDING';
          `,
          [id, moderatorId]
        );
      } else {
        // A rejected post was never approved; pending reports are dismissed
        // because the post itself is already out of the feed.
        await client.query(
          `
          UPDATE reports
          SET status = 'RESOLVED_DISMISSED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
          WHERE post_id = $1 AND status = 'PENDING';
          `,
          [id, moderatorId]
        );
      }
      await syncPendingReportsCount(client, id);
    } else {
      await client.query(
        `UPDATE posts SET status = 'FLAGGED', moderation_reason = $2, moderated_by = $3, moderated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
        [id, normalizedReason, moderatorId]
      );
    }

    // Notify the author and record the audit entry inside the same transaction.
    const postLink = `/posts/${id}`;
    const appealHint = ' You can appeal this decision from your profile.';
    if (status === 'ACTIVE') {
      const restored = ['REMOVED', 'REJECTED'].includes(previousStatus);
      await notifyUser(client, {
        userId: existingPost.user_id,
        type: restored ? NOTIFICATION_TYPES.POST_RESTORED : NOTIFICATION_TYPES.POST_APPROVED,
        title: restored ? 'Your post has been restored!' : 'Your post has been approved!',
        message: restored
          ? `Your post "${existingPost.title}" has been approved after further review and is visible again on LocalLens.`
          : `Your post "${existingPost.title}" has been reviewed and approved by the Local Lens moderation team. It is now visible to other users.`,
        postId: id,
        link: postLink,
      });
      await recordAction(client, {
        moderatorId,
        action: restored ? AUDIT_ACTIONS.POST_RESTORED : AUDIT_ACTIONS.POST_APPROVED,
        postId: id,
        userId: existingPost.user_id,
        previousStatus,
        newStatus: status,
        reason: normalizedReason,
      });
    } else if (status === 'REMOVED') {
      await notifyUser(client, {
        userId: existingPost.user_id,
        type: NOTIFICATION_TYPES.POST_REMOVED,
        title: 'Your post has been removed.',
        message: `Your post "${existingPost.title}" has been removed following moderation review.${normalizedReason ? ` Reason: ${normalizedReason}` : ''}${appealHint}`,
        postId: id,
        link: '/profile',
      });
      await recordAction(client, {
        moderatorId,
        action: AUDIT_ACTIONS.POST_REMOVED,
        postId: id,
        userId: existingPost.user_id,
        previousStatus,
        newStatus: status,
        reason: normalizedReason,
      });
    } else if (status === 'REJECTED') {
      await notifyUser(client, {
        userId: existingPost.user_id,
        type: NOTIFICATION_TYPES.POST_REJECTED,
        title: 'Your post was not approved.',
        message: `Your post "${existingPost.title}" was not approved after moderation review.${normalizedReason ? ` Reason: ${normalizedReason}` : ''}${appealHint}`,
        postId: id,
        link: '/profile',
      });
      await recordAction(client, {
        moderatorId,
        action: AUDIT_ACTIONS.POST_REJECTED,
        postId: id,
        userId: existingPost.user_id,
        previousStatus,
        newStatus: status,
        reason: normalizedReason,
      });
    } else {
      await notifyUser(client, {
        userId: existingPost.user_id,
        type: NOTIFICATION_TYPES.POST_HELD,
        title: 'Your post is under review.',
        message: `Your post "${existingPost.title}" has been temporarily held for moderation review and is hidden from the feed until a moderator decides.`,
        postId: id,
        link: postLink,
      });
      await recordAction(client, {
        moderatorId,
        action: AUDIT_ACTIONS.POST_FLAGGED,
        postId: id,
        userId: existingPost.user_id,
        previousStatus,
        newStatus: status,
        reason: normalizedReason,
      });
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
  const { status, reason, penalize_author, reputation_penalty } = req.body;
  const moderatorId = req.user.id;
  const normalizedReason = typeof reason === 'string' ? reason.trim() || null : null;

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
      'SELECT id, user_id, title, status FROM posts WHERE id = $1 FOR UPDATE;',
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
        `UPDATE posts SET status = 'REMOVED', moderation_reason = $2, moderated_by = $3, moderated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
        [report.post_id, normalizedReason, moderatorId]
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

      await notifyUser(client, {
        userId: targetPost.user_id,
        type: NOTIFICATION_TYPES.POST_REMOVED,
        title: 'Your post has been removed.',
        message: `Your post "${targetPost.title}" has been removed following moderation review.${normalizedReason ? ` Reason: ${normalizedReason}` : ''} You can appeal this decision from your profile.`,
        postId: report.post_id,
        link: '/profile',
      });
      await recordAction(client, {
        moderatorId,
        action: AUDIT_ACTIONS.POST_REMOVED,
        postId: report.post_id,
        userId: targetPost.user_id,
        previousStatus: targetPost.status,
        newStatus: 'REMOVED',
        reason: normalizedReason,
        metadata: { report_id: id },
      });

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
          `UPDATE posts SET status = 'ACTIVE', reports_count = 0, moderation_reason = NULL, moderated_by = NULL, moderated_at = NULL WHERE id = $1;`,
          [report.post_id]
        );
        await notifyUser(client, {
          userId: targetPost.user_id,
          type: NOTIFICATION_TYPES.POST_APPROVED,
          title: 'Your post has been approved!',
          message: `Your post "${targetPost.title}" has been reviewed and approved by the Local Lens moderation team. It is now visible to other users.`,
          postId: report.post_id,
          link: `/posts/${report.post_id}`,
        });
        await recordAction(client, {
          moderatorId,
          action: AUDIT_ACTIONS.POST_APPROVED,
          postId: report.post_id,
          userId: targetPost.user_id,
          previousStatus: 'FLAGGED',
          newStatus: 'ACTIVE',
          reason: 'Pending reports dismissed',
        });
      }

      await recordAction(client, {
        moderatorId,
        action: AUDIT_ACTIONS.REPORT_DISMISSED,
        postId: report.post_id,
        userId: targetPost.user_id,
        reason: normalizedReason,
        metadata: { report_id: id },
      });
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

/**
 * @desc    Dashboard overview statistics + recent moderation actions
 * @route   GET /api/moderation/stats
 * @access  Private (MODERATOR)
 */
const getStats = asyncHandler(async (req, res) => {
  const statsResult = await pool.query(
    `
    SELECT
      (SELECT COUNT(*)::int FROM reports) AS total_reports,
      (SELECT COUNT(*)::int FROM reports WHERE status = 'PENDING') AS pending_reports,
      (SELECT COUNT(*)::int FROM posts WHERE status IN ('FLAGGED', 'PENDING_REVIEW')) AS flagged_posts,
      (SELECT COUNT(*)::int FROM posts WHERE status = 'ACTIVE') AS active_posts,
      (SELECT COUNT(*)::int FROM posts WHERE status = 'REMOVED') AS removed_posts,
      (SELECT COUNT(*)::int FROM posts WHERE status = 'REJECTED') AS rejected_posts,
      (SELECT COUNT(*)::int FROM posts WHERE category = 'ALERT' AND status IN ('FLAGGED', 'PENDING_REVIEW')) AS pending_alerts,
      (SELECT COUNT(*)::int FROM users WHERE suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended_users,
      (SELECT COUNT(*)::int FROM appeals WHERE status = 'PENDING') AS pending_appeals;
    `
  );

  const recentResult = await pool.query(
    `
    SELECT
      a.id, a.action, a.previous_status, a.new_status, a.reason, a.created_at,
      json_build_object('id', m.id, 'name', m.name) AS moderator,
      json_build_object('id', p.id, 'title', p.title) AS post,
      json_build_object('id', u.id, 'name', u.name, 'email', u.email) AS user
    FROM moderation_actions a
    LEFT JOIN users m ON a.moderator_id = m.id
    LEFT JOIN posts p ON a.post_id = p.id
    LEFT JOIN users u ON a.user_id = u.id
    ORDER BY a.created_at DESC
    LIMIT 10;
    `
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { stats: statsResult.rows[0], recentActions: recentResult.rows },
      'Moderation statistics retrieved successfully'
    )
  );
});

/**
 * @desc    Paginated moderation audit log with filters
 * @route   GET /api/moderation/audit
 * @access  Private (MODERATOR)
 */
const listAuditActions = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);

  const conditions = [];
  const params = [];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (req.query.action) conditions.push(`a.action = ${addParam(req.query.action)}`);
  if (req.query.moderator_id) conditions.push(`a.moderator_id = ${addParam(req.query.moderator_id)}::uuid`);
  if (req.query.post_id) conditions.push(`a.post_id = ${addParam(req.query.post_id)}::uuid`);
  if (req.query.user_id) conditions.push(`a.user_id = ${addParam(req.query.user_id)}::uuid`);
  if (req.query.date_from) conditions.push(`a.created_at >= ${addParam(req.query.date_from)}`);
  if (req.query.date_to) conditions.push(`a.created_at <= ${addParam(req.query.date_to)}`);

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM moderation_actions a ${whereClause};`,
    params
  );
  const total = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT
      a.id, a.action, a.previous_status, a.new_status, a.reason, a.metadata, a.created_at,
      json_build_object('id', m.id, 'name', m.name) AS moderator,
      json_build_object('id', p.id, 'title', p.title) AS post,
      json_build_object('id', u.id, 'name', u.name, 'email', u.email) AS user
    FROM moderation_actions a
    LEFT JOIN users m ON a.moderator_id = m.id
    LEFT JOIN posts p ON a.post_id = p.id
    LEFT JOIN users u ON a.user_id = u.id
    ${whereClause}
    ORDER BY a.created_at DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2};
    `,
    [...params, limit, offset]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { actions: result.rows, pagination: buildPagination(total, page, limit) },
      'Moderation audit log retrieved successfully'
    )
  );
});

/**
 * @desc    Temporarily suspend a user
 * @route   POST /api/moderation/users/:id/suspension
 * @access  Private (MODERATOR)
 */
const suspendUser = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason, duration_hours } = req.body;
  const moderatorId = req.user.id;

  if (id === moderatorId) {
    throw new ApiError(400, 'You cannot suspend your own account.');
  }

  const data = await runTransaction(async (client) => {
    const userResult = await client.query(
      'SELECT id, name, email, role, suspended_until FROM users WHERE id = $1 FOR UPDATE;',
      [id]
    );
    if (userResult.rows.length === 0) throw new ApiError(404, 'User not found.');
    const target = userResult.rows[0];
    if (target.role === 'MODERATOR') {
      throw new ApiError(403, 'Moderator accounts cannot be suspended.');
    }
    if (target.suspended_until && new Date(target.suspended_until) > new Date()) {
      throw new ApiError(409, 'User is already suspended.');
    }

    const suspendResult = await client.query(
      `
      UPDATE users
      SET suspended_until = NOW() + ($2 || ' hours')::interval,
          suspension_reason = $3,
          suspended_by = $4
      WHERE id = $1
      RETURNING id, name, email, role, reputation_score, suspended_until, suspension_reason;
      `,
      [id, duration_hours, reason.trim(), moderatorId]
    );

    await notifyUser(client, {
      userId: id,
      type: NOTIFICATION_TYPES.USER_SUSPENDED,
      title: 'Your account has been suspended',
      message: `Your LocalLens account has been temporarily suspended until ${new Date(suspendResult.rows[0].suspended_until).toLocaleString()}. Reason: ${reason.trim()}`,
      link: '/profile',
    });

    await recordAction(client, {
      moderatorId,
      action: AUDIT_ACTIONS.USER_SUSPENDED,
      userId: id,
      reason: reason.trim(),
      metadata: { duration_hours, suspended_until: suspendResult.rows[0].suspended_until },
    });

    return { user: suspendResult.rows[0] };
  });

  return res.status(200).json(new ApiResponse(200, data, 'User suspended successfully'));
});

/**
 * @desc    Lift an active suspension early
 * @route   DELETE /api/moderation/users/:id/suspension
 * @access  Private (MODERATOR)
 */
const liftSuspension = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const moderatorId = req.user.id;

  const data = await runTransaction(async (client) => {
    const userResult = await client.query(
      'SELECT id, name, role, suspended_until FROM users WHERE id = $1 FOR UPDATE;',
      [id]
    );
    if (userResult.rows.length === 0) throw new ApiError(404, 'User not found.');
    const target = userResult.rows[0];
    if (!target.suspended_until || new Date(target.suspended_until) <= new Date()) {
      throw new ApiError(409, 'User does not have an active suspension.');
    }

    const updated = await client.query(
      `
      UPDATE users
      SET suspended_until = NULL, suspension_reason = NULL, suspended_by = NULL
      WHERE id = $1
      RETURNING id, name, email, role, reputation_score, suspended_until, suspension_reason;
      `,
      [id]
    );

    await notifyUser(client, {
      userId: id,
      type: NOTIFICATION_TYPES.SUSPENSION_LIFTED,
      title: 'Your suspension has been lifted',
      message: 'A moderator has lifted the suspension on your LocalLens account. You can post again.',
      link: '/profile',
    });

    await recordAction(client, {
      moderatorId,
      action: AUDIT_ACTIONS.SUSPENSION_LIFTED,
      userId: id,
      reason: null,
    });

    return { user: updated.rows[0] };
  });

  return res.status(200).json(new ApiResponse(200, data, 'Suspension lifted'));
});

/**
 * @desc    List appeals (moderator queue)
 * @route   GET /api/moderation/appeals
 * @access  Private (MODERATOR)
 */
const listAppeals = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const status = req.query.status || 'PENDING';
  if (!['PENDING', 'ACCEPTED', 'REJECTED'].includes(status)) {
    throw new ApiError(400, 'Invalid appeal status.');
  }

  const params = [status];
  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM appeals WHERE status = $1;',
    params
  );
  const total = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT
      a.id, a.reason, a.status, a.decision_reason, a.decided_at, a.created_at,
      json_build_object('id', p.id, 'title', p.title, 'status', p.status, 'category', p.category) AS post,
      json_build_object('id', u.id, 'name', u.name, 'email', u.email) AS appellant,
      json_build_object('id', m.id, 'name', m.name) AS decided_by
    FROM appeals a
    INNER JOIN posts p ON a.post_id = p.id
    INNER JOIN users u ON a.user_id = u.id
    LEFT JOIN users m ON a.moderator_id = m.id
    WHERE a.status = $1
    ORDER BY a.created_at ASC
    LIMIT $2 OFFSET $3;
    `,
    [...params, limit, offset]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { appeals: result.rows, pagination: buildPagination(total, page, limit) },
      'Appeals retrieved successfully'
    )
  );
});

/**
 * @desc    Accept or reject an appeal. Accepting restores the post to ACTIVE.
 * @route   POST /api/moderation/appeals/:id/decision
 * @access  Private (MODERATOR)
 */
const decideAppeal = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { decision, reason } = req.body;
  const moderatorId = req.user.id;
  const normalizedReason = typeof reason === 'string' ? reason.trim() || null : null;

  const data = await runTransaction(async (client) => {
    const appealResult = await client.query(
      `
      SELECT a.id, a.post_id, a.user_id, a.status, p.title, p.status AS post_status
      FROM appeals a
      INNER JOIN posts p ON a.post_id = p.id
      WHERE a.id = $1
      FOR UPDATE OF a;
      `,
      [id]
    );

    if (appealResult.rows.length === 0) throw new ApiError(404, 'Appeal not found.');
    const appeal = appealResult.rows[0];
    if (appeal.status !== 'PENDING') {
      throw new ApiError(409, `Appeal has already been decided (${appeal.status}).`);
    }

    await client.query(
      `
      UPDATE appeals
      SET status = $2, moderator_id = $3, decision_reason = $4, decided_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [id, decision, moderatorId, normalizedReason]
    );

    let restoredPost = null;
    if (decision === 'ACCEPTED' && ['REMOVED', 'REJECTED'].includes(appeal.post_status)) {
      const postResult = await client.query(
        `
        UPDATE posts
        SET status = 'ACTIVE', reports_count = 0,
            moderation_reason = NULL, moderated_by = NULL, moderated_at = NULL
        WHERE id = $1
        RETURNING id, title;
        `,
        [appeal.post_id]
      );
      restoredPost = postResult.rows[0];
    }

    const accepted = decision === 'ACCEPTED';
    await notifyUser(client, {
      userId: appeal.user_id,
      type: accepted ? NOTIFICATION_TYPES.APPEAL_ACCEPTED : NOTIFICATION_TYPES.APPEAL_REJECTED,
      title: accepted ? 'Your appeal was accepted!' : 'Your appeal was not accepted',
      message: accepted
        ? `Your appeal for "${appeal.title}" was accepted.${restoredPost ? ' The post is visible on LocalLens again.' : ''}${normalizedReason ? ` Moderator note: ${normalizedReason}` : ''}`
        : `Your appeal for "${appeal.title}" was reviewed and not accepted.${normalizedReason ? ` Reason: ${normalizedReason}` : ''}`,
      postId: appeal.post_id,
      link: accepted ? `/posts/${appeal.post_id}` : '/profile',
    });

    await recordAction(client, {
      moderatorId,
      action: accepted ? AUDIT_ACTIONS.APPEAL_ACCEPTED : AUDIT_ACTIONS.APPEAL_REJECTED,
      postId: appeal.post_id,
      userId: appeal.user_id,
      previousStatus: appeal.post_status,
      newStatus: restoredPost ? 'ACTIVE' : appeal.post_status,
      reason: normalizedReason,
      metadata: { appeal_id: id },
    });

    return {
      appeal: {
        id,
        status: decision,
        decision_reason: normalizedReason,
        decided_at: new Date().toISOString(),
        post: { id: appeal.post_id, title: appeal.title, restored: !!restoredPost },
      },
    };
  });

  return res.status(200).json(new ApiResponse(200, data, `Appeal ${decision.toLowerCase()} successfully`));
});

/**
 * @desc    List all warnings across users (moderator view)
 * @route   GET /api/moderation/warnings
 * @access  Private (MODERATOR)
 */
const listWarnings = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);

  const countResult = await pool.query('SELECT COUNT(*)::int AS total FROM user_warnings;');
  const total = countResult.rows[0]?.total || 0;

  const result = await pool.query(
    `
    SELECT
      w.id, w.user_id, w.reason, w.points_deducted, w.reversed_at, w.created_at,
      json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'role', u.role) AS user,
      json_build_object('id', m.id, 'name', m.name) AS moderator
    FROM user_warnings w
    INNER JOIN users u ON w.user_id = u.id
    INNER JOIN users m ON w.moderator_id = m.id
    ORDER BY w.created_at DESC
    LIMIT $1 OFFSET $2;
    `,
    [limit, offset]
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { warnings: result.rows, pagination: buildPagination(total, page, limit) },
      'Warnings retrieved successfully'
    )
  );
});

/**
 * @desc    Reverse a warning: restore the deducted reputation points.
 *          The warning row is kept (marked reversed) for audit purposes.
 * @route   POST /api/moderation/warnings/:id/reverse
 * @access  Private (MODERATOR)
 */
const reverseWarning = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const moderatorId = req.user.id;

  const data = await runTransaction(async (client) => {
    const warningResult = await client.query(
      'SELECT id, user_id, points_deducted, reversed_at FROM user_warnings WHERE id = $1 FOR UPDATE;',
      [id]
    );
    if (warningResult.rows.length === 0) throw new ApiError(404, 'Warning not found.');
    const warning = warningResult.rows[0];
    if (warning.reversed_at) {
      throw new ApiError(409, 'This warning has already been reversed.');
    }

    await client.query(
      `UPDATE users SET reputation_score = LEAST(100, reputation_score + $2) WHERE id = $1;`,
      [warning.user_id, warning.points_deducted]
    );

    const updated = await client.query(
      `
      UPDATE user_warnings
      SET reversed_at = CURRENT_TIMESTAMP, reversed_by = $2
      WHERE id = $1
      RETURNING id, user_id, points_deducted, reversed_at;
      `,
      [id, moderatorId]
    );

    await notifyUser(client, {
      userId: warning.user_id,
      type: NOTIFICATION_TYPES.USER_WARNED,
      title: 'A warning was reversed',
      message: `A moderation warning against your account was reversed and ${warning.points_deducted} reputation points were restored.`,
      link: '/profile',
    });

    await recordAction(client, {
      moderatorId,
      action: AUDIT_ACTIONS.WARNING_REVERSED,
      userId: warning.user_id,
      reason: `Reversed warning ${id} (+${warning.points_deducted} reputation)`,
      metadata: { warning_id: id, points_restored: warning.points_deducted },
    });

    return { warning: updated.rows[0] };
  });

  return res.status(200).json(new ApiResponse(200, data, 'Warning reversed and reputation restored'));
});

export {
  listReports,
  listFlaggedPosts,
  updatePostStatus,
  resolveReport,
  warnUser,
  listUserWarnings,
  getStats,
  listAuditActions,
  suspendUser,
  liftSuspension,
  listWarnings,
  reverseWarning,
  listAppeals,
  decideAppeal,
};
