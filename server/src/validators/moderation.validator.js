// Moderation Request Validators: defines Joi validation schemas for moderator report review.
import Joi from 'joi';
import { UUID_PATTERN } from './report.validator.js';

const REPORT_STATUSES = ['PENDING', 'RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];
const RESOLUTION_STATUSES = ['RESOLVED_REMOVED', 'RESOLVED_DISMISSED'];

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
  page: Joi.number().integer().min(1).default(1).messages({
    'number.base': 'Page must be an integer',
    'number.min': 'Page must be at least 1',
  }),
  limit: Joi.number().integer().min(1).max(50).default(20).messages({
    'number.base': 'Limit must be an integer',
    'number.min': 'Limit must be at least 1',
    'number.max': 'Limit cannot exceed 50',
  }),
});

/**
 * Validation schema for the :id route parameter of a report
 */
const reportIdParamSchema = Joi.object({
  id: Joi.string().pattern(UUID_PATTERN).required().messages({
    'string.pattern.base': 'Report id must be a valid UUID',
    'any.required': 'Report id is required',
  }),
});

/**
 * Validation schema for resolving a report
 */
const resolveReportSchema = Joi.object({
  status: Joi.string()
    .valid(...RESOLUTION_STATUSES)
    .required()
    .messages({
      'any.only': `Status must be one of: ${RESOLUTION_STATUSES.join(', ')}`,
      'any.required': 'Status is required',
    }),
});

export { reportListQuerySchema, reportIdParamSchema, resolveReportSchema };
