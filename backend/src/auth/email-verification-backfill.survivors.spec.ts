import { Logger } from "@nestjs/common";
import { EmailVerificationBackfillService } from "./email-verification-backfill.service";

describe("EmailVerificationBackfillService (mutantes sobreviventes)", () => {
  const opts = { send: true, delayMs: 0, force: false, allowLocalhost: false };
  const ok = { alreadyVerified: false, skipped: false };
  const two = [
    { id: "u1", email: "ana@example.com" },
    { id: "u2", email: "bia@example.com" },
  ];
  const build = (over: { users?: typeof two; frontendUrl?: string; dispatch?: jest.Mock } = {}) => {
    const prisma = {
      user: { findMany: jest.fn().mockResolvedValue(over.users ?? two) },
      authChallenge: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const config = {
      get: jest.fn((key: string) => (key === "mail.enabled" ? true : over.frontendUrl)),
    };
    const auth = { dispatchEmailVerification: over.dispatch ?? jest.fn().mockResolvedValue(ok) };
    const service = new EmailVerificationBackfillService(prisma as any, config as any, auth as any);
    return { service, prisma, auth };
  };
  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it("recusa FRONTEND_URL em 127.0.0.1 sem autorizacao e aceita com ela", async () => {
    const { service, auth } = build({ frontendUrl: "http://127.0.0.1:4200" });

    await expect(service.run(opts)).rejects.toThrow(/FRONTEND_URL/);
    expect(auth.dispatchEmailVerification).not.toHaveBeenCalled();
    await expect(service.run({ ...opts, allowLocalhost: true })).resolves.toMatchObject({ sent: 2 });
  });

  it("FRONTEND_URL ausente vira vazio e nao bloqueia o envio", async () => {
    const { service } = build({ frontendUrl: undefined });

    await expect(service.run(opts)).resolves.toMatchObject({ sent: 2, failed: 0 });
  });

  it("sem candidatos nao consulta links pendentes", async () => {
    const { service, prisma } = build({ users: [] });

    await expect(service.run(opts)).resolves.toMatchObject({ candidates: 0, sent: 0 });
    expect(prisma.authChallenge.findMany).not.toHaveBeenCalled();
  });

  it("espera a pausa antes de enviar o proximo", async () => {
    let release: () => void = () => undefined;
    jest.spyOn(global, "setTimeout").mockImplementation(((fn: () => void) => {
      release = fn;
      return 0;
    }) as any);
    const { service, auth } = build();

    const running = service.run({ ...opts, delayMs: 50 });
    await flush();
    expect(auth.dispatchEmailVerification).toHaveBeenCalledTimes(1);

    release();
    await flush();
    release();
    await running;
    expect(auth.dispatchEmailVerification).toHaveBeenCalledTimes(2);
  });

  it("espera a limpeza do link falho antes de seguir para o proximo", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const dispatch = jest.fn().mockRejectedValueOnce(new Error("Resend 500")).mockResolvedValue(ok);
    const { service, prisma } = build({ dispatch });
    prisma.authChallenge.deleteMany.mockReturnValue(new Promise((resolve) => (finish = resolve)));

    const running = service.run(opts);
    await flush();
    expect(prisma.authChallenge.deleteMany).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);

    finish({ count: 1 });
    await expect(running).resolves.toMatchObject({ failed: 1, sent: 1 });
  });
});
