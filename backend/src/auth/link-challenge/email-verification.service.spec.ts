import { AuthService } from "../auth.service";
import { EmailVerificationService } from "./email-verification.service";

describe("EmailVerificationService.dispatchEmailVerification", () => {
  const build = (dispatch: unknown) => {
    const users = { findById: jest.fn().mockResolvedValue({ email: "a@b.com", name: "A", emailVerifiedAt: null }) };
    const mail = { sendEmailVerificationEmail: jest.fn().mockResolvedValue(dispatch) };
    const links = {
      create: jest.fn().mockResolvedValue({ challengeId: "c", secret: "s" }),
      buildFrontendLink: jest.fn().mockReturnValue("https://app/verify"),
    };
    const config = { get: jest.fn().mockReturnValue(48) };
    return new EmailVerificationService(config as any, mail as any, users as any, links as any);
  };

  it("reports skipped when the mail provider skipped the send", async () => {
    await expect(build({ skipped: true }).dispatchEmailVerification("u1")).resolves.toEqual({
      alreadyVerified: false,
      skipped: true,
    });
  });

  it("reports not skipped when the mail was sent", async () => {
    await expect(build({}).dispatchEmailVerification("u1")).resolves.toEqual({ alreadyVerified: false, skipped: false });
  });

  it("AuthService hands the dispatch result through to the caller (backfill)", async () => {
    const emailVerification = { dispatchEmailVerification: jest.fn().mockResolvedValue({ alreadyVerified: false, skipped: true }) };
    const auth = new AuthService(...([{}, {}, {}, emailVerification, {}, {}, {}] as [any, any, any, any, any, any, any]));
    await expect(auth.dispatchEmailVerification("u1")).resolves.toEqual({ alreadyVerified: false, skipped: true });
    expect(emailVerification.dispatchEmailVerification).toHaveBeenCalledWith("u1", undefined);
  });
});
