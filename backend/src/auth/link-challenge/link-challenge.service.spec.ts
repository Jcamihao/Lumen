import { BadRequestException } from "@nestjs/common";
import { AuthChallengeType } from "@prisma/client";
import { hashSecret } from "../session/secret-hash";
import { LinkChallengeService } from "./link-challenge.service";

const TYPE = AuthChallengeType.PASSWORD_RESET;

describe("LinkChallengeService", () => {
  const build = (row: Record<string, unknown> | null, updateCount = 1) => {
    const prisma = {
      authChallenge: {
        findUnique: jest.fn().mockResolvedValue(row),
        updateMany: jest.fn().mockResolvedValue({ count: updateCount }),
        deleteMany: jest.fn(),
        create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
      },
    };
    const config = { get: jest.fn().mockReturnValue("https://app.exemplo.com") };
    return { prisma, service: new LinkChallengeService(config as any, prisma as any) };
  };
  const openRow = (extra: Record<string, unknown> = {}) => ({
    id: "c1", userId: "u1", type: TYPE, token: hashSecret("segredo"),
    completedAt: null, expiresAt: new Date(Date.now() + 60_000), ...extra,
  });

  afterEach(() => jest.useRealTimers());

  it("creates a secret with at least 256 bits of entropy (43 base64url chars)", async () => {
    const { service } = build(null);
    const { secret } = await service.create("u1", TYPE, 1000, { ipAddress: null, userAgent: null });
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("rejects when the challenge expires exactly now", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-01-01T10:00:00Z"));
    const { service } = build(openRow({ expiresAt: new Date("2026-01-01T10:00:00Z") }));
    await expect(service.consume("c1", "segredo", TYPE)).rejects.toThrow(BadRequestException);
  });

  it("rejects an already completed challenge on its own, not only through the atomic update", async () => {
    const { service, prisma } = build(openRow({ completedAt: new Date() }), 1);
    await expect(service.consume("c1", "segredo", TYPE)).rejects.toThrow(BadRequestException);
    expect(prisma.authChallenge.updateMany).not.toHaveBeenCalled();
  });

  it("rejects when another request consumed the link between the read and the update", async () => {
    const { service } = build(openRow(), 0);
    await expect(service.consume("c1", "segredo", TYPE)).rejects.toThrow(BadRequestException);
  });

  it("rejects a challenge without stored token as invalid link, not as server error", async () => {
    const { service } = build(openRow({ token: null }));
    await expect(service.consume("c1", "segredo", TYPE)).rejects.toThrow(BadRequestException);
  });

  it("consumes a valid link and returns its user", async () => {
    const { service } = build(openRow());
    await expect(service.consume("c1", "segredo", TYPE)).resolves.toBe("u1");
  });
});
