import { UsageReport } from '../billing/entitlements.service';

/**
 * Conta por conversa (contrato 12.3, D6 e D7): consulta de plano/limites (só leitura) e rascunho de
 * feedback (vira SupportRequest pelo serviço da tela). Textos e regras de tamanho ficam aqui.
 */

/** D6: mudar plano é decisão com pagamento — fica na tela (aprovado pelo dono em 2026-11-25). */
export const PLAN_CHANGE_REDIRECT = 'Mudar de plano é pela tela: menu Conta > Assinatura.';

/** Regras do CreateSupportRequestDto para o texto do bot. */
export const FEEDBACK_MESSAGE_MIN = 12;
export const FEEDBACK_MESSAGE_MAX = 5000;
/** Assunto (DTO: 4 a 120): os primeiros caracteres da mensagem. */
export const FEEDBACK_SUBJECT_MAX = 60;

export const FEEDBACK_REPLIES = {
  askMessage: 'Qual mensagem? Escreva seu feedback.',
  messageShort: `A mensagem precisa ter pelo menos ${FEEDBACK_MESSAGE_MIN} letras.`,
  messageLong: `A mensagem passou de ${FEEDBACK_MESSAGE_MAX} caracteres. Use um texto menor.`,
  createConfirm: 'Responda confirmar para enviar ou cancelar.',
  sendFailed: 'Não consegui enviar agora. Tente de novo.',
} as const;

/** Assunto do SupportRequest: começo da mensagem (a tela manda assunto próprio; o bot deduz). */
export function feedbackSubject(message: string): string {
  const trimmed = message.trim();
  return trimmed.length <= FEEDBACK_SUBJECT_MAX ? trimmed : trimmed.slice(0, FEEDBACK_SUBJECT_MAX).trimEnd();
}

export function feedbackDraftText(draft: { type: 'FEEDBACK' | 'BUG_REPORT'; message: string | null }): string {
  const header = draft.type === 'BUG_REPORT' ? 'Enviar relatório de bug' : 'Enviar comentário';
  const body = draft.message === null ? 'a informar' : draft.message.length > 160 ? `${draft.message.slice(0, 159)}…` : draft.message;
  return [`${header}: ${body}`, FEEDBACK_REPLIES.createConfirm].join('\n');
}

/** Rótulos das linhas de uso (mesmos nomes das seções da tela de plano). */
export const RESOURCE_PT: Array<{ key: keyof UsageReport['resources']; label: string }> = [
  { key: 'goals', label: 'Metas' },
  { key: 'envelopes', label: 'Reservas' },
  { key: 'recurringTransactions', label: 'Contas fixas' },
  { key: 'installmentPurchases', label: 'Parcelados' },
  { key: 'creditCards', label: 'Cartões' },
];

/** D6: com billing desligado a tela mostra só o plano; aqui o bot diz por quê. */
export function planUsageText(usage: UsageReport, planLabel: string): string {
  const lines = [`Seu plano: ${planLabel}.`];
  if (!usage.enforced) {
    lines.push('Limites não estão ativos no momento.');
    return lines.join('\n');
  }
  for (const { key, label } of RESOURCE_PT) {
    const line = usage.resources[key];
    lines.push(line.limit === null ? `${label}: ${line.used} (sem limite)` : `${label}: ${line.used} de ${line.limit}`);
  }
  const selah = usage.selahQuestions;
  const resets = selah.resetsAt.slice(8, 10);
  const resetMonth = selah.resetsAt.slice(5, 7);
  const when = selah.limit === null ? '' : ` (renova em ${resets}/${resetMonth})`;
  lines.push(selah.limit === null ? `Selah: ${selah.used} (sem limite)` : `Selah: ${selah.used} de ${selah.limit}${when}`);
  return lines.join('\n');
}
