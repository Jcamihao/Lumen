import { AuthChallengeType } from "@prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";

export async function findUsersWithValidLink(prisma: PrismaService, userIds: string[]) {
  if (userIds.length === 0) {
    return new Set<string>();
  }

  const pending = await prisma.authChallenge.findMany({
    where: {
      userId: { in: userIds },
      type: AuthChallengeType.EMAIL_VERIFICATION,
      completedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { userId: true },
  });

  return new Set(pending.map((challenge) => challenge.userId));
}

export function discardPendingLinks(prisma: PrismaService, userId: string) {
  return prisma.authChallenge.deleteMany({
    where: {
      userId,
      type: AuthChallengeType.EMAIL_VERIFICATION,
      completedAt: null,
    },
  });
}
