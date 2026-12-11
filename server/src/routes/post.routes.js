// Post Routes: defines API endpoints for creating, querying, updating, and deleting location-tagged posts.
import { Router } from 'express';
import {
  createPost,
  getNearbyFeed,
  getPostById,
  getMyPosts,
  updatePost,
  deletePost,
} from '../controllers/post.controller.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { rejectIfSuspended } from '../middleware/suspension.middleware.js';
import { rateLimit } from '../middleware/rateLimit.middleware.js';
import { upload } from '../middleware/multer.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createPostSchema,
  updatePostSchema,
  feedQuerySchema,
} from '../validators/post.validator.js';
import { reportPost } from '../controllers/report.controller.js';
import { createAppeal } from '../controllers/appeal.controller.js';
import { postIdParamSchema, reportPostSchema } from '../validators/report.validator.js';
import { createAppealSchema } from '../validators/moderation.validator.js';

const router = Router();

// 1. Hyperlocal Spatial Feed (Public location query)
router.get('/feed', validate(feedQuerySchema, 'query'), getNearbyFeed);

// 2. Fetch authenticated user's own posts
router.get('/me', authenticate, getMyPosts);

// 3. Create a new location-tagged post (Authenticated + optional image upload)
router.post(
  '/',
  authenticate,
  rejectIfSuspended,
  upload.single('image'),
  validate(createPostSchema),
  createPost
);

// 4. Single post details (public; hidden statuses only visible to author/moderator)
router.get('/:id', optionalAuthenticate, getPostById);

// 5. Update post (Owner only)
router.patch('/:id', authenticate, rejectIfSuspended, validate(updatePostSchema), updatePost);

// 6. Delete post (Owner or MODERATOR)
router.delete('/:id', authenticate, deletePost);

// 7. Report a post (Authenticated, not the author)
router.post(
  '/:id/report',
  authenticate,
  rateLimit(30, 10 * 60 * 1000, 'report'),
  validate(postIdParamSchema, 'params'),
  validate(reportPostSchema),
  reportPost
);

// Appeal a rejected/removed post (author only)
router.post(
  '/:id/appeal',
  authenticate,
  rejectIfSuspended,
  rateLimit(10, 60 * 60 * 1000, 'appeal'),
  validate(postIdParamSchema, 'params'),
  validate(createAppealSchema),
  createAppeal
);

export default router;
