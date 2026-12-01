import type { EmailVerificationBackfillReport } from "./backfill.types";

export function createReport(dryRun: boolean, candidates: number): EmailVerificationBackfillReport {
  return { dryRun, candidates, skippedAlreadyHasLink: 0, sent: 0, failed: 0, lines: [] };
}

export function markSkippedWithLink(report: EmailVerificationBackfillReport, label: string) {
  report.skippedAlreadyHasLink += 1;
  report.lines.push(`pulado (ja tem link valido): ${label}`);
}

export function markWouldSend(report: EmailVerificationBackfillReport, label: string) {
  report.lines.push(`enviaria: ${label}`);
}

export function markAlreadyVerified(report: EmailVerificationBackfillReport, label: string) {
  report.lines.push(`pulado (ja confirmado): ${label}`);
}

export function markSent(report: EmailVerificationBackfillReport, label: string) {
  report.sent += 1;
  report.lines.push(`enviado: ${label}`);
}

export function markFailed(report: EmailVerificationBackfillReport, label: string) {
  report.failed += 1;
  report.lines.push(`FALHOU: ${label}`);
}
