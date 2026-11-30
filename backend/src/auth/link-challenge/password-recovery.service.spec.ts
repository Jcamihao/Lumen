import { PasswordRecoveryService } from "./password-recovery.service";

describe("PasswordRecoveryService.forgotPassword", () => {
  const build = (ttlMinutes: number) => {
    const user = { id: "u1", email: "marina@exemplo.com", name: "Marina" };
    const users = { findByEmail: jest.fn().mockResolvedValue(user) };
    const mail = { sendPasswordResetEmail: jest.fn().mockResolvedValue({}) };
    const links = {
      create: jest.fn().mockResolvedValue({ challengeId: "c1", secret: "s" }),
      buildFrontendLink: jest.fn().mockReturnValue("https://app/reset"),
    };
    const config = { get: jest.fn((_key: string) => ttlMinutes) };
    const service = new PasswordRecoveryService(config as any, mail as any, users as any, {} as any, links as any);
    return { service, users, mail, links };
  };

  it("looks the account up by the trimmed, lowercased email", async () => {
    const { service, users } = build(60);
    await service.forgotPassword({ email: "  Marina@Exemplo.COM " });
    expect(users.findByEmail).toHaveBeenCalledWith("marina@exemplo.com");
  });

  it("uses the configured reset lifetime for both the challenge and the email", async () => {
    const { service, links, mail } = build(15);
    await service.forgotPassword({ email: "marina@exemplo.com" });
    expect(links.create).toHaveBeenCalledWith("u1", "PASSWORD_RESET", 15 * 60 * 1000, expect.anything());
    expect(mail.sendPasswordResetEmail).toHaveBeenCalledWith(
      expect.objectContaining({ expiresInMinutes: 15, resetUrl: "https://app/reset" }),
    );
  });
});
