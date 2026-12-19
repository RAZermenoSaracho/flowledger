import { describe, expect, it } from "vitest";
import {
  googleOAuthCallbackQuerySchema,
  googleOAuthStartQuerySchema,
  loginSchema,
  logoutSchema,
  registerSchema,
  updateUserEmailSchema,
  updateUserPasswordSchema,
  updateUserPlanSchema,
  updateUserPreferencesSchema,
  updateUserProfileSchema,
  updateUserSidebarSideSchema,
  userSearchQuerySchema
} from "../auth.js";

describe("registerSchema", () => {
  const valid = { name: "Ada", email: "ada@example.com", password: "longenough" };

  it("accepts valid registration input", () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects an invalid email", () => {
    expect(
      registerSchema.safeParse({ ...valid, email: "not-an-email" }).success
    ).toBe(false);
  });

  it("rejects a password shorter than 8 characters", () => {
    expect(registerSchema.safeParse({ ...valid, password: "short" }).success).toBe(
      false
    );
  });
});

describe("loginSchema", () => {
  it("accepts valid login input", () => {
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "x" }).success
    ).toBe(true);
  });

  it("defaults keepLoggedIn to true", () => {
    expect(loginSchema.parse({ email: "ada@example.com", password: "x" }).keepLoggedIn).toBe(true);
  });

  it("accepts keepLoggedIn=false", () => {
    expect(
      loginSchema.parse({ email: "ada@example.com", password: "x", keepLoggedIn: false })
        .keepLoggedIn
    ).toBe(false);
  });

  it("rejects a non-boolean keepLoggedIn", () => {
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "x", keepLoggedIn: "no" }).success
    ).toBe(false);
  });

  it("rejects an empty password", () => {
    expect(
      loginSchema.safeParse({ email: "ada@example.com", password: "" }).success
    ).toBe(false);
  });
});

describe("googleOAuthStartQuerySchema", () => {
  it("defaults redirect to '/'", () => {
    expect(googleOAuthStartQuerySchema.parse({})).toEqual({ redirect: "/" });
  });

  it.each(["true", "false"])("accepts keepLoggedIn=%s", (value) => {
    expect(googleOAuthStartQuerySchema.parse({ keepLoggedIn: value }).keepLoggedIn).toBe(value);
  });

  it("leaves keepLoggedIn undefined when omitted", () => {
    expect(googleOAuthStartQuerySchema.parse({}).keepLoggedIn).toBeUndefined();
  });

  it.each(["yes", "1", "TRUE", ""])("rejects keepLoggedIn=%j", (value) => {
    expect(googleOAuthStartQuerySchema.safeParse({ keepLoggedIn: value }).success).toBe(false);
  });

  it("accepts an app-relative path", () => {
    expect(
      googleOAuthStartQuerySchema.safeParse({ redirect: "/dashboard" }).success
    ).toBe(true);
  });

  it("accepts a long same-origin path with a query string (OAuth consent URL)", () => {
    const redirect = `/oauth/authorize?req=${"a".repeat(1800)}`;
    expect(googleOAuthStartQuerySchema.safeParse({ redirect }).success).toBe(true);
    expect(googleOAuthStartQuerySchema.safeParse({ redirect: `${redirect}${"a".repeat(300)}` }).success).toBe(false);
  });

  it("rejects a backslash redirect", () => {
    expect(googleOAuthStartQuerySchema.safeParse({ redirect: "/\\evil.example.com" }).success).toBe(false);
  });

  it("rejects a protocol-relative redirect (open redirect risk)", () => {
    expect(
      googleOAuthStartQuerySchema.safeParse({ redirect: "//evil.example.com" })
        .success
    ).toBe(false);
  });

  it("rejects an absolute external URL", () => {
    expect(
      googleOAuthStartQuerySchema.safeParse({ redirect: "https://evil.example.com" })
        .success
    ).toBe(false);
  });
});

describe("googleOAuthCallbackQuerySchema", () => {
  it("accepts a callback with a code and state", () => {
    expect(
      googleOAuthCallbackQuerySchema.safeParse({ code: "abc", state: "xyz" })
        .success
    ).toBe(true);
  });

  it("accepts a callback with an error and state (no code)", () => {
    expect(
      googleOAuthCallbackQuerySchema.safeParse({ error: "access_denied", state: "xyz" })
        .success
    ).toBe(true);
  });

  it("rejects a callback missing both code and error", () => {
    expect(
      googleOAuthCallbackQuerySchema.safeParse({ state: "xyz" }).success
    ).toBe(false);
  });

  it("rejects a callback missing state", () => {
    expect(
      googleOAuthCallbackQuerySchema.safeParse({ code: "abc" }).success
    ).toBe(false);
  });
});

describe("updateUserProfileSchema", () => {
  it("accepts a valid profile update", () => {
    expect(
      updateUserProfileSchema.safeParse({
        name: "Ada",
        email: "ada@example.com"
      }).success
    ).toBe(true);
  });

  it("accepts a null preferredCurrency", () => {
    expect(
      updateUserProfileSchema.safeParse({
        name: "Ada",
        email: "ada@example.com",
        preferredCurrency: null
      }).success
    ).toBe(true);
  });
});

describe("updateUserPasswordSchema", () => {
  it("accepts matching new/confirm passwords", () => {
    expect(
      updateUserPasswordSchema.safeParse({
        currentPassword: "current1",
        newPassword: "newpassword",
        confirmPassword: "newpassword"
      }).success
    ).toBe(true);
  });

  it("rejects mismatched new/confirm passwords", () => {
    const result = updateUserPasswordSchema.safeParse({
      currentPassword: "current1",
      newPassword: "newpassword",
      confirmPassword: "different"
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["confirmPassword"]);
    }
  });
});

describe("updateUserPlanSchema", () => {
  it("accepts a known plan type", () => {
    expect(updateUserPlanSchema.safeParse({ planType: "free" }).success).toBe(
      true
    );
  });

  it("rejects an unknown plan type", () => {
    expect(
      updateUserPlanSchema.safeParse({ planType: "enterprise" }).success
    ).toBe(false);
  });
});

describe("updateUserSidebarSideSchema", () => {
  it("accepts 'left' and 'right'", () => {
    expect(
      updateUserSidebarSideSchema.safeParse({ mobileSidebarSide: "left" })
        .success
    ).toBe(true);
    expect(
      updateUserSidebarSideSchema.safeParse({ mobileSidebarSide: "right" })
        .success
    ).toBe(true);
  });

  it("rejects any other value", () => {
    expect(
      updateUserSidebarSideSchema.safeParse({ mobileSidebarSide: "top" })
        .success
    ).toBe(false);
  });
});

describe("userSearchQuerySchema", () => {
  it("defaults limit to 10", () => {
    expect(userSearchQuerySchema.parse({ q: "ada" })).toEqual({
      q: "ada",
      limit: 10
    });
  });

  it("rejects a query shorter than three characters after trimming", () => {
    expect(userSearchQuerySchema.safeParse({ q: "" }).success).toBe(false);
    expect(userSearchQuerySchema.safeParse({ q: " ad " }).success).toBe(false);
  });

  it("rejects a limit above 10", () => {
    expect(
      userSearchQuerySchema.safeParse({ q: "ada", limit: "11" }).success
    ).toBe(false);
  });
});

describe("updateUserPreferencesSchema", () => {
  it("accepts name, currency (including null) or both", () => {
    expect(updateUserPreferencesSchema.safeParse({ name: "Ada" }).success).toBe(true);
    expect(updateUserPreferencesSchema.safeParse({ preferredCurrency: null }).success).toBe(true);
    expect(updateUserPreferencesSchema.safeParse({ name: "Ada", preferredCurrency: "MXN" }).success).toBe(true);
  });

  it("requires at least one field and drops email, password and plan", () => {
    expect(updateUserPreferencesSchema.safeParse({}).success).toBe(false);
    expect(updateUserPreferencesSchema.parse({ name: "Ada", email: "x@y.z", planType: "pro" })).toEqual({ name: "Ada" });
  });
});

describe("logoutSchema", () => {
  it("accepts an empty body or an allowlisted push endpoint", () => {
    expect(logoutSchema.safeParse({}).success).toBe(true);
    expect(logoutSchema.safeParse({ pushEndpoint: "https://fcm.googleapis.com/fcm/send/a" }).success).toBe(true);
  });

  it("ignores an endpoint outside the push service allowlist instead of failing", () => {
    const result = logoutSchema.safeParse({ pushEndpoint: "https://127.0.0.1/x" });

    expect(result.success).toBe(true);
    expect(result.data?.pushEndpoint).toBeUndefined();
  });
});

describe("email normalization", () => {
  const messy = "  Test@Example.COM ";

  it("trims and lowercases the email on register, login, profile and email change", () => {
    expect(registerSchema.parse({ name: "A", email: messy, password: "longenough" }).email).toBe("test@example.com");
    expect(loginSchema.parse({ email: messy, password: "x" }).email).toBe("test@example.com");
    expect(updateUserProfileSchema.parse({ name: "A", email: messy }).email).toBe("test@example.com");
    expect(updateUserEmailSchema.parse({ email: messy, currentPassword: "x" }).email).toBe("test@example.com");
  });
});
