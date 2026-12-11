// Account Router: user-facing account endpoints (moderation status overview).
import { Router } from 'express';
import { getModerationStatus } from '../controllers/account.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.get('/moderation', getModerationStatus);

export default router;
