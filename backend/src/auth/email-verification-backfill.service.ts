import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { AuthService } from "./auth.service";
import { assertSafeToSend, BackfillMailSettings } from "./email-backfill/assert-safe-to-send";
import { EmailVerificationBackfillOptions, EmailVerificationBackfillReport } from "./email-backfill/backfill.types";
import { discardPendingLinks, findUsersWithValidLink } from "./email-backfill/auth-challenge-queries";
import { findCandidates } from "./email-backfill/select-candidates";
import {
  createReport,
  markAlreadyVerified,
  markFailed,
  markSent,
  markSkippedWithLink,
  markWouldSend,
} from "./email-backfill/backfill-report";
import { failureReason } from "./email-backfill/failure-reason";
import { maskEmail } from "./email-backfill/mask-email";
import { pause } from "./email-backfill/pause";

export type { EmailVerificationBackfillOptions, EmailVerificationBackfillReport } from "./email-backfill/backfill.types";
export { maskEmail } from "./email-backfill/mask-email";

type BackfillUser = { id: string; email: string };

/**
 * Manda o email de confirmacao para contas que ja existiam antes do fluxo de
 * confirmacao (emailVerifiedAt nulo). Roda por linha de comando, nao por rota:
 * nao ha endpoint que dispare email em massa.
 *
 * Seguro para repetir: quem ja recebeu um link ainda valido e pulado, e se um
 * envio falha o link recem-criado e removido para a proxima rodada tentar de
 * novo.
 */
@Injectable()
export class EmailVerificationBackfillService {
  private readonly logger = new Logger(EmailVerificationBackfillService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
  ) {}

  async run(options: EmailVerificationBackfillOptions): Promise<EmailVerificationBackfillReport> {
    if (options.send) {
      assertSafeToSend(options, this.mailSettings());
    }

    const users = await findCandidates(this.prisma, options);
    const withValidLink = options.force
      ? new Set<string>()
      : await findUsersWithValidLink(this.prisma, users.map((user) => user.id));
    const report = createReport(!options.send, users.length);

    for (const user of users) {
      await this.processUser(user, options, withValidLink, report);
    }

    return report;
  }

  private mailSettings(): BackfillMailSettings {
    return {
      mailEnabled: this.configService.get<boolean>("mail.enabled"),
      frontendUrl: this.configService.get<string>("app.frontendUrl") ?? "",
    };
  }

  private async processUser(
    user: BackfillUser,
    options: EmailVerificationBackfillOptions,
    withValidLink: Set<string>,
    report: EmailVerificationBackfillReport,
  ) {
    const label = maskEmail(user.email);

    if (withValidLink.has(user.id)) {
      markSkippedWithLink(report, label);
      return;
    }

    if (!options.send) {
      markWouldSend(report, label);
      return;
    }

    await this.sendTo(user, label, report);
    await pause(options.delayMs);
  }

  private async sendTo(user: BackfillUser, label: string, report: EmailVerificationBackfillReport) {
    try {
      const result = await this.authService.dispatchEmailVerification(user.id);

      if (result.alreadyVerified) {
        markAlreadyVerified(report, label);
      } else if (result.skipped) {
        throw new Error("provedor de email desligado ou incompleto");
      } else {
        markSent(report, label);
      }
    } catch (error) {
      markFailed(report, label);
      this.logger.warn(`verification_backfill_failed userId=${user.id} reason=${failureReason(error)}`);
      // Sem email entregue nao deve sobrar um link "valido" que faria a
      // proxima rodada pular esta pessoa.
      await discardPendingLinks(this.prisma, user.id);
    }
  }
}
