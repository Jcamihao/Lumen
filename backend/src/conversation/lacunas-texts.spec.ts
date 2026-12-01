import {
  LACUNAS_REPLIES,
  cardArchiveDoneText,
  cardArchivePreviewText,
  cardDefaultDoneText,
  cardDefaultPreviewText,
  forecastText,
  goalPickOptionsText,
  historyText,
  insightsText,
  isCardArchiveDraft,
  isCardDefaultDraft,
  isGoalPickDraft,
  isGoalWithdrawDraft,
  recentText,
  riskLabelPt,
  withdrawDoneText,
  withdrawPreviewText,
} from './lacunas-texts';
import type { TxCandidate } from './transaction-change';

const tx = (overrides: Partial<TxCandidate> = {}): TxCandidate => ({
  id: 'tx-1',
  type: 'EXPENSE',
  description: 'Mercado',
  amountCents: 5000,
  date: '2026-11-18',
  createdAt: new Date('2026-11-18T10:00:00.000Z'),
  updatedAt: new Date('2026-11-18T10:00:00.000Z'),
  categoryId: null,
  categoryName: null,
  eligible: true,
  ...overrides,
});

describe('lacunas-texts (contrato 12.4)', () => {
  it('insights: vazio, severidades e corte de 10 com "+N outros"', () => {
    expect(insightsText([])).toBe(LACUNAS_REPLIES.insightsEmpty);
    const text = insightsText([
      { message: 'Info', severity: 'INFO' },
      { message: 'Alerta', severity: 'WARNING' },
      { message: 'Criticou', severity: 'CRITICAL' },
    ]);
    expect(text).toContain('- Info\n');
    expect(text).toContain('- Alerta · atenção');
    expect(text).toContain('- Criticou · crítico');
    const many = insightsText(Array.from({ length: 13 }, (_, index) => ({ message: `Insight ${index}`, severity: 'INFO' })));
    expect(many).toContain('- Insight 9');
    expect(many).not.toContain('- Insight 10');
    expect(many).toContain('+3 outros');
  });

  it('previsao: saldo em reais, dia dd/mm e rotulo de risco', () => {
    expect(forecastText(123456, '2026-11-30', riskLabelPt('LOW'))).toBe('Sua previsão: saldo de R$ 1234,56 em 30/11 — janela tranquila.');
    expect(forecastText(-500, '2026-12-05', riskLabelPt('MEDIUM'))).toBe('Sua previsão: saldo de R$ -5,00 em 05/12 — fique de olho.');
    expect(forecastText(0, '2026-12-31', riskLabelPt('HIGH'))).toBe('Sua previsão: saldo de R$ 0,00 em 31/12 — risco alto.');
    expect(riskLabelPt('OUTRO')).toBe(LACUNAS_REPLIES.riskLow);
  });

  it('ultimos lancamentos: vazio, linhas compactas e "+N outros" pelo total real', () => {
    expect(recentText([])).toBe(LACUNAS_REPLIES.recentEmpty);
    const shown = recentText([tx()], 1);
    expect(shown).toContain('1. 18/11 · Mercado · R$ 50,00');
    expect(shown).not.toContain('outros');
    const many = recentText(Array.from({ length: 10 }, (_, index) => tx({ id: `tx-${index}` })), 12);
    expect(many).toContain('+2 outros');
  });

  it('historico: cabecalho com a meta, "voce" e o nome do grupo, vazio e "+N outros"', () => {
    const rows = [
      { ymd: '2026-11-10', cents: 20000, mine: true, firstName: null },
      { ymd: '2026-11-09', cents: 5000, mine: false, firstName: 'Bia' },
      { ymd: '2026-11-08', cents: 1000, mine: false, firstName: null },
    ];
    const text = historyText('Viagem', rows);
    expect(text).toContain('Aportes da meta "Viagem":');
    expect(text).toContain('- 10/11 · R$ 200,00 · você');
    expect(text).toContain('- 09/11 · R$ 50,00 · Bia');
    expect(text).toContain('- 08/11 · R$ 10,00 · você');
    expect(historyText('Viagem', [])).toContain('Nenhum aporte nessa meta ainda.');
    const many = historyText(
      'Viagem',
      Array.from({ length: 12 }, (_, index) => ({ ymd: '2026-11-01', cents: 100, mine: true as const, firstName: null })),
    );
    expect(many).toContain('+2 outros');
  });

  it('escolha numerada da meta', () => {
    const text = goalPickOptionsText(['Viagem', 'Casa']);
    expect(text).toBe('De qual meta? Responda com o número:\n1. Viagem\n2. Casa');
  });

  it('previas dizem o que vai acontecer e como responder', () => {
    expect(withdrawPreviewText({ amountCents: 20000, goalTitle: 'Viagem', currentCents: 80000 })).toBe(
      'Retirar da meta: R$ 200,00 de "Viagem" (saldo atual: R$ 800,00).\nResponda confirmar para retirar ou cancelar.',
    );
    expect(cardDefaultPreviewText('Nubank')).toContain('Definir "Nubank" como cartão padrão.');
    const archive = cardArchivePreviewText('Nubank');
    expect(archive).toContain('O cartão sai da lista, mas nada é apagado.');
    expect(archive).toContain('O bot não desarquiva');
  });

  it('recibos', () => {
    expect(withdrawDoneText({ title: 'Viagem', amountCents: 20000, currentCents: 60000 })).toBe(
      'Retirados R$ 200,00 da meta "Viagem". Saldo da meta agora: R$ 600,00.',
    );
    expect(cardDefaultDoneText('Nubank')).toBe('Cartão "Nubank" definido como padrão.');
    expect(cardArchiveDoneText('Nubank')).toContain('arquivado');
    expect(cardArchiveDoneText('Nubank')).toContain('use a tela');
  });

  it('guardas so reconhecem o proprio kind', () => {
    expect(isGoalWithdrawDraft({ kind: 'GOAL_WITHDRAW' })).toBe(true);
    expect(isGoalWithdrawDraft({ kind: 'CONTRIBUTION' })).toBe(false);
    expect(isGoalWithdrawDraft(null)).toBe(false);
    expect(isCardDefaultDraft({ kind: 'CARD_DEFAULT' })).toBe(true);
    expect(isCardDefaultDraft({ kind: 'CARD_ARCHIVE' })).toBe(false);
    expect(isCardArchiveDraft({ kind: 'CARD_ARCHIVE' })).toBe(true);
    expect(isCardArchiveDraft({ kind: 'CARD_DEFAULT' })).toBe(false);
    expect(isGoalPickDraft({ kind: 'GOAL_PICK' })).toBe(true);
    expect(isGoalPickDraft({ kind: 'CARD_PICK' })).toBe(false);
  });
});
