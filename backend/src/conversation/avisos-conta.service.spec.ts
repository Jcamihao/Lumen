import { randomUUID } from 'crypto';
import { ConversationService } from './conversation.service';
import { ConversationInput } from './conversation.types';

/**
 * Motor de conversa em Avisos e Conta (contrato 12.3): lembretes (criar com 09:00 no fuso, editar,
 * apagar), central de alertas (ler, marcar um ou todos) e Conta (plano só consulta, feedback vira
 * SupportRequest). Harness no padrão da 12.2: Prisma fake + serviços de domínio mexendo nas mesmas linhas.
 */
type Deps = ConstructorParameters<typeof ConversationService>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const T0 = new Date('2026-11-15T12:00:00.000Z');
const clone = <T,>(value: T): T => (value === null || value === undefined ? value : structuredClone(value));

function matchesWhere(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) return true;
    if (expected === null) return (row[key] ?? null) === null;
    if (expected instanceof Date) return row[key] instanceof Date && row[key].getTime() === expected.getTime();
    if (typeof expected === 'object') {
      return Object.entries(expected).every(([op, value]) => {
        const actual = row[key];
        if (op === 'in') return (value as unknown[]).includes(actual);
        const a = actual instanceof Date ? actual.getTime() : (actual as number);
        const v = value instanceof Date ? value.getTime() : (value as number);
        if (op === 'gte') return actual !== null && a >= v;
        if (op === 'lt') return actual !== null && a < v;
        throw new Error(`fake de Prisma: operador "${op}" nao suportado`);
      });
    }
    return row[key] === expected;
  });
}

function reminderRow(overrides: Row): Row {
  return {
    userId: 'A',
    title: 'Lembrete',
    remindAt: new Date('2026-11-20T12:00:00.000Z'),
    status: 'SCHEDULED',
    sentAt: null,
    updatedAt: new Date('2026-11-10T10:00:00.000Z'),
    ...overrides,
  };
}

function notificationRow(overrides: Row): Row {
  return { userId: 'A', title: 'Alerta', message: 'mensagem', isRead: false, createdAt: new Date('2026-11-14T09:00:00.000Z'), ...overrides };
}

function sortBy(rows: Row[], field: string, dir: 'asc' | 'desc'): Row[] {
  return [...rows].sort((a, b) => {
    const diff = (a[field] as Date).getTime() - (b[field] as Date).getTime();
    return dir === 'asc' ? diff : -diff;
  });
}

function buildService(rows?: { reminders?: Row[]; notifications?: Row[] }) {
  const reminders = (rows?.reminders ?? DEFAULT_REMINDERS).map((row) => clone(row));
  const notifications = (rows?.notifications ?? DEFAULT_NOTIFICATIONS).map((row) => clone(row));
  const supportRequests: Row[] = [];
  const sessions: Row[] = [];
  const events: Row[] = [];

  const prisma = {
    user: {
      findUniqueOrThrow: jest.fn(async () => ({ timezone: 'America/Sao_Paulo', email: 'ana@lumen.test' })),
    },
    conversationSession: {
      findFirst: jest.fn(async ({ where }: { where: Row }) => clone(sessions.find((row) => matchesWhere(row, where)) ?? null)),
      create: jest.fn(async ({ data }: { data: Row }) => {
        const row = { id: randomUUID(), version: 1, ...data };
        sessions.push(row);
        return clone(row);
      }),
      deleteMany: jest.fn(async ({ where }: { where: Row }) => {
        const before = sessions.length;
        for (let index = sessions.length - 1; index >= 0; index -= 1) {
          if (matchesWhere(sessions[index], where)) sessions.splice(index, 1);
        }
        return { count: before - sessions.length };
      }),
      updateMany: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const targets = sessions.filter((row) => matchesWhere(row, where));
        targets.forEach((row) => Object.assign(row, data));
        return { count: targets.length };
      }),
    },
    conversationEvent: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: { data: Row }) => {
        const row = { id: randomUUID(), messageId: null, appliedKey: null, resultRef: null, ...data };
        events.push(row);
        return clone(row);
      }),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    reminder: {
      findMany: jest.fn(async ({ where, orderBy }: { where: Row; orderBy?: Row }) => {
        const filtered = reminders.filter((row) => matchesWhere(row, where));
        const field = Object.keys(orderBy ?? {})[0];
        return clone(field ? sortBy(filtered, field, (orderBy as Row)[field]) : filtered);
      }),
      findFirst: jest.fn(async ({ where }: { where: Row }) => clone(reminders.find((row) => matchesWhere(row, where)) ?? null)),
    },
    notification: {
      findMany: jest.fn(async ({ where, take }: { where: Row; take?: number }) => {
        const filtered = sortBy(
          notifications.filter((row) => matchesWhere(row, where)),
          'createdAt',
          'desc',
        );
        return clone(take === undefined ? filtered : filtered.slice(0, take));
      }),
      findFirst: jest.fn(async ({ where }: { where: Row }) => clone(notifications.find((row) => matchesWhere(row, where)) ?? null)),
      count: jest.fn(async ({ where }: { where: Row }) => notifications.filter((row) => matchesWhere(row, where)).length),
    },
  };

  /** Mesmo contrato dos serviços da tela: create agenda (aqui só grava a linha), update reativa, remove confere dono. */
  const remindersService = {
    create: jest.fn(async (userId: string, dto: Row) => {
      const row = {
        id: randomUUID(),
        userId,
        title: dto.title,
        remindAt: new Date(dto.remindAt),
        status: 'SCHEDULED',
        sentAt: null,
        updatedAt: new Date(),
      };
      reminders.push(row);
      return clone(row);
    }),
    update: jest.fn(async (userId: string, id: string, dto: Row) => {
      const row = reminders.find((reminder) => reminder.id === id && reminder.userId === userId);
      if (!row) throw new Error('Lembrete nao encontrada.');
      if (dto.title !== undefined) row.title = dto.title;
      if (dto.remindAt !== undefined) row.remindAt = new Date(dto.remindAt);
      row.status = 'SCHEDULED';
      row.sentAt = null;
      row.updatedAt = new Date(Date.now() + 1000);
      return clone(row);
    }),
    remove: jest.fn(async (userId: string, id: string) => {
      const index = reminders.findIndex((reminder) => reminder.id === id && reminder.userId === userId);
      if (index === -1) throw new Error('Lembrete nao encontrada.');
      reminders.splice(index, 1);
      return { success: true };
    }),
  };

  const notificationsService = {
    list: jest.fn(async (userId: string) =>
      clone(
        sortBy(
          notifications.filter((row) => row.userId === userId),
          'createdAt',
          'desc',
        ).slice(0, 20),
      ),
    ),
    markAsRead: jest.fn(async (userId: string, id: string) => {
      const row = notifications.find((notification) => notification.id === id && notification.userId === userId);
      if (!row) throw new Error('Notificacao nao encontrada.');
      row.isRead = true;
      return clone(row);
    }),
  };

  const supportService = {
    create: jest.fn(async (userId: string, email: string, dto: Row) => {
      const row = { id: randomUUID(), userId, emailSnapshot: email, ...dto };
      supportRequests.push(row);
      return clone(row);
    }),
  };

  const entitlements = {
    assertCanCreate: jest.fn(async () => undefined),
    getUsage: jest.fn(async () => ({
      enforced: true,
      plan: 'INDIVIDUAL',
      resources: {
        goals: { used: 2, limit: 5 },
        envelopes: { used: 1, limit: 10 },
        recurringTransactions: { used: 0, limit: 3 },
        installmentPurchases: { used: 0, limit: null },
        creditCards: { used: 1, limit: 5 },
      },
      selahQuestions: { used: 3, limit: 10, resetsAt: '2026-12-01T00:00:00.000Z' },
    })),
  };

  const config = { get: jest.fn((key: string) => (key === 'whatsapp.writesEnabled' ? true : key === 'telegram.writesEnabled' ? false : 'off')) };
  const deps = [prisma, {}, {}, {}, {}, {}, {}, {}, entitlements, config, {}, {}, {}, {}, remindersService, notificationsService, supportService];
  const service = new ConversationService(...(deps as unknown as Deps));
  let counter = 0;
  const send = (text: string, userId = 'A', channel: 'APP' | 'WHATSAPP' = 'APP') => {
    counter += 1;
    const input: ConversationInput = { userId, channel, messageId: `m${counter}`, text, receivedAt: T0 };
    return service.handleMessage(input);
  };
  return { service, send, reminders, notifications, supportRequests, sessions, events, remindersService, notificationsService, supportService, entitlements };
}

const DEFAULT_REMINDERS: Row[] = [
  reminderRow({ id: 'r1', title: 'Pagar luz', remindAt: new Date('2026-11-16T12:00:00.000Z'), updatedAt: new Date('2026-11-12T10:00:00Z') }),
  reminderRow({ id: 'r2', title: 'Comprar pão', remindAt: new Date('2026-11-20T12:00:00.000Z'), updatedAt: new Date('2026-11-13T10:00:00Z') }),
  reminderRow({ id: 'r3', title: 'Consulta dentistista', remindAt: new Date('2026-11-10T12:00:00.000Z'), status: 'SENT', sentAt: new Date('2026-11-10T12:00:00Z'), updatedAt: new Date('2026-11-09T10:00:00Z') }),
  reminderRow({ id: 'rB', userId: 'B', title: 'Lembrete de B', updatedAt: new Date('2026-11-12T10:00:00Z') }),
];

const DEFAULT_NOTIFICATIONS: Row[] = [
  notificationRow({ id: 'n1', title: 'Fatura fechou', createdAt: new Date('2026-11-14T09:00:00Z') }),
  notificationRow({ id: 'n2', title: 'Backup concluído', isRead: true, createdAt: new Date('2026-11-13T09:00:00Z') }),
  notificationRow({ id: 'n3', userId: 'B', title: 'Alerta de B', createdAt: new Date('2026-11-14T10:00:00Z') }),
];

describe('lembretes no bot (12.3): criar com hora 09:00 no fuso', () => {
  it('criar sem data: amanhã às 09:00 de São Paulo = 12:00 UTC; prévia neutra e confirmar grava', async () => {
    const { send, reminders, remindersService } = buildService();
    const draft = await send('criar lembrete pagar luz');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('Criar lembrete: pagar luz · amanhã às 09:00.');
    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toBe('Criei o lembrete "pagar luz".');
    expect(remindersService.create).toHaveBeenCalledWith('A', { title: 'pagar luz', remindAt: '2026-11-16T12:00:00.000Z' });
    expect(reminders.at(-1)?.remindAt.toISOString()).toBe('2026-11-16T12:00:00.000Z');
  });

  it('data no corpo sai do nome e vale para o instante', async () => {
    const { send, remindersService } = buildService();
    const draft = await send('criar lembrete pagar luz 12/12');
    expect(draft.text).toContain('pagar luz · 12/12 às 09:00');
    await send('confirmar');
    expect(remindersService.create).toHaveBeenCalledWith('A', { title: 'pagar luz', remindAt: '2026-12-12T12:00:00.000Z' });
  });

  it('"hoje" é permitido mesmo com 09:00 já passado (o job dispara na sequência — D2)', async () => {
    const { send, remindersService } = buildService();
    const draft = await send('criar lembrete pagar luz hoje');
    expect(draft.text).toContain('hoje às 09:00');
    await send('confirmar');
    expect(remindersService.create).toHaveBeenCalledWith('A', { title: 'pagar luz', remindAt: '2026-11-15T12:00:00.000Z' });
  });

  it('data passada é recusada sem abrir rascunho', async () => {
    const { send, sessions } = buildService();
    const reply = await send('criar lembrete pagar luz ontem');
    expect(reply.kind).toBe('ERROR');
    expect(reply.text).toContain('A data do lembrete precisa ser hoje ou depois.');
    expect(sessions).toHaveLength(0);
  });

  it('sem nome pergunta uma vez e só uma (data não se pergunta nunca)', async () => {
    const { send } = buildService();
    const ask = await send('criar lembrete');
    expect(ask.kind).toBe('ASK_FIELD');
    expect(ask.text).toContain('Qual o nome do lembrete?');
    const draft = await send('pagar o boleto');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('pagar o boleto · amanhã às 09:00');
    expect((await send('confirmar')).text).toContain('Criei o lembrete');
  });

  it('leitura lista só os agendados, mais próximos primeiro, sem emoji', async () => {
    const { send } = buildService();
    const reply = await send('meus lembretes');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toContain('Lembretes agendados:');
    expect(reply.text).toContain('1) Pagar luz · amanhã às 09:00');
    expect(reply.text).toContain('2) Comprar pão · 20/11 às 09:00');
    expect(reply.text).not.toContain('Consulta dentistista');
    expect(reply.text).not.toContain('Lembrete de B');
    expect(reply.text).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });

  it('corte em 10 linhas com "+N outros" e vazio', async () => {
    const many = Array.from({ length: 12 }, (_unused, index) =>
      reminderRow({ id: `m${index}`, title: `Lembrete ${String(index).padStart(2, '0')}`, remindAt: new Date(Date.UTC(2026, 10, 20, 12) + index * 60_000) }),
    );
    const { send } = buildService({ reminders: many });
    const reply = await send('meus lembretes');
    expect(reply.text).toContain('+2 outros');
    expect(reply.text).toContain('1) Lembrete 00');
    expect(reply.text).not.toContain('11) ');
    const empty = buildService({ reminders: [] });
    expect((await empty.send('meus lembretes')).text).toBe('Nenhum lembrete agendado.');
  });
});

describe('editar e apagar lembrete (D3)', () => {
  const toChangeStage = async (send: (text: string) => Promise<any>) => {
    await send('editar lembrete pagar luz');
    const picked = await send('1');
    expect(picked.kind).toBe('ASK_FIELD');
    return picked;
  };

  it('uma mudança por mensagem com prévia antes → depois', async () => {
    const { send, reminders, remindersService } = buildService();
    await toChangeStage(send);
    const preview = await send('data 12/12');
    expect(preview.text).toContain('Quando: amanhã às 09:00 → 12/12 às 09:00');
    await send('confirmar');
    expect(remindersService.update).toHaveBeenCalledWith('A', 'r1', { remindAt: '2026-12-12T12:00:00.000Z' });
    expect(reminders.find((row) => row.id === 'r1')?.remindAt.toISOString()).toBe('2026-12-12T12:00:00.000Z');
  });

  it('mudar título', async () => {
    const { send, remindersService } = buildService();
    await toChangeStage(send);
    const preview = await send('título pagar a luz da rua');
    expect(preview.text).toContain('Título: Pagar luz → pagar a luz da rua');
    await send('confirmar');
    expect(remindersService.update).toHaveBeenCalledWith('A', 'r1', { title: 'pagar a luz da rua' });
  });

  it('"sem data" não existe em lembrete', async () => {
    const { send, remindersService } = buildService();
    await toChangeStage(send);
    const reply = await send('sem data');
    expect(reply.kind).toBe('ERROR');
    expect(reply.text).toContain('Lembrete precisa de data');
    expect(remindersService.update).not.toHaveBeenCalled();
  });

  it('conflito de updatedAt entre a escolha e o confirmar recusa (padrão 8b)', async () => {
    const { send, reminders, remindersService } = buildService();
    await toChangeStage(send);
    const alvo = reminders.find((row) => row.id === 'r1')!;
    alvo.updatedAt = new Date('2099-01-01T00:00:00Z');
    await send('data 12/12');
    const confirmed = await send('confirmar');
    expect(confirmed.kind).toBe('ERROR');
    expect(confirmed.text).toContain('mudou desde que você escolheu');
    expect(remindersService.update).not.toHaveBeenCalled();
  });

  it('apagar exige a palavra (confirmar nu não apaga) e usa o serviço da tela', async () => {
    const { send, reminders, remindersService } = buildService();
    await send('apagar lembrete pagar luz');
    const preview = await send('1');
    expect(preview.text).toContain('Isto apaga de vez');
    expect(preview.text).toContain('Para apagar, responda apagar.');
    expect(preview.quickReplies).toEqual(['apagar', 'cancelar']);
    const refused = await send('confirmar');
    expect(refused.text).toContain('Para apagar, responda apagar.');
    const deleted = await send('apagar');
    expect(deleted.kind).toBe('DONE');
    expect(remindersService.remove).toHaveBeenCalledWith('A', 'r1');
    expect(reminders.some((row) => row.id === 'r1')).toBe(false);
  });

  it('buscar só o lembrete de B: "não achei" sem rascunho', async () => {
    const { send, sessions } = buildService();
    const reply = await send('apagar lembrete Lembrete de B');
    expect(reply.text).toContain('Não achei lembrete com isso.');
    expect(sessions).toHaveLength(0);
  });

  it('editar solto pergunta, busca no texto seguinte e lista', async () => {
    const { send } = buildService();
    const ask = await send('editar lembrete');
    expect(ask.kind).toBe('ASK_FIELD');
    expect(ask.text).toContain('Qual lembrete?');
    expect((await send('nada com esse nome')).kind).toBe('ERROR');
    const listed = await send('comprar');
    expect(listed.text).toContain('1) Comprar pão');
    const changeAsk = await send('1');
    expect(changeAsk.text).toContain('O que mudar?');
  });
});

describe('central de alertas (D4/D5)', () => {
  it('leitura marca não lidos e ignora alerta de outra conta', async () => {
    const { send } = buildService();
    const reply = await send('meus alertas');
    expect(reply.text).toContain('Alertas (1 não lidos):');
    expect(reply.text).toContain('- Fatura fechou · 14/11/2026 · não lido');
    expect(reply.text).toContain('- Backup concluído · 13/11/2026 · lido');
    expect(reply.text).not.toContain('Alerta de B');
  });

  it('marcar um: busca nos não lidos, número, prévia, confirmar grava', async () => {
    const { send, notifications, notificationsService } = buildService();
    const listed = await send('marcar alerta fatura');
    expect(listed.kind).toBe('ASK_FIELD');
    expect(listed.text).toContain('1) Fatura fechou · 14/11/2026');
    const preview = await send('1');
    expect(preview.text).toBe('Marcar como lido: Fatura fechou.\nResponda confirmar para marcar ou cancelar.');
    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(notificationsService.markAsRead).toHaveBeenCalledWith('A', 'n1');
    expect(notifications.find((row) => row.id === 'n1')?.isRead).toBe(true);
  });

  it('busca não lida só: alerta já lido de A e alerta de B somem sem rascunho', async () => {
    const { send, sessions } = buildService();
    expect((await send('marcar alerta backup')).text).toContain('Não achei alerta não lido com isso.');
    expect((await send('marcar alerta Alerta de B')).text).toContain('Não achei alerta não lido com isso.');
    expect(sessions).toHaveLength(0);
  });

  it('marcar todos com confirmação aplica nos não lidos do dono', async () => {
    const { send, notifications, notificationsService } = buildService();
    const preview = await send('marcar todos os alertas');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('Marcar como lido: 1 alerta.');
    await send('confirmar');
    expect(notificationsService.markAsRead).toHaveBeenCalledTimes(1);
    expect(notificationsService.markAsRead).toHaveBeenCalledWith('A', 'n1');
    expect(notifications.find((row) => row.id === 'n3')?.isRead).toBe(false);
  });

  it('sem nada para marcar: resposta INFO sem abrir rascunho', async () => {
    const { send, sessions } = buildService({
      notifications: [notificationRow({ id: 'n2', title: 'Backup concluído', isRead: true })],
    });
    const reply = await send('marcar todos os alertas');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toContain('Nenhum alerta para marcar.');
    expect(sessions).toHaveLength(0);
  });

  it('"li a fatura" sem a palavra alerta não marca nada', async () => {
    const { send, sessions, notifications } = buildService();
    const reply = await send('li a fatura');
    expect(sessions).toHaveLength(0);
    expect(notifications.find((row) => row.id === 'n1')?.isRead).toBe(false);
    expect(reply.kind).not.toBe('DONE');
  });
});

describe('feedback e plano (D6/D7)', () => {
  it('feedback com corpo: prévia mostra o texto e confirmar grava SupportRequest com e-mail', async () => {
    const { send, supportRequests, supportService } = buildService();
    const draft = await send('feedback adorei o app, mas falta tema escuro');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('Enviar comentário: adorei o app, mas falta tema escuro');
    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toBe('Enviei seu feedback para o suporte.');
    expect(supportService.create).toHaveBeenCalledWith('A', 'ana@lumen.test', {
      type: 'FEEDBACK',
      subject: 'adorei o app, mas falta tema escuro',
      message: 'adorei o app, mas falta tema escuro',
    });
    expect(supportRequests).toHaveLength(1);
    expect(supportRequests[0].userId).toBe('A');
  });

  it('verbo do bug escolhe BUG_REPORT', async () => {
    const { send, supportService } = buildService();
    await send('reportar bug o botão salvar não responde');
    await send('confirmar');
    expect(supportService.create).toHaveBeenCalledWith('A', 'ana@lumen.test', {
      type: 'BUG_REPORT',
      subject: 'o botão salvar não responde',
      message: 'o botão salvar não responde',
    });
  });

  it('sem corpo pergunta a mensagem; cancelar não grava; texto curto não abre rascunho', async () => {
    const { send, sessions, supportRequests } = buildService();
    const ask = await send('feedback');
    expect(ask.kind).toBe('ASK_FIELD');
    expect(ask.text).toContain('Qual mensagem?');
    const short = await send('gostei');
    expect(short.kind).toBe('ASK_FIELD');
    expect(short.text).toContain('pelo menos 12 letras');
    await send('o app ficou bem mais rápido nesta semana');
    await send('cancelar');
    expect(supportRequests).toHaveLength(0);
    expect(sessions).toHaveLength(0);
    const noDraft = await send('feedback gostei');
    expect(noDraft.kind).toBe('ERROR');
    expect(noDraft.text).toContain('pelo menos 12 letras');
  });

  it('"meu plano" consulta sem gate e mostra os recursos com limite', async () => {
    const { send, entitlements } = buildService();
    const reply = await send('meu plano');
    expect(reply.kind).toBe('INFO');
    expect(entitlements.getUsage).toHaveBeenCalledWith('A');
    expect(reply.text).toContain('Seu plano: Individual.');
    expect(reply.text).toContain('Metas: 2 de 5');
    expect(reply.text).toContain('Parcelados: 0 (sem limite)');
    expect(reply.text).toContain('Selah: 3 de 10 (renova em 01/12)');
    expect((await send('meus limites')).text).toBe(reply.text);
  });

  it('pedir pra mudar de plano devolve a instrução da tela', async () => {
    const { send } = buildService();
    expect((await send('mudar de plano')).text).toBe('Mudar de plano é pela tela: menu Conta > Assinatura.');
    expect((await send('cancelar assinatura')).kind).toBe('INFO');
  });
});
