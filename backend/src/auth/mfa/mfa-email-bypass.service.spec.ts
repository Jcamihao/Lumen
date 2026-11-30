import * as bcrypt from "bcryptjs";
import { UnauthorizedException } from "@nestjs/common";
import { buildBypass as build, Challenge, user } from "./mfa-email-bypass.fixture";

describe("MfaEmailBypassService", () => {
  it("emits a 6-digit code, stores only its bcrypt hash, expires in 10 min and emails it", async () => {
    const h = build();
    const before = Date.now();
    const { bypassChallengeId, otp } = await h.requestCode();
    const stored = h.rows.find((r) => r.id === bypassChallengeId)!;
    expect(otp).toMatch(/^[1-9]\d{5}$/);
    expect(stored.token).not.toBe(otp);
    expect(await bcrypt.compare(otp, stored.token!)).toBe(true);
    expect(stored.expiresAt.getTime() - before).toBeGreaterThan(9.9 * 60_000);
    expect(stored.expiresAt.getTime() - before).toBeLessThan(10.1 * 60_000);
    expect(h.mail.sendMfaBypassEmail).toHaveBeenCalledWith({ email: user.email, name: user.name, otp });
    expect(h.gate.assertFeatureEnabled).toHaveBeenCalled();
  });

  it("a new request invalidates the previous pending code", async () => {
    const h = build();
    const first = await h.requestCode();
    await h.requestCode();
    await expect(h.service.verify({ bypassChallengeId: first.bypassChallengeId, code: first.otp })).rejects.toThrow(UnauthorizedException);
    expect(h.rows.filter((r) => r.type === "MFA_EMAIL_BYPASS")).toHaveLength(1);
  });

  it.each([
    ["wrong type", { type: "PASSWORD_RESET" }],
    ["expired", { expiresAt: new Date(Date.now() - 1) }],
    ["already completed", { completedAt: new Date() }],
  ])("request rejects a login challenge that is %s", async (_label, extra) => {
    const h = build();
    const login = h.add("MFA_LOGIN", extra as Partial<Challenge>);
    await expect(h.service.request({ challengeId: login.id })).rejects.toThrow(UnauthorizedException);
    expect(h.mail.sendMfaBypassEmail).not.toHaveBeenCalled();
  });

  it("verify issues tokens once for the right code and consumes it", async () => {
    const h = build();
    const { bypassChallengeId, otp } = await h.requestCode();
    await expect(h.service.verify({ bypassChallengeId, code: otp })).resolves.toEqual({ accessToken: "tok" });
    expect(h.users.updateLastLogin).toHaveBeenCalledWith(user.id);
    expect(h.gate.assertFeatureEnabled).toHaveBeenCalledTimes(2);
    await expect(h.service.verify({ bypassChallengeId, code: otp })).rejects.toThrow(UnauthorizedException);
    expect(h.tokens.issueForUser).toHaveBeenCalledTimes(1);
  });

  it("verify rejects a wrong code without consuming the challenge", async () => {
    const h = build();
    const { bypassChallengeId, otp } = await h.requestCode();
    const wrong = otp === "123456" ? "654321" : "123456";
    await expect(h.service.verify({ bypassChallengeId, code: wrong })).rejects.toThrow("Codigo de recuperacao invalido.");
    expect(h.tokens.issueForUser).not.toHaveBeenCalled();
    expect(h.rows.find((r) => r.id === bypassChallengeId)!.completedAt).toBeNull();
  });

  it.each([
    ["expired", { expiresAt: new Date(Date.now() - 1) }],
    ["wrong type", { type: "MFA_LOGIN" }],
  ])("verify rejects a challenge that is %s even with the right code", async (_label, extra) => {
    const h = build();
    const { bypassChallengeId, otp } = await h.requestCode();
    Object.assign(h.rows.find((r) => r.id === bypassChallengeId)!, extra);
    await expect(h.service.verify({ bypassChallengeId, code: otp })).rejects.toThrow(UnauthorizedException);
    expect(h.tokens.issueForUser).not.toHaveBeenCalled();
  });
});
