const mongoose = require('mongoose');
const AppError = require('../utils/AppError');

const isEmpty = (value) => value === undefined || value === null || value === '';

function checkField(field, value, rules) {
  if (rules.type === 'string' && typeof value !== 'string') return `${field} must be text`;
  if (rules.type === 'number' && (typeof value !== 'number' || Number.isNaN(value))) return `${field} must be a number`;
  if (rules.type === 'boolean' && typeof value !== 'boolean') return `${field} must be true or false`;
  if (rules.type === 'array' && !Array.isArray(value)) return `${field} must be a list`;
  if (rules.type === 'object' && (typeof value !== 'object' || Array.isArray(value))) return `${field} must be an object`;
  if (rules.enum && !rules.enum.includes(value)) return `${field} must be one of: ${rules.enum.join(', ')}`;
  if (rules.objectId && !mongoose.isValidObjectId(value)) return `${field} must be a valid id`;
  if (rules.type === 'string') {
    const length = value.trim().length;
    if (rules.min !== undefined && length < rules.min) return `${field} must be at least ${rules.min} characters`;
    if (rules.max !== undefined && length > rules.max) return `${field} cannot exceed ${rules.max} characters`;
  }
  if (rules.type === 'number') {
    if (rules.min !== undefined && value < rules.min) return `${field} must be at least ${rules.min}`;
    if (rules.max !== undefined && value > rules.max) return `${field} cannot be more than ${rules.max}`;
  }
  if (rules.type === 'array' && rules.items === 'objectId' && value.some((v) => !mongoose.isValidObjectId(v))) {
    return `${field} must contain valid ids`;
  }
  if (rules.pattern && !rules.pattern.test(value)) return rules.message || `${field} is invalid`;
  return null;
}

const validate = (schema) => (req, res, next) => {
  const errors = [];
  Object.entries(schema).forEach(([location, fields]) => {
    const source = req[location] || {};
    Object.entries(fields).forEach(([field, rules]) => {
      const value = source[field];
      if (isEmpty(value)) {
        if (rules.required) errors.push({ field, message: `${field} is required` });
        return;
      }
      const message = checkField(field, value, rules);
      if (message) errors.push({ field, message });
    });
  });
  if (errors.length) return next(new AppError('Validation failed', 400, errors));
  return next();
};

const validateObjectId =
  (...params) =>
  (req, res, next) => {
    const bad = params.find((p) => !mongoose.isValidObjectId(req.params[p]));
    if (bad) return next(new AppError(`Invalid ${bad}: ${req.params[bad]}`, 400));
    return next();
  };

module.exports = { validate, validateObjectId };
