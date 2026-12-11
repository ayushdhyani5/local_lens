// Appeals Router: authenticated user's own appeal history.
import { Router } from 'express';
import { listMyAppeals } from '../controllers/appeal.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.get('/mine', listMyAppeals);

export default router;
