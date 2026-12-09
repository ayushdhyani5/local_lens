// Report Request Validators: defines Joi validation schemas for reporting posts.
import Joi from 'joi';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REPORT_REASONS = [
  'SPAM',
  'MISINFORMATION',
  'HARASSMENT',
  'HATE_SPEECH',
  'INAPPROPRIATE_CONTENT',
  'OUTDATED_INFO',
  'OTHER',
];

/**
 * Validation schema for the :id route parameter of a reported post
 */
const postIdParamSchema = Joi.object({
  id: Joi.string().pattern(UUID_PATTERN).required().messages({
    'string.pattern.base': 'Post id must be a valid UUID',
    'any.required': 'Post id is required',
  }),
});

/**
 * Validation schema for reporting a post
 */
const reportPostSchema = Joi.object({
  reason: Joi.string()
    .valid(...REPORT_REASONS)
    .required()
    .messages({
      'any.only': `Reason must be one of: ${REPORT_REASONS.join(', ')}`,
      'any.required': 'Reason is required',
    }),
  description: Joi.string().trim().max(1000).allow('', null).optional().messages({
    'string.max': 'Description cannot exceed 1000 characters',
  }),
});

export { UUID_PATTERN, postIdParamSchema, reportPostSchema };
