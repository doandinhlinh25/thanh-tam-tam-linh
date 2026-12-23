import Joi from "joi";
import { validateBody, objectId } from "../../helpers/validation.helper";

const fields = {
  name: Joi.string().trim().min(1).max(150),
  domain: Joi.string().trim().max(253).allow(""),
  description: Joi.string().trim().max(2000).allow(""),
  logo: Joi.string()
    .uri({ scheme: ["http", "https"] })
    .max(2000)
    .allow(""),
  plan: Joi.string().valid("free", "pro", "enterprise"),
  quota: Joi.object({
    maxUsers: Joi.number().integer().min(0).max(1000000),
    maxStorageMB: Joi.number().integer().min(0).max(100000000),
    maxCourses: Joi.number().integer().min(0).max(100000),
    maxDailyChats: Joi.number().integer().min(0).max(10000000),
    maxDailyChatsPerUser: Joi.number().integer().min(0).max(10000000)
  }).min(1)
};

export const createTenant = validateBody(
  Joi.object({
    ...fields,
    name: fields.name.required(),
    code: Joi.string()
      .trim()
      .lowercase()
      .pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .min(2)
      .max(40),
    ownerId: objectId,
    ownerEmail: Joi.string().trim().lowercase().email().max(254),
    plan: fields.plan.default("free")
  }).oxor("ownerId", "ownerEmail")
);
export const editTenant = validateBody(Joi.object({ ...fields, resetQuotaOverrides: Joi.boolean() }).min(1));
export const editSettings = validateBody(
  Joi.object({
    name: fields.name,
    domain: fields.domain,
    description: fields.description,
    logo: fields.logo
  }).min(1)
);
export const ownerInvitation = validateBody(
  Joi.object({ email: Joi.string().trim().lowercase().email().max(254).required() })
);
export const changeStatus = validateBody(
  Joi.object({
    status: Joi.string().valid("active", "inactive", "suspended").required()
  })
);
