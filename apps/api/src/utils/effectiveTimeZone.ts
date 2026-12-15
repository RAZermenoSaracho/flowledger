import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../db/prisma.js";

/**
 * The IANA zone that interprets a user's local dates: the request's `timeZone`, else the profile `User.timeZone`,
 * else `UTC`. The profile is read only when the request names no zone.
 */
export async function resolveEffectiveTimeZone(
  userId: string,
  requestTimeZone?: string | null,
  client: PrismaClient | Prisma.TransactionClient = prisma
): Promise<string> {
  if (requestTimeZone) return requestTimeZone;
  const user = await client.user.findUnique({ where: { id: userId }, select: { timeZone: true } });
  return user?.timeZone ?? "UTC";
}
