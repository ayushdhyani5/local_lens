// Moderation Routes: MODERATOR-only endpoints for reviewing reports, managing flagged posts,
// warnings/suspensions, appeals, statistics and the audit log.
import { Router } from 'express';
import {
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
} from '../controllers/moderation.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  extendedReportListQuerySchema,
  paginationQuerySchema,
  flaggedPostsQuerySchema,
  auditQuerySchema,
  suspendUserSchema,
  appealDecisionSchema,
  appealListQuerySchema,
  warningIdParamSchema,
  reportIdParamSchema,
  postIdParamSchema,
  userIdParamSchema,
  resolveReportSchema,
  updatePostStatusSchema,
  warnUserSchema,
} from '../validators/moderation.validator.js';
import { UUID_PATTERN } from '../validators/report.validator.js';
import Joi from 'joi';

const appealIdParamSchema = Joi.object({
  id: Joi.string().pattern(UUID_PATTERN).required().messages({
    'string.pattern.base': 'Appeal id must be a valid UUID',
    'any.required': 'Appeal id is required',
  }),
});

const router = Router();

router.use(authenticate, authorizeRoles('MODERATOR'));

// 0. Dashboard statistics & recent actions
router.get('/stats', getStats);

// 1. Paginated report queue (defaults to PENDING) with filters
router.get('/reports', validate(extendedReportListQuerySchema, 'query'), listReports);

// 2. Resolve a pending report (remove the post or dismiss the report)
router.patch(
  '/reports/:id',
  validate(reportIdParamSchema, 'params'),
  validate(resolveReportSchema),
  resolveReport
);

// 3. Paginated queue of FLAGGED / PENDING_REVIEW posts awaiting review
router.get('/posts/flagged', validate(flaggedPostsQuerySchema, 'query'), listFlaggedPosts);

// 4. Approve (ACTIVE), remove (REMOVED), reject (REJECTED), or flag (FLAGGED) a post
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

// 6b. Warning history across users + reverse a warning
router.get('/warnings', validate(paginationQuerySchema, 'query'), listWarnings);
router.post(
  '/warnings/:id/reverse',
  validate(warningIdParamSchema, 'params'),
  reverseWarning
);

// 7. Temporarily suspend / lift suspension
router.post(
  '/users/:id/suspension',
  validate(userIdParamSchema, 'params'),
  validate(suspendUserSchema),
  suspendUser
);
router.delete(
  '/users/:id/suspension',
  validate(userIdParamSchema, 'params'),
  liftSuspension
);

// 8. Appeals queue and decisions
router.get('/appeals', validate(appealListQuerySchema, 'query'), listAppeals);
router.post(
  '/appeals/:id/decision',
  validate(appealIdParamSchema, 'params'),
  validate(appealDecisionSchema),
  decideAppeal
);

// 9. Moderation audit log
router.get('/audit', validate(auditQuerySchema, 'query'), listAuditActions);

export default router;
