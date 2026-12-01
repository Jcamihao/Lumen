import {
  REMINDER_REPLIES,
  describeReminder,
  matchesReminderTitle,
  parseReminderChange,
  reminderDateLabel,
  reminderDraftText,
  remindAtLabel,
  tomorrowYmd,
  utcMsForWallClock,
  ymdInZone,
} from './reminder-change';

/**
 * Lembretes por conversa (contrato 12.3): D2 é todo aqui — a hora 09:00 no fuso de quem fala, o
 * "amanhã" calculado no dia de quem fala, e a máquina de editar sem "sem data".
 */

describe('instante das 09:00 no fuso (D2)', () => {
  it('São Paulo: 09:00 local são 12:00 UTC (fuso sem DFS desde 2019)', () => {
    expect(utcMsForWallClock('2026-11-26', 9, 0, 'America/Sao_Paulo')).toBe(Date.UTC(2026, 10, 26, 12, 0, 0));
  });

  it('UTC e Tóquio batem com o deslocamento de cada um', () => {
    expect(utcMsForWallClock('2026-11-26', 9, 0, 'UTC')).toBe(Date.UTC(2026, 10, 26, 9, 0, 0));
    expect(utcMsForWallClock('2026-11-26', 9, 0, 'Asia/Tokyo')).toBe(Date.UTC(2026, 10, 26, 0, 0, 0));
  });

  it('fuso com DFS: antes da transição é GMT e depois é BST (as duas passadas de offset estabilizam)', () => {
    expect(utcMsForWallClock('2026-03-20', 9, 0, 'Europe/London')).toBe(Date.UTC(2026, 2, 20, 9, 0, 0));
    expect(utcMsForWallClock('2026-03-31', 9, 0, 'Europe/London')).toBe(Date.UTC(2026, 2, 31, 8, 0, 0));
  });

  it('fuso inválido cai em UTC em vez de explodir (mesma regra de localToday)', () => {
    expect(utcMsForWallClock('2026-11-26', 9, 0, 'Bogu/Fake')).toBe(Date.UTC(2026, 10, 26, 9, 0, 0));
  });

  it('ymdInZone devolve o dia de quem fala (noite de SP ainda é dia anterior em UTC)', () => {
    expect(ymdInZone(new Date('2026-11-26T01:00:00Z'), 'America/Sao_Paulo')).toBe('2026-11-25');
    expect(ymdInZone(new Date('2026-11-26T01:00:00Z'), 'Asia/Tokyo')).toBe('2026-11-26');
  });
});

describe('rótulos de data (hoje, amanhã, dd/mm — sempre às 09:00)', () => {
  const TODAY = '2026-11-15';

  it('amanhã do calendário (virada de mês incluída)', () => {
    expect(tomorrowYmd(TODAY)).toBe('2026-11-16');
    expect(tomorrowYmd('2026-11-30')).toBe('2026-12-01');
    expect(tomorrowYmd('2028-02-28')).toBe('2028-02-29');
  });

  it('hoje e amanhã têm nome; o resto é dd/mm', () => {
    expect(reminderDateLabel(TODAY, TODAY)).toBe('hoje às 09:00');
    expect(reminderDateLabel('2026-11-16', TODAY)).toBe('amanhã às 09:00');
    expect(reminderDateLabel('2026-12-25', TODAY)).toBe('25/12 às 09:00');
    expect(reminderDateLabel('2026-11-10', TODAY)).toBe('10/11 às 09:00');
  });

  it('rótulo do instante gravado, lido pelo fuso de quem fala', () => {
    const instant = new Date(Date.UTC(2026, 10, 16, 2, 0, 0)); // 23:00 de 15/11 em São Paulo; 11:00 de 16/11 em Tóquio.
    expect(remindAtLabel(instant, 'America/Sao_Paulo', TODAY)).toBe('hoje às 09:00');
    expect(remindAtLabel(instant, 'Asia/Tokyo', TODAY)).toBe('amanhã às 09:00');
  });

  it('linha da lista e descrição', () => {
    const candidate = {
      id: 'r1',
      title: 'Pagar luz',
      status: 'SCHEDULED' as const,
      remindAt: new Date(Date.UTC(2026, 10, 16, 12, 0, 0)),
      updatedAt: new Date(),
    };
    expect(describeReminder(candidate, 'America/Sao_Paulo', TODAY)).toBe('Pagar luz · amanhã às 09:00');
  });
});

describe('busca por título (contém, sem acento e caixa)', () => {
  it('casa substring normalizada', () => {
    expect(matchesReminderTitle('Pagar LUZ', 'pagar luz')).toBe(true);
    expect(matchesReminderTitle('Pagar água', 'pagar luz')).toBe(false);
  });
});

describe('editar lembrete: uma mudança por mensagem (D3)', () => {
  const TODAY = '2026-11-15';

  it('título e nome', () => {
    expect(parseReminderChange('título pagar o boleto', TODAY)).toEqual({ ok: true, field: 'title', text: 'pagar o boleto' });
    expect(parseReminderChange('nome lavar o carro', TODAY)).toEqual({ ok: true, field: 'title', text: 'lavar o carro' });
  });

  it('data, para e prazo pelos tokens do parser global', () => {
    expect(parseReminderChange('data 12/12', TODAY)).toEqual({ ok: true, field: 'remindAt', ymd: '2026-12-12' });
    expect(parseReminderChange('para hoje', TODAY)).toEqual({ ok: true, field: 'remindAt', ymd: TODAY });
    expect(parseReminderChange('prazo 05/01/2027', TODAY)).toEqual({ ok: true, field: 'remindAt', ymd: '2027-01-05' });
  });

  it('data no passado recusada (D2): o lembrete não nasce atrasado', () => {
    expect(parseReminderChange('data 12/11', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.pastDate });
    expect(parseReminderChange('para ontem', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.pastDate });
  });

  it('"sem data" não existe em lembrete (o modelo exige remindAt)', () => {
    expect(parseReminderChange('sem data', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.noNoDate });
  });

  it('data inválida e texto sem forma', () => {
    expect(parseReminderChange('data 13/13', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.dateInvalid });
    expect(parseReminderChange('data', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.changeNotUnderstoodReminder });
    expect(parseReminderChange('cor com roxo', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.changeNotUnderstoodReminder });
  });

  it('título curto e comprido', () => {
    expect(parseReminderChange('título a', TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.titleShort });
    expect(parseReminderChange(`título ${'x'.repeat(201)}`, TODAY)).toEqual({ ok: false, text: REMINDER_REPLIES.titleLong });
  });
});

describe('prévia do rascunho novo (D8: texto neutro)', () => {
  it('nome e quando, com o pedir confirmar', () => {
    expect(reminderDraftText({ title: 'Pagar luz', ymd: '2026-11-16' }, '2026-11-15')).toBe(
      'Criar lembrete: Pagar luz · amanhã às 09:00.\nResponda confirmar para criar ou cancelar.',
    );
  });

  it('sem nome ainda: "a informar"', () => {
    expect(reminderDraftText({ title: null, ymd: '2026-11-16' }, '2026-11-15')).toContain('a informar');
  });
});
