// Moderation Controller: lets moderators review the report queue and resolve reports,
// removing the reported post or dismissing the report.
import pool from '../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { ApiResponse } from '../../utils/ApiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * @desc    List reports by status with post and reporter details
 * @route   GET /api/moderation/reports
 * @access  Private (MODERATOR)
 */
const listReports = asyncHandler(async (req, res) => {
  const { status, page, limit } = req.query;
  const offset = (page - 1) * limit;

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

  const totalPages = Math.ceil(totalReports / limit) || 1;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        reports: result.rows,
        pagination: {
          total: totalReports,
          page,
          limit,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
      'Reports retrieved successfully'
    )
  );
});

/**
 * @desc    Resolve a pending report. RESOLVED_REMOVED removes the post and resolves all of its
 *          pending reports; RESOLVED_DISMISSED resolves only this report.
 * @route   PATCH /api/moderation/reports/:id
 * @access  Private (MODERATOR)
 */
const resolveReport = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const moderatorId = req.user.id;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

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
    } else {
      await client.query(
        `
        UPDATE reports
        SET status = 'RESOLVED_DISMISSED', reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [id, moderatorId]
      );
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

    await client.query('COMMIT');

    return res.status(200).json(
      new ApiResponse(200, { report: updatedResult.rows[0] }, 'Report resolved successfully')
    );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

export { listReports, resolveReport };
