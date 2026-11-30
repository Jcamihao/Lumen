import { AuthEmailController } from "./auth-email.controller";

describe("AuthEmailController.resendVerification", () => {
  it("takes the user from the authenticated token, never from the body", async () => {
    const authService = { resendEmailVerification: jest.fn().mockResolvedValue({ success: true }) };
    const controller = new AuthEmailController(authService as any);
    const request = { body: { userId: "outro-usuario" } } as any;

    await controller.resendVerification({ sub: "user-do-token" } as any, request);

    expect(authService.resendEmailVerification).toHaveBeenCalledWith("user-do-token", request);
  });
});
