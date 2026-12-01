import { ALERT_REPLIES, AlertRow, alertCandidateListText, alertDateLabel, alertMarkAllText, alertMarkOneText, alertsReadText, truncateAlertTitle } from './alert-mark';

/** Central de alertas por conversa (contrato 12.3, D4/D5): textos das leituras e das prévias. */

const TZ = 'America/Sao_Paulo';
const row = (id: string, title: string, isRead: boolean, createdAt: string): AlertRow => ({ id, title, isRead, createdAt: new Date(createdAt) });

describe('leitura "meus alertas" (D4)', () => {
  it('vazio', () => {
    expect(alertsReadText([], TZ)).toBe('Nenhum alerta.');
  });

  it('cabeçalho com a contagem de não lidos; linha sem número, com lido/não lido', () => {
    const text = alertsReadText(
      [row('n1', 'Fatura fechou', false, '2026-11-15T09:00:00Z'), row('n2', 'Backup concluído', true, '2026-11-14T09:00:00Z')],
      TZ,
    );
    expect(text).toBe('Alertas (1 não lidos):\n- Fatura fechou · 15/11/2026 · não lido\n- Backup concluído · 14/11/2026 · lido');
  });

  it('tudo lido perde a contagem', () => {
    const text = alertsReadText([row('n1', 'Fatura fechou', true, '2026-11-15T09:00:00Z')], TZ);
    expect(text.startsWith('Alertas:\n')).toBe(true);
  });

  it('data pelo fuso de quem fala: 23h UTC do dia 14 ainda é dia 14 em São Paulo', () => {
    expect(alertDateLabel(new Date('2026-11-15T02:00:00Z'), TZ)).toBe('14/11/2026');
    expect(alertDateLabel(new Date('2026-11-15T02:00:00Z'), 'Asia/Tokyo')).toBe('15/11/2026');
  });

  it('título comprido é cortado', () => {
    const long = 'a'.repeat(80);
    expect(truncateAlertTitle(long)).toBe(`${'a'.repeat(59)}…`);
    expect(alertsReadText([row('n1', long, false, '2026-11-15T09:00:00Z')], TZ)).toContain('…');
  });
});

describe('marcação (D5)', () => {
  it('lista numerada só dos candidatos', () => {
    const text = alertCandidateListText([row('n1', 'Fatura fechou', false, '2026-11-15T09:00:00Z')], TZ);
    expect(text).toBe(`${ALERT_REPLIES.pickHeaderAlert}\n1) Fatura fechou · 15/11/2026`);
  });

  it('prévia de um', () => {
    expect(alertMarkOneText('Fatura fechou')).toBe('Marcar como lido: Fatura fechou.\nResponda confirmar para marcar ou cancelar.');
  });

  it('prévia de todos com singular e plural', () => {
    expect(alertMarkAllText(1).startsWith('Marcar como lido: 1 alerta.')).toBe(true);
    expect(alertMarkAllText(3).startsWith('Marcar como lidos: 3 alertas.')).toBe(true);
  });
});
