// Moderation Request Validators: defines Joi validation schemas for moderator report review,
// flagged post status updates, and user reputation warnings.
import Joi from 'joi';
import { UUID_PATTERN } from './report.validator.js';

const REPORT_STATUSES = ['PENDING', 'RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const RESOLUTION_STATUSES = ['RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const MODERATION_POST_STATUSES = ['ACTIVE', 'REMOVED', 'FLAGGED', 'REJECTED'];

const createUuidParamSchema = (label) =>
  Joi.object({
    id: Joi.string().pattern(UUID_PATTERN).required().messages({
      'string.pattern.base': `${label} id must be a valid UUID`,
      'any.required': `${label} id is required`,
    }),
  });

const paginationFields = {
  page: Joi.number().integer().min(1).default(1).messages({
    'number.base': 'Page must be an integer',
    'number.min': 'Page must be at least 1',
  }),
  limit: Joi.number().integer().min(1).max(50).default(20).messages({
    'number.base': 'Limit must be an integer',
    'number.min': 'Limit must be at least 1',
    'number.max': 'Limit cannot exceed 50',
  }),
};

/**
 * Validation schema for listing reports (GET query parameters)
 */
const reportListQuerySchema = Joi.object({
  status: Joi.string()
    .valid(...REPORT_STATUSES)
    .default('PENDING')
    .messages({
      'any.only': `Status must be one of: ${REPORT_STATUSES.join(', ')}`,
    }),
  ...paginationFields,
});

/**
 * Validation schema for paginated moderation queues (GET query parameters)
 */
const paginationQuerySchema = Joi.object({
  ...paginationFields,
});

const flaggedPostsQuerySchema = Joi.object({
  ...paginationFields,
  search: Joi.string().trim().max(200).allow('', null).optional(),
  category: Joi.string()
    .valid('ALERT', 'TRAFFIC', 'NEWS', 'EVENT', 'ANNOUNCEMENT', 'LOST_FOUND', 'COMMUNITY')
    .optional(),
  status: Joi.string()
    .valid('FLAGGED', 'PENDING_REVIEW', 'REMOVED', 'REJECTED')
    .optional(),
  date_from: Joi.date().iso().optional(),
  date_to: Joi.date().iso().optional(),
});

const reportReasonValues = [
  'SPAM',
  'MISINFORMATION',
  'HARASSMENT',
  'HATE_SPEECH',
  'INAPPROPRIATE_CONTENT',
  'OUTDATED_INFO',
  'OTHER',
];

const extendedReportListQuerySchema = Joi.object({
  status: Joi.string()
    .valid(...REPORT_STATUSES)
    .default('PENDING'),
  ...paginationFields,
  search: Joi.string().trim().max(200).allow('', null).optional(),
  reason: Joi.string().valid(...reportReasonValues).optional(),
  category: Joi.string()
    .valid('ALERT', 'TRAFFIC', 'NEWS', 'EVENT', 'ANNOUNCEMENT', 'LOST_FOUND', 'COMMUNITY')
    .optional(),
  date_from: Joi.date().iso().optional(),
  date_to: Joi.date().iso().optional(),
});

const auditQuerySchema = Joi.object({
  ...paginationFields,
  action: Joi.string().trim().max(50).allow('', null).optional(),
  moderator_id: Joi.string().pattern(UUID_PATTERN).optional(),
  post_id: Joi.string().pattern(UUID_PATTERN).optional(),
  user_id: Joi.string().pattern(UUID_PATTERN).optional(),
  date_from: Joi.date().iso().optional(),
  date_to: Joi.date().iso().optional(),
});

const suspendUserSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(500).required().messages({
    'any.required': 'A suspension reason is required',
    'string.min': 'Reason must be at least 3 characters',
  }),
  duration_hours: Joi.number()
    .integer()
    .min(1)
    .max(24 * 365)
    .default(72)
    .messages({
      'number.base': 'duration_hours must be an integer',
      'number.min': 'duration_hours must be at least 1',
      'number.max': 'duration_hours cannot exceed 8760',
    }),
});

const appealDecisionSchema = Joi.object({
  decision: Joi.string().valid('ACCEPTED', 'REJECTED').required().messages({
    'any.only': 'Decision must be ACCEPTED or REJECTED',
    'any.required': 'Decision is required',
  }),
  reason: Joi.string().trim().max(1000).allow('', null).optional(),
});

const appealListQuerySchema = Joi.object({
  status: Joi.string().valid('PENDING', 'ACCEPTED', 'REJECTED').default('PENDING'),
  ...paginationFields,
});

const createAppealSchema = Joi.object({
  reason: Joi.string().trim().min(10).max(2000).required().messages({
    'any.required': 'An explanation is required for your appeal',
    'string.min': 'Appeal explanation must be at least 10 characters',
    'string.max': 'Appeal explanation cannot exceed 2000 characters',
  }),
});

/**
 * Validation schemas for :id route parameters
 */
const reportIdParamSchema = createUuidParamSchema('Report');
const postIdParamSchema = createUuidParamSchema('Post');
const userIdParamSchema = createUuidParamSchema('User');
const warningIdParamSchema = createUuidParamSchema('Warning');

/**
 * Validation schema for resolving a report
 */
const moderationReasonField = Joi.string().trim().max(1000).allow('', null).messages({
  'string.max': 'Reason cannot exceed 1000 characters',
});

const resolveReportSchema = Joi.object({
  status: Joi.string()
    .valid(...RESOLUTION_STATUSES)
    .required()
    .messages({
      'any.only': `Status must be one of: ${RESOLUTION_STATUSES.join(', ')}`,
      'any.required': 'Status is required',
    }),
  reason: moderationReasonField.optional(),
  penalize_author: Joi.boolean()
    .when('status', {
      is: 'RESOLVED_REMOVED',
      then: Joi.boolean().default(false),
      otherwise: Joi.valid(false).default(false),
    })
    .messages({
      'any.only': 'penalize_author can only be true when status is RESOLVED_REMOVED',
    }),
  reputation_penalty: Joi.number()
    .integer()
    .min(1)
    .max(50)
    .when('status', {
      is: 'RESOLVED_REMOVED',
      then: Joi.optional(),
      otherwise: Joi.forbidden(),
    })
    .messages({
      'number.base': 'reputation_penalty must be an integer',
      'number.min': 'reputation_penalty must be at least 1',
      'number.max': 'reputation_penalty cannot exceed 50',
      'any.unknown': 'reputation_penalty can only be applied when status is RESOLVED_REMOVED',
    }),
});

/**
 * Validation schema for updating a post's moderation status
 */
const updatePostStatusSchema = Joi.object({
  status: Joi.string()
    .valid(...MODERATION_POST_STATUSES)
    .required()
    .messages({
      'any.only': `Status must be one of: ${MODERATION_POST_STATUSES.join(', ')}`,
      'any.required': 'Status is required',
    }),
  reason: moderationReasonField.when('status', {
    is: Joi.valid('REMOVED', 'REJECTED'),
    then: Joi.required(),
    otherwise: Joi.optional(),
  }).messages({
    'any.required': 'A reason is required when removing or rejecting a post',
  }),
  penalize_author: Joi.boolean()
    .when('status', {
      is: 'ACTIVE',
      then: Joi.valid(false).default(false),
      otherwise: Joi.boolean().default(false),
    })
    .messages({
      'any.only': 'penalize_author cannot be true when approving a post (ACTIVE)',
    }),
  reputation_penalty: Joi.number()
    .integer()
    .min(1)
    .max(50)
    .when('status', {
      is: 'ACTIVE',
      then: Joi.forbidden(),
      otherwise: Joi.optional(),
    })
    .messages({
      'number.base': 'reputation_penalty must be an integer',
      'number.min': 'reputation_penalty must be at least 1',
      'number.max': 'reputation_penalty cannot exceed 50',
      'any.unknown': 'reputation_penalty cannot be applied when approving a post (ACTIVE)',
    }),
});

/**
 * Validation schema for warning a user and decreasing their reputation score
 */
const warnUserSchema = Joi.object({
  points: Joi.number().integer().min(1).max(50).default(10).messages({
    'number.base': 'points must be an integer',
    'number.min': 'points must be at least 1',
    'number.max': 'points cannot exceed 50',
  }),
  reason: Joi.string().trim().max(500).allow('', null).optional().messages({
    'string.max': 'Reason cannot exceed 500 characters',
  }),
});

export {
  reportListQuerySchema,
  extendedReportListQuerySchema,
  paginationQuerySchema,
  flaggedPostsQuerySchema,
  auditQuerySchema,
  suspendUserSchema,
  appealDecisionSchema,
  appealListQuerySchema,
  createAppealSchema,
  reportIdParamSchema,
  postIdParamSchema,
  userIdParamSchema,
  warningIdParamSchema,
  resolveReportSchema,
  updatePostStatusSchema,
  warnUserSchema,
};
