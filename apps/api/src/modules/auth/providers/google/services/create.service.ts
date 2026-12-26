import { randomBytes } from "node:crypto";
import { env } from "../../../../../config/env.js";
import { prisma } from "../../../../../db/prisma.js";
import { HttpError } from "../../../../../utils/httpError.js";
import { Prisma } from "@prisma/client";
import { emailSchema } from "@flowledger/shared";
import { isUsernameConflict, withGeneratedUsername } from "../../../../users/utils/generateUsername.js";
import { issueRefreshToken } from "../../../services/create.service.js";
import type { GoogleLinkResult, GoogleProfile } from "../types/google.types.js";
import {
  googleLinkPendingCookieName,
  googleStateCookieName
} from "../utils/googleStateCookie.js";
import { readCookie } from "../../../utils/refreshTokenCookie.js";
import {
  signGoogleLinkPending,
  signGoogleState,
  verifyGoogleLinkPending,
  verifyGoogleState
} from "../utils/googleState.js";
import { exchangeGoogleCode, verifyGoogleIdentity } from "./google.client.js";
import { describeError } from "../../../../../utils/describeError.js";

const googleOAuthProvider = "google";
const emailTakenMessage =
  "An account with this email already exists. Sign in with your password, then connect Google from Profile.";

/** Builds the Google consent-screen URL, embedding a signed state JWT carrying a fresh nonce, the post-login `redirect` path, the session mode, and `linkUserId` for an explicit link. */
export function buildGoogleAuthUrl(
  redirect: string,
  keepLoggedIn: boolean,
  linkUserId?: string
) {
  const nonce = randomBytes(32).toString("base64url");
  const state = signGoogleState({
    nonce,
    redirect,
    keepLoggedIn,
    ...(linkUserId ? { linkUserId } : {})
  });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");

  url.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", env.GOOGLE_CALLBACK_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");

  return { nonce, url: url.toString() };
}

async function findOrCreateGoogleUser(profile: GoogleProfile) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await createOrFindGoogleUser(profile);
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002" ||
        isUsernameConflict(error)
      ) {
        throw error;
      }
      // A concurrent callback for the same identity may have just committed; one re-run finds it.
      if (attempt >= 2) throw new HttpError(409, emailTakenMessage);
    }
  }
}

function createOrFindGoogleUser(profile: GoogleProfile) {
  return withGeneratedUsername((username) => prisma.$transaction(async (tx) => {
    const findLinkedAccount = () =>
      tx.userAuthAccount.findUnique({
        where: {
          provider_providerAccountId: {
            provider: googleOAuthProvider,
            providerAccountId: profile.providerAccountId
          }
        },
        include: { user: true }
      });
    const existingAccount = await findLinkedAccount();

    if (existingAccount) {
      return existingAccount.user;
    }

    const emailOwner = await tx.user.findFirst({
      where: { email: { equals: profile.email, mode: "insensitive" } },
      select: { id: true }
    });

    if (emailOwner) {
      // READ COMMITTED: a concurrent callback for this identity may have committed its user and link
      // between the two reads above; that user is this caller's own account, not a foreign email owner.
      const racedAccount = await findLinkedAccount();
      if (racedAccount) return racedAccount.user;

      throw new HttpError(409, emailTakenMessage);
    }

    return tx.user.create({
      data: {
        name: profile.name,
        email: profile.email,
        username,
        avatarUrl: profile.picture,
        authAccounts: {
          create: {
            provider: googleOAuthProvider,
            providerAccountId: profile.providerAccountId,
            email: profile.email
          }
        }
      }
    });
  }));
}

async function linkGoogleIdentity(
  userId: string,
  profile: Pick<GoogleProfile, "providerAccountId" | "email">
): Promise<GoogleLinkResult> {
  return prisma.$transaction(async (tx) => {
    const identity = await tx.userAuthAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider: googleOAuthProvider,
          providerAccountId: profile.providerAccountId
        }
      },
      select: { userId: true }
    });

    if (identity) {
      return identity.userId === userId ? "connected" : "conflict";
    }

    const userLink = await tx.userAuthAccount.findFirst({
      where: { userId, provider: googleOAuthProvider },
      select: { id: true }
    });

    if (userLink) {
      return "conflict";
    }

    await tx.userAuthAccount.create({
      data: {
        userId,
        provider: googleOAuthProvider,
        providerAccountId: profile.providerAccountId,
        email: profile.email
      }
    });

    return "connected";
  });
}

/** Whether the user has a Google identity linked. */
export async function hasGoogleLink(userId: string) {
  const link = await prisma.userAuthAccount.findFirst({
    where: { userId, provider: googleOAuthProvider },
    select: { id: true }
  });

  return link !== null;
}

/**
 * Verifies the OAuth state/nonce cookie pair and exchanges the auth code for a Google identity.
 *
 * In sign-in mode it enters the linked or newly created account and issues a refresh token, like a regular login; the web app gets its access token through session restore, so none ever appears in a URL. In link mode (`linkUserId` in the signed state) it creates no link and issues no session: the callback carries no proof of who is signed in, so it returns a signed `pendingToken` for {@link completeGoogleLink} to redeem under the user's bearer token, reporting problems as a `linkResult` so the caller returns to Profile.
 */
export async function handleGoogleCallback(input: {
  state: string;
  cookieHeader: string | undefined;
  code?: string;
  error?: string;
}) {
  const state = verifyGoogleState(input.state);
  const cookieNonce = readCookie(input.cookieHeader, googleStateCookieName());

  if (!cookieNonce || cookieNonce !== state.nonce) {
    throw new HttpError(400, "Invalid OAuth state");
  }

  if (state.linkUserId) {
    return prepareLink(state.linkUserId, input);
  }

  if (input.error || !input.code) {
    throw new HttpError(401, "Google authentication was cancelled");
  }

  const googleProfile = await fetchGoogleProfile(input.code);
  const user = await findOrCreateGoogleUser(googleProfile);
  const refreshToken = await issueRefreshToken(user.id, state.keepLoggedIn);

  return { refreshToken, redirect: state.redirect };
}

async function fetchGoogleProfile(code: string) {
  const googleTokens = await exchangeGoogleCode(code);
  const profile = await verifyGoogleIdentity(googleTokens.id_token, googleTokens.access_token);
  return { ...profile, email: emailSchema.parse(profile.email) };
}

async function prepareLink(
  linkUserId: string,
  input: { code?: string; error?: string }
): Promise<{ linkResult: "failed" } | { linkResult: "pending"; pendingToken: string }> {
  if (input.error || !input.code) {
    return { linkResult: "failed" };
  }

  try {
    const { providerAccountId, email } = await fetchGoogleProfile(input.code);

    return {
      linkResult: "pending",
      pendingToken: signGoogleLinkPending({ linkUserId, providerAccountId, email })
    };
  } catch (error) {
    console.error("Google account link failed", describeError(error));
    return { linkResult: "failed" };
  }
}

/** Redeems the pending-link cookie for the authenticated user; throws a generic 400 when the cookie is missing, invalid, expired, or was issued for another user. */
export async function completeGoogleLink(
  userId: string,
  cookieHeader: string | undefined
): Promise<GoogleLinkResult> {
  const token = readCookie(cookieHeader, googleLinkPendingCookieName);

  if (!token) {
    throw new HttpError(400, "Google could not be connected");
  }

  const { linkUserId, providerAccountId, email } = verifyGoogleLinkPending(token);

  if (linkUserId !== userId) {
    console.warn("Google link completion rejected: user mismatch");
    throw new HttpError(400, "Google could not be connected");
  }

  return linkGoogleIdentity(userId, { providerAccountId, email });
}
