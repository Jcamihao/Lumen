import type { PrismaService } from "../../prisma/prisma.service";
import type { EmailVerificationBackfillOptions } from "./backfill.types";

export function findCandidates(prisma: PrismaService, options: EmailVerificationBackfillOptions) {
  return prisma.user.findMany({
    where: {
      emailVerifiedAt: null,
      ...(options.email ? { email: options.email.trim().toLowerCase() } : {}),
    },
    select: { id: true, email: true },
    orderBy: { createdAt: "asc" },
    ...(options.limit ? { take: options.limit } : {}),
  });
}
