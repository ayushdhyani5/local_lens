// Account Controller: user-facing views of moderation state — warning history,
// suspension status, appeals, and per-post moderation details for the profile page.
import pool from '../config/db.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * @desc    Moderation status overview for the authenticated user
 * @route   GET /api/account/moderation
 * @access  Private
 */
const getModerationStatus = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const [userResult, postsResult, warningsResult, appealsResult] = await Promise.all([
    pool.query(
      `
      SELECT id, name, role, reputation_score, is_verified,
             suspended_until, suspension_reason, created_at
      FROM users WHERE id = $1;
      `,
      [userId]
    ),
    pool.query(
      `
      SELECT
        p.id, p.title, p.category, p.status, p.moderation_reason, p.moderated_at,
        p.screening, p.created_at,
        COALESCE(a.status, NULL) AS appeal_status,
        a.decision_reason AS appeal_decision_reason
      FROM posts p
      LEFT JOIN LATERAL (
        SELECT status, decision_reason
        FROM appeals
        WHERE post_id = p.id
        ORDER BY created_at DESC
        LIMIT 1
      ) a ON TRUE
      WHERE p.user_id = $1
        AND p.status IN ('FLAGGED', 'PENDING_REVIEW', 'REJECTED', 'REMOVED')
      ORDER BY p.moderated_at DESC NULLS LAST, p.created_at DESC
      LIMIT 50;
      `,
      [userId]
    ),
    pool.query(
      `
      SELECT w.id, w.reason, w.points_deducted, w.created_at
      FROM user_warnings w
      WHERE w.user_id = $1
      ORDER BY w.created_at DESC
      LIMIT 50;
      `,
      [userId]
    ),
    pool.query(
      `
      SELECT a.id, a.reason, a.status, a.decision_reason, a.decided_at, a.created_at,
             json_build_object('id', p.id, 'title', p.title, 'status', p.status) AS post
      FROM appeals a
      INNER JOIN posts p ON a.post_id = p.id
      WHERE a.user_id = $1
      ORDER BY a.created_at DESC
      LIMIT 50;
      `,
      [userId]
    ),
  ]);

  const user = userResult.rows[0];
  const now = new Date();
  const suspended =
    user.suspended_until && new Date(user.suspended_until) > now;

  const statusCounts = postsResult.rows.reduce((acc, p) => {
    acc[p.status] = (acc[p.status] || 0) + 1;
    return acc;
  }, {});

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        user: {
          reputation_score: user.reputation_score,
          suspended: !!suspended,
          suspended_until: suspended ? user.suspended_until : null,
          suspension_reason: suspended ? user.suspension_reason : null,
        },
        counts: {
          underReview: (statusCounts.FLAGGED || 0) + (statusCounts.PENDING_REVIEW || 0),
          rejected: statusCounts.REJECTED || 0,
          removed: statusCounts.REMOVED || 0,
        },
        affectedPosts: postsResult.rows.map((p) => ({
          id: p.id,
          title: p.title,
          category: p.category,
          status: p.status,
          moderation_reason: p.moderation_reason,
          moderated_at: p.moderated_at,
          created_at: p.created_at,
          screening_severity: p.screening?.severity || null,
          appeal_status: p.appeal_status,
          appeal_decision_reason: p.appeal_decision_reason,
        })),
        warnings: warningsResult.rows,
        appeals: appealsResult.rows,
      },
      'Moderation status retrieved successfully'
    )
  );
});

export { getModerationStatus };
