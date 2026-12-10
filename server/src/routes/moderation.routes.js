// Moderation Routes: MODERATOR-only endpoints for reviewing reports, managing flagged posts,
// and warning/penalizing user reputation scores.
import { Router } from 'express';
import {
  listReports,
  listFlaggedPosts,
  updatePostStatus,
  resolveReport,
  warnUser,
  listUserWarnings,
} from '../controllers/moderation.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  reportListQuerySchema,
  paginationQuerySchema,
  flaggedPostsQuerySchema,
  reportIdParamSchema,
  postIdParamSchema,
  userIdParamSchema,
  resolveReportSchema,
  updatePostStatusSchema,
  warnUserSchema,
} from '../validators/moderation.validator.js';

const router = Router();

router.use(authenticate, authorizeRoles('MODERATOR'));

// 1. Paginated report queue (defaults to PENDING)
router.get('/reports', validate(reportListQuerySchema, 'query'), listReports);

// 2. Resolve a pending report (remove the post or dismiss the report)
router.patch(
  '/reports/:id',
  validate(reportIdParamSchema, 'params'),
  validate(resolveReportSchema),
  resolveReport
);

// 3. Paginated queue of FLAGGED posts awaiting moderator review
router.get('/posts/flagged', validate(flaggedPostsQuerySchema, 'query'), listFlaggedPosts);

// 4. Approve (ACTIVE), remove (REMOVED), or flag (FLAGGED) a post directly
router.patch(
  '/posts/:id/status',
  validate(postIdParamSchema, 'params'),
  validate(updatePostStatusSchema),
  updatePostStatus
);

// 5. Warn a user and decrease their reputation score
router.post(
  '/users/:id/warn',
  validate(userIdParamSchema, 'params'),
  validate(warnUserSchema),
  warnUser
);

// 6. Paginated warning audit log for a user
router.get(
  '/users/:id/warnings',
  validate(userIdParamSchema, 'params'),
  validate(paginationQuerySchema, 'query'),
  listUserWarnings
);

export default router;
