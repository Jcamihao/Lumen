import { buildBypass } from "./mfa-email-bypass.fixture";

describe("MfaEmailBypassService — concorrencia", () => {
  it("two simultaneous verifications with the right code issue tokens only once", async () => {
    const h = buildBypass();
    const { bypassChallengeId, otp } = await h.requestCode();
    const results = await Promise.allSettled([
      h.service.verify({ bypassChallengeId, code: otp }),
      h.service.verify({ bypassChallengeId, code: otp }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(h.tokens.issueForUser).toHaveBeenCalledTimes(1);
  });
});
