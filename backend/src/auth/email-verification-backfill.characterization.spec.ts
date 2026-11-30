import { Logger } from "@nestjs/common";
import { EmailVerificationBackfillService } from "./email-verification-backfill.service";

describe("EmailVerificationBackfillService (caracterizacao)", () => {
  const opts = { send: true, delayMs: 0, force: false, allowLocalhost: false };
  const ok = { alreadyVerified: false, skipped: false };
  const users = [
    { id: "u1", email: "ana@example.com" },
    { id: "u2", email: "bia@example.com" },
    { id: "u3", email: "caio@example.com" },
  ];
  const build = (over: { users?: typeof users; pending?: string[]; dispatch?: jest.Mock } = {}) => {
    const prisma = {
      user: { findMany: jest.fn().mockResolvedValue(over.users ?? users) },
      authChallenge: {
        findMany: jest.fn().mockResolvedValue((over.pending ?? []).map((userId) => ({ userId }))),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const config = { get: jest.fn((k: string) => (k === "mail.enabled" ? true : "https://financelumen.tech")) };
    const auth = { dispatchEmailVerification: over.dispatch ?? jest.fn().mockResolvedValue(ok) };
    return { service: new EmailVerificationBackfillService(prisma as any, config as any, auth as any), prisma, auth };
  };
  let warn: jest.SpyInstance;
  beforeEach(() => { warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined); });
  afterEach(() => jest.restoreAllMocks());

  it("lote misto: pula link valido, marca ja confirmado, envia o resto na ordem", async () => {
    const dispatch = jest.fn().mockResolvedValueOnce(ok).mockResolvedValueOnce({ alreadyVerified: true, skipped: false });
    const { service, auth, prisma } = build({ pending: ["u2"], dispatch });

    const report = await service.run(opts);

    expect(report).toEqual({
      dryRun: false, candidates: 3, skippedAlreadyHasLink: 1, sent: 1, failed: 0,
      lines: ["enviado: a**@example.com", "pulado (ja tem link valido): b**@example.com", "pulado (ja confirmado): c***@example.com"],
    });
    expect(auth.dispatchEmailVerification.mock.calls).toEqual([["u1"], ["u3"]]);
    expect(prisma.authChallenge.deleteMany).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("consultas exatas: sem confirmacao por criacao; links pendentes por userId", async () => {
    const { service, prisma } = build();

    await service.run(opts);

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { emailVerifiedAt: null }, select: { id: true, email: true }, orderBy: { createdAt: "asc" },
    });
    expect(prisma.authChallenge.findMany).toHaveBeenCalledWith({
      where: { userId: { in: ["u1", "u2", "u3"] }, type: "EMAIL_VERIFICATION", completedAt: null, expiresAt: { gt: expect.any(Date) } },
      select: { userId: true },
    });
  });

  it("filtro de email normaliza e aplica take; sem limite nao existe take", async () => {
    const { service, prisma } = build();

    await service.run({ ...opts, send: false, email: "  Ana@Example.COM ", limit: 2 });
    await service.run({ ...opts, send: false });

    const [withFilter, withoutFilter] = prisma.user.findMany.mock.calls.map((call) => call[0]);
    expect(withFilter).toMatchObject({ where: { emailVerifiedAt: null, email: "ana@example.com" }, take: 2 });
    expect(withoutFilter.where).toEqual({ emailVerifiedAt: null });
    expect(withoutFilter).not.toHaveProperty("take");
  });

  it("rerun com todos ja com link valido nao envia nada", async () => {
    const { service, auth, prisma } = build({ pending: ["u1", "u2", "u3"] });

    const report = await service.run(opts);

    expect(report).toMatchObject({ skippedAlreadyHasLink: 3, sent: 0, failed: 0 });
    expect(auth.dispatchEmailVerification).not.toHaveBeenCalled();
    expect(prisma.authChallenge.deleteMany).not.toHaveBeenCalled();
  });

  it("falha com erro nao-Error: log generico, limpa link e segue o lote", async () => {
    const { service, prisma } = build({ dispatch: jest.fn().mockRejectedValueOnce("boom").mockResolvedValue(ok) });
    const report = await service.run(opts);

    expect(report.lines).toEqual(["FALHOU: a**@example.com", "enviado: b**@example.com", "enviado: c***@example.com"]);
    expect(warn).toHaveBeenCalledWith("verification_backfill_failed userId=u1 reason=erro desconhecido");
    expect(prisma.authChallenge.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1", type: "EMAIL_VERIFICATION", completedAt: null } });
  });

  it("envio pulado pelo provedor vira falha com log e limpeza do link", async () => {
    const { service, prisma } = build({ users: [users[0]], dispatch: jest.fn().mockResolvedValue({ alreadyVerified: false, skipped: true }) });

    const report = await service.run(opts);

    expect(report).toMatchObject({ sent: 0, failed: 1, lines: ["FALHOU: a**@example.com"] });
    expect(warn).toHaveBeenCalledWith("verification_backfill_failed userId=u1 reason=provedor de email desligado ou incompleto");
    expect(prisma.authChallenge.deleteMany).toHaveBeenCalledTimes(1);
  });

  it("erro ao limpar link depois da falha e erro ao buscar usuarios sao propagados", async () => {
    const failing = build({ users: [users[0]], dispatch: jest.fn().mockRejectedValue(new Error("Resend 500")) });
    failing.prisma.authChallenge.deleteMany.mockRejectedValue(new Error("db caiu"));
    await expect(failing.service.run(opts)).rejects.toThrow("db caiu");

    const broken = build();
    broken.prisma.user.findMany.mockRejectedValue(new Error("db off"));
    await expect(broken.service.run(opts)).rejects.toThrow("db off");
    expect(broken.auth.dispatchEmailVerification).not.toHaveBeenCalled();
  });

  it("pausa entre envios so com delayMs > 0, tambem depois de falha", async () => {
    const timer = jest.spyOn(global, "setTimeout").mockImplementation(((fn: () => void) => fn()) as any);
    const { service } = build({ users: [users[0], users[1]], dispatch: jest.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue(ok) });

    await service.run({ ...opts, delayMs: 25 });
    expect(timer.mock.calls.map((call) => call[1])).toEqual([25, 25]);

    timer.mockClear();
    await service.run({ ...opts, delayMs: 0 });
    expect(timer).not.toHaveBeenCalled();
  });
});
