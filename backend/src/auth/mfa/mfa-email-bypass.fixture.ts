import { randomUUID } from "crypto";
import { MfaEmailBypassService } from "./mfa-email-bypass.service";

export type Challenge = {
  id: string;
  userId: string;
  type: string;
  token: string | null;
  expiresAt: Date;
  completedAt: Date | null;
  user: { id: string; email: string; name: string };
};

export const user = { id: "user-1", email: "marina@exemplo.com", name: "Marina" };

export const buildBypass = () => {
  const rows: Challenge[] = [];
  const add = (type: string, extra: Partial<Challenge> = {}) => {
    const row: Challenge = {
      id: randomUUID(), userId: user.id, type, token: null, completedAt: null, user,
      expiresAt: new Date(Date.now() + 60_000), ...extra,
    };
    rows.push(row);
    return row;
  };
  const prisma = {
    authChallenge: {
      findUnique: jest.fn(async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (rows[i].userId === where.userId && rows[i].type === where.type && !rows[i].completedAt) rows.splice(i, 1);
        }
      }),
      create: jest.fn(async ({ data }: any) => add(data.type, data)),
      update: jest.fn(async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id)!, data)),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id && r.completedAt === where.completedAt);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
  };
  const users = { updateLastLogin: jest.fn().mockResolvedValue(undefined) };
  const mail = { sendMfaBypassEmail: jest.fn().mockResolvedValue({}) };
  const gate = { assertFeatureEnabled: jest.fn() };
  const tokens = { issueForUser: jest.fn().mockResolvedValue({ accessToken: "tok" }) };
  const service = new MfaEmailBypassService(prisma as any, users as any, mail as any, gate as any, tokens as any);
  const requestCode = async () => {
    const login = add("MFA_LOGIN");
    const { bypassChallengeId } = await service.request({ challengeId: login.id });
    return { bypassChallengeId, otp: mail.sendMfaBypassEmail.mock.calls.at(-1)![0].otp as string };
  };
  return { rows, add, prisma, users, mail, gate, tokens, service, requestCode };
};
