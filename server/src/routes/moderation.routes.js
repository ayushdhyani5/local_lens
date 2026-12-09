// Moderation Routes: MODERATOR-only endpoints for reviewing and resolving user reports.
import { Router } from 'express';
import { listReports, resolveReport } from '../controllers/moderation.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  reportListQuerySchema,
  reportIdParamSchema,
  resolveReportSchema,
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

export default router;
