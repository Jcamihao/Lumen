import type { EmailVerificationBackfillOptions } from "./backfill.types";

export type BackfillMailSettings = {
  mailEnabled: boolean | undefined;
  frontendUrl: string;
};

export function assertSafeToSend(
  options: Pick<EmailVerificationBackfillOptions, "allowLocalhost">,
  settings: BackfillMailSettings,
) {
  if (!settings.mailEnabled) {
    throw new Error(
      "RESEND_ENABLED esta desligado: nada seria enviado. Ligue o Resend antes de rodar com --send.",
    );
  }

  if (/localhost|127\.0\.0\.1/.test(settings.frontendUrl) && !options.allowLocalhost) {
    throw new Error(
      `FRONTEND_URL aponta para ${settings.frontendUrl}: os links do email ficariam quebrados para o usuario. Defina FRONTEND_URL com o dominio publico.`,
    );
  }
}
