import { UsageReport } from '../billing/entitlements.service';
import { FEEDBACK_REPLIES, PLAN_CHANGE_REDIRECT, feedbackDraftText, feedbackSubject, planUsageText } from './conta-texts';

/** Conta por conversa (contrato 12.3, D6/D7): consulta de plano e textos do feedback. */

const usage = (overrides: Partial<UsageReport> = {}): UsageReport => ({
  enforced: true,
  plan: 'INDIVIDUAL',
  resources: {
    goals: { used: 2, limit: 5 },
    envelopes: { used: 0, limit: 10 },
    recurringTransactions: { used: 3, limit: 3 },
    installmentPurchases: { used: 10, limit: null },
    creditCards: { used: 1, limit: 5 },
  },
  selahQuestions: { used: 4, limit: 10, resetsAt: '2026-12-01T00:00:00.000Z' },
  ...overrides,
});

describe('"meu plano" (D6)', () => {
  it('plano com uma linha por recurso e o Selah com a renovação', () => {
    expect(planUsageText(usage(), 'Individual')).toBe(
      [
        'Seu plano: Individual.',
        'Metas: 2 de 5',
        'Reservas: 0 de 10',
        'Contas fixas: 3 de 3',
        'Parcelados: 10 (sem limite)',
        'Cartões: 1 de 5',
        'Selah: 4 de 10 (renova em 01/12)',
      ].join('\n'),
    );
  });

  it('com billing desligado mostra só o plano e diz por quê (a tela decide pelo enabled() também)', () => {
    expect(planUsageText(usage({ enforced: false }), 'Grátis')).toBe('Seu plano: Grátis.\nLimites não estão ativos no momento.');
  });

  it('Selah sem limite não fala de renovação', () => {
    const text = planUsageText(usage({ selahQuestions: { used: 30, limit: null, resetsAt: '2026-12-01T00:00:00.000Z' } }), 'Família');
    expect(text).toContain('Selah: 30 (sem limite)');
    expect(text).not.toContain('renova');
  });

  it('mudar de plano é sempre devolvido para a tela', () => {
    expect(PLAN_CHANGE_REDIRECT).toBe('Mudar de plano é pela tela: menu Conta > Assinatura.');
  });
});

describe('feedback (D7)', () => {
  it('assunto são os primeiros caracteres da mensagem (limite 60 do recorte da sessão)', () => {
    expect(feedbackSubject('adorei o app')).toBe('adorei o app');
    const long = 'palavra '.repeat(20).trim();
    const subject = feedbackSubject(long);
    expect(subject.length).toBeLessThanOrEqual(60);
    expect(long.startsWith(subject)).toBe(true);
  });

  it('prévia com tipo pelo verbo e texto neutro', () => {
    expect(feedbackDraftText({ type: 'FEEDBACK', message: 'o tema escuro faria bem' })).toBe(
      'Enviar comentário: o tema escuro faria bem\nResponda confirmar para enviar ou cancelar.',
    );
    expect(feedbackDraftText({ type: 'BUG_REPORT', message: 'o saldo não bate com a fatura' })).toContain('Enviar relatório de bug');
  });

  it('sem mensagem ainda: "a informar"', () => {
    expect(feedbackDraftText({ type: 'FEEDBACK', message: null })).toContain('a informar');
  });

  it('a pergunta e os limites seguem o DTO da tela (12 a 5000)', () => {
    expect(FEEDBACK_REPLIES.askMessage).toBe('Qual mensagem? Escreva seu feedback.');
    expect(FEEDBACK_REPLIES.messageShort).toContain('12');
    expect(FEEDBACK_REPLIES.messageLong).toContain('5000');
  });
});
