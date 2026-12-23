import { z } from "zod";
import { MOBILE_SIDEBAR_SIDES, PLAN_TYPES } from "../constants/index.js";
import { timeZoneSchema } from "./common.js";
import { pushEndpointSchema } from "./push.js";
import { identityVisibilitySchema, nicknameSchema, usernameSchema } from "./identity.js";

/** Login email: trimmed, lowercased, valid and at most 255 characters, so every surface stores and matches one canonical form. */
export const emailSchema = z.string().trim().toLowerCase().email().max(255);

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  password: z.string().min(8).max(128)
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  keepLoggedIn: z.boolean().default(true)
});

export const googleOAuthStartQuerySchema = z.object({
  redirect: z
    .string()
    .trim()
    .max(2048)
    .refine(
      (value) => value.startsWith("/") && !value.startsWith("//") && !value.includes("\\"),
      "Redirect must be an app path"
    )
    .default("/"),
  keepLoggedIn: z.enum(["true", "false"]).optional()
});

export const googleOAuthCallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1),
  error: z.string().optional(),
  error_description: z.string().optional(),
  scope: z.string().optional(),
  authuser: z.string().optional(),
  prompt: z.string().optional()
}).refine((input) => Boolean(input.code || input.error), {
  message: "OAuth callback must include a code or error"
});

export const updateUserProfileSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  preferredCurrency: z.string().min(1).max(10).nullable().optional(),
  timeZone: timeZoneSchema.nullable().optional(),
  username: usernameSchema.optional(),
  nickname: nicknameSchema.nullable().optional(),
  identityVisibility: identityVisibilitySchema.optional()
});

/** Body of `PATCH /v1/me` and the MCP `update_preferences` tool: only name and default currency (never email, password or plan); at least one field is required. */
export const updateUserPreferencesSchema = z
  .object({
    name: updateUserProfileSchema.shape.name.optional(),
    preferredCurrency: updateUserProfileSchema.shape.preferredCurrency,
    timeZone: updateUserProfileSchema.shape.timeZone
  })
  .refine((input) => input.name !== undefined || input.preferredCurrency !== undefined || input.timeZone !== undefined, {
    message: "Provide name, preferredCurrency or timeZone"
  });

export const updateUserPasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
    /** Also revoke every API key and connected app. */
    revokeAccess: z.boolean().optional()
  })
  .refine((input) => input.newPassword === input.confirmPassword, {
    message: "New password and confirmation must match",
    path: ["confirmPassword"]
  });

/** Body of `PATCH /auth/email`: changing the login email always needs the current password. */
export const updateUserEmailSchema = z.object({
  email: emailSchema,
  currentPassword: z.string().min(1).max(128)
});

export const updateUserPlanSchema = z.object({
  planType: z.enum(PLAN_TYPES)
});

/** Body of `PUT /users/me/default-time-zone`: the device zone offered when the profile has none. Never overwrites an existing zone. */
export const initUserTimeZoneSchema = z.object({ timeZone: timeZoneSchema });

export const updateUserSidebarSideSchema = z.object({
  mobileSidebarSide: z.enum(MOBILE_SIDEBAR_SIDES)
});

export const userSearchQuerySchema = z.object({
  q: z.string().trim().min(3).max(120),
  limit: z.coerce.number().int().positive().max(10).default(10)
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleOAuthStartQuery = z.infer<typeof googleOAuthStartQuerySchema>;
export type GoogleOAuthCallbackQuery = z.infer<typeof googleOAuthCallbackQuerySchema>;
export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;
export type UpdateUserPreferencesInput = z.infer<typeof updateUserPreferencesSchema>;
export type UpdateUserPasswordInput = z.infer<typeof updateUserPasswordSchema>;
export type UpdateUserEmailInput = z.infer<typeof updateUserEmailSchema>;
export type UpdateUserPlanInput = z.infer<typeof updateUserPlanSchema>;
export type UpdateUserSidebarSideInput = z.infer<
  typeof updateUserSidebarSideSchema
>;
export type InitUserTimeZoneInput = z.infer<typeof initUserTimeZoneSchema>;
export type UserSearchQuery = z.infer<typeof userSearchQuerySchema>;

/** Optional body of `POST /auth/logout`: the signing-out device's push endpoint, so only that device's subscription is removed. An invalid or non-allowlisted value is ignored so logout never fails because of it. */
export const logoutSchema = z.object({ pushEndpoint: pushEndpointSchema.optional().catch(undefined) });

export type LogoutInput = z.infer<typeof logoutSchema>;
