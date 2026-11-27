import { randomUUID } from 'crypto';
import { ConversationService } from './conversation.service';
import { ConversationInput } from './conversation.types';

/**
 * Motor de conversa nas tarefas (contrato 12.2): criar, consultar, concluir, editar e apagar.
 * Harness igual ao do 8b: Prisma fake com `where` respeitado + TasksService fake mexendo nas mesmas linhas.
 */
type Deps = ConstructorParameters<typeof ConversationService>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const T0 = new Date('2026-11-15T12:00:00.000Z');
const TODAY = '2026-11-15';
const clone = <T,>(value: T): T => (value === null || value === undefined ? value : structuredClone(value));
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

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

function taskRow(overrides: Row): Row {
  return {
    userId: 'A',
    title: 'Tarefa',
    status: 'PENDING',
    dueDate: null,
    isRecurring: false,
    completedAt: null,
    updatedAt: new Date('2026-11-10T10:00:00.000Z'),
    ...overrides,
  };
}

/** Ordenação que o motor pede (Postgres: asc com nulo por ultimo). */
function applyOrderBy(rows: Row[], orderBy: Row | Row[] | undefined): Row[] {
  if (!orderBy) return rows;
  const keys = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const entry of keys) {
      const [field, dir] = Object.entries(entry)[0] as [string, 'asc' | 'desc'];
      const av = a[field];
      const bv = b[field];
      const at = av instanceof Date ? av.getTime() : (av as string | number | null);
      const bt = bv instanceof Date ? bv.getTime() : (bv as string | number | null);
      if (at === null && bt === null) continue;
      if (at === null) return 1;
      if (bt === null) return -1;
      if (at < bt) return dir === 'asc' ? -1 : 1;
      if (at > bt) return dir === 'asc' ? 1 : -1;
    }
    return 0;
  });
}

function buildService(rows?: Row[], writesEnabled = true) {
  const tasks = (rows ?? DEFAULT_TASKS).map((row) => clone(row));
  const sessions: Row[] = [];
  const events: Row[] = [];

  const prisma = {
    user: { findUniqueOrThrow: jest.fn(async () => ({ timezone: 'America/Sao_Paulo' })) },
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
    task: {
      findMany: jest.fn(async ({ where, orderBy }: { where: Row; orderBy?: Row | Row[] }) =>
        clone(applyOrderBy(tasks.filter((row) => matchesWhere(row, where)), orderBy)),
      ),
      findFirst: jest.fn(async ({ where }: { where: Row }) => clone(tasks.find((row) => matchesWhere(row, where)) ?? null)),
    },
  };

  /** Mesma forma do TasksService da tela: mexe nas mesmas linhas do fake. */
  const tasksService = {
    create: jest.fn(async (userId: string, dto: Row) => {
      const row = {
        id: randomUUID(),
        userId,
        title: dto.title,
        status: 'PENDING',
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        isRecurring: false,
        completedAt: null,
        updatedAt: new Date(),
      };
      tasks.push(row);
      return clone(row);
    }),
    update: jest.fn(async (userId: string, id: string, dto: Row) => {
      const row = tasks.find((task) => task.id === id && task.userId === userId);
      if (!row) throw new Error('Tarefa nao encontrada.');
      if (dto.title !== undefined) row.title = dto.title;
      if (dto.dueDate !== undefined) row.dueDate = dto.dueDate === null ? null : new Date(dto.dueDate);
      if (dto.status !== undefined) {
        row.status = dto.status;
        row.completedAt = dto.status === 'DONE' ? new Date() : null;
      }
      row.updatedAt = new Date(Date.now() + 1000);
      return clone(row);
    }),
    remove: jest.fn(async (userId: string, id: string) => {
      const index = tasks.findIndex((task) => task.id === id && task.userId === userId);
      if (index === -1) throw new Error('Tarefa nao encontrada.');
      tasks.splice(index, 1);
      return { success: true };
    }),
  };

  const config = { get: jest.fn((key: string) => (key === 'whatsapp.writesEnabled' ? writesEnabled : key === 'telegram.writesEnabled' ? false : 'off')) };
  const deps = [prisma, {}, {}, {}, {}, {}, {}, {}, {}, config, {}, {}, {}, tasksService];
  const service = new ConversationService(...(deps as unknown as Deps));
  let counter = 0;
  const send = (text: string, userId = 'A', channel: 'APP' | 'WHATSAPP' = 'APP') => {
    counter += 1;
    const input: ConversationInput = { userId, channel, messageId: `m${counter}`, text, receivedAt: T0 };
    return service.handleMessage(input);
  };
  return { service, send, tasks, tasksService, sessions, events };
}

const DEFAULT_TASKS: Row[] = [
  taskRow({ id: 't1', title: 'Pagar luz', dueDate: day('2026-11-14'), updatedAt: day('2026-11-12') }),
  taskRow({ id: 't2', title: 'Comprar pão', dueDate: day('2026-11-15'), updatedAt: day('2026-11-13') }),
  taskRow({ id: 't3', title: 'Lavar o carro', updatedAt: day('2026-11-11') }),
  taskRow({ id: 't4', userId: 'B', title: 'Pagar luz de B', updatedAt: day('2026-11-12') }),
  taskRow({ id: 't5', title: 'Regar as plantas', status: 'DONE', completedAt: day('2026-11-14'), updatedAt: day('2026-11-14') }),
];

/** Manda até sair de ASK_FIELD (a conversa de tarefas pergunta no máximo nome/lista/mudança). */
async function walk(send: (text: string) => Promise<any>, first: string, ...answers: string[]) {
  let reply = await send(first);
  const rest = [...answers];
  while (reply.kind === 'ASK_FIELD' && rest.length > 0) {
    reply = await send(rest.shift() as string);
  }
  return reply;
}

describe('criar tarefa (12.2, D3)', () => {
  it('"criar tarefa pagar luz" abre a confirmação sem data, e confirmar grava', async () => {
    const { send, tasks } = buildService();
    const draft = await send('criar tarefa pagar luz');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('Criar tarefa: pagar luz · sem data.');
    expect(draft.text).toContain('Responda confirmar para criar ou cancelar.');
    expect(draft.draft?.rows).toEqual([
      { label: 'Nome', value: 'pagar luz' },
      { label: 'Data', value: 'sem data' },
    ]);

    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toBe('Criei a tarefa "pagar luz".');
    const created = tasks.find((task) => task.title === 'pagar luz' && task.userId === 'A');
    expect(created).toBeTruthy();
    expect(created.dueDate).toBeNull();
  });

  it('data no corpo: "hoje" vira a data do dia e sai do nome', async () => {
    const { send, tasks } = buildService();
    const draft = await send('criar tarefa pagar luz hoje');
    expect(draft.text).toContain('pagar luz · hoje');
    await send('confirmar');
    const created = tasks.find((task) => task.title === 'pagar luz' && task.dueDate);
    expect(created.dueDate).toEqual(new Date(`${TODAY}T00:00:00.000Z`));
  });

  it('data dd/mm/aaaa no corpo', async () => {
    const { send, tasks } = buildService();
    const draft = await send('criar tarefa consultar dentista 05/01/2027');
    expect(draft.draft?.rows).toEqual([
      { label: 'Nome', value: 'consultar dentista' },
      { label: 'Data', value: '05/01' },
    ]);
    await send('confirmar');
    expect(tasks.find((task) => task.title === 'consultar dentista')?.dueDate).toEqual(new Date('2027-01-05T00:00:00.000Z'));
  });

  it('data inválida no corpo: recusa sem rascunho', async () => {
    const { send, sessions } = buildService();
    const reply = await send('criar tarefa pagar luz 32/12');
    expect(reply.kind).toBe('ERROR');
    expect(sessions).toHaveLength(0);
  });

  it('"criar tarefa" solto pergunta o nome uma vez; resposta curta pergunta de novo', async () => {
    const { send, tasks } = buildService();
    const ask = await send('criar tarefa');
    expect(ask.kind).toBe('ASK_FIELD');
    const short = await send('x');
    expect(short.kind).toBe('ASK_FIELD');
    expect(short.text).toContain('pelo menos 2 letras');
    const draft = await send('pagar luz');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    await send('confirmar');
    expect(tasks.some((task) => task.title === 'pagar luz')).toBe(true);
  });

  it('"cancelar" descarta sem gravar', async () => {
    const { send, tasks, sessions } = buildService();
    await send('criar tarefa pagar luz');
    const before = tasks.length;
    const cancelled = await send('cancelar');
    expect(cancelled.kind).toBe('CANCELLED');
    expect(tasks).toHaveLength(before);
    expect(sessions).toHaveLength(0);
  });
});

describe('consultas de tarefa (12.2, D4)', () => {
  it('minhas tarefas: só as abertas da conta, atrasadas primeiro, sem a conta B', async () => {
    const { send } = buildService();
    const reply = await send('minhas tarefas');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toContain('Suas tarefas:');
    expect(reply.text).toContain('Pagar luz · atrasada (14/11)');
    expect(reply.text).toContain('Comprar pão · hoje');
    expect(reply.text).toContain('Lavar o carro · sem data');
    expect(reply.text).not.toContain('de B');
    expect(reply.text).not.toContain('Regar as plantas');
    expect(reply.text.indexOf('Pagar luz')).toBeLessThan(reply.text.indexOf('Lavar o carro'));
  });

  it('tarefas de hoje', async () => {
    const { send } = buildService();
    const reply = await send('tarefas de hoje');
    expect(reply.text).toContain('Para hoje:');
    expect(reply.text).toContain('Comprar pão');
    expect(reply.text).not.toContain('Pagar luz');
  });

  it('tarefas atrasadas', async () => {
    const { send } = buildService();
    const reply = await send('tarefas atrasadas');
    expect(reply.text).toContain('Tarefas atrasadas:');
    expect(reply.text).toContain('Pagar luz');
    expect(reply.text).not.toContain('Comprar pão');
  });

  it('tarefas concluídas', async () => {
    const { send } = buildService();
    const reply = await send('tarefas concluídas');
    expect(reply.text).toContain('Tarefas concluídas:');
    expect(reply.text).toContain('Regar as plantas');
  });

  it('lista vazia tem texto próprio', async () => {
    const { send } = buildService([taskRow({ id: 'd1', userId: 'B', title: 'Coisa de B' })]);
    expect((await send('minhas tarefas')).text).toBe('Nenhuma tarefa pendente.');
    expect((await send('tarefas de hoje')).text).toBe('Nada para hoje.');
    expect((await send('tarefas atrasadas')).text).toBe('Nenhuma tarefa atrasada.');
    expect((await send('tarefas concluídas')).text).toBe('Nenhuma tarefa concluída ainda.');
  });

  it('mais de 10 corta com "+N outras"', async () => {
    const many = Array.from({ length: 12 }, (_, index) => taskRow({ id: `m${index}`, title: `Tarefa ${index + 1}` }));
    const { send } = buildService(many);
    const reply = await send('minhas tarefas');
    expect(reply.text).toContain('1) Tarefa 1 · sem data');
    expect(reply.text).toContain('+2 outras');
    expect(reply.text).not.toContain('Tarefa 8');
  });

  it('leitura com rascunho aberto responde e mantém a coleta', async () => {
    const { send, sessions } = buildService();
    await send('criar tarefa');
    const read = await send('minhas tarefas');
    expect(read.kind).toBe('INFO');
    expect(sessions[0].state).toBe('COLLECTING_FIELDS');
    const draft = await send('pagar água');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
  });
});

describe('concluir tarefa (12.2, D5)', () => {
  it('"concluir tarefa <parte>" busca, escolhe pelo número e conclui pelo serviço da tela', async () => {
    const { send, tasks, tasksService } = buildService();
    const ask = await send('concluir tarefa luz');
    expect(ask.kind).toBe('ASK_FIELD');
    expect(ask.text).toContain('1) Pagar luz · atrasada (14/11)');
    const draft = await send('1');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('Concluir tarefa: Pagar luz · atrasada (14/11).');
    expect(draft.draft?.changeAction).toBe('COMPLETE');
    expect(draft.quickReplies).toEqual(['confirmar', 'cancelar']);
    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toBe('Concluí a tarefa "Pagar luz".');
    expect(tasksService.update).toHaveBeenCalledWith('A', 't1', { status: 'DONE' });
    expect(tasks.find((task) => task.id === 't1')?.status).toBe('DONE');
  });

  it('sem a palavra "tarefa" só título exato ("conclui luz" não conclui "Pagar luz")', async () => {
    const { send, sessions } = buildService();
    const reply = await send('conclui luz');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toContain('Não achei tarefa com isso.');
    expect(sessions).toHaveLength(0);
    const exact = await send('concluir lavar o carro');
    expect(exact.kind).toBe('ASK_FIELD');
    expect(exact.text).toContain('1) Lavar o carro');
  });

  it('"concluir tarefa" solto pergunta, busca no texto seguinte e lista', async () => {
    const { send } = buildService();
    const ask = await send('concluir tarefa');
    expect(ask.kind).toBe('ASK_FIELD');
    expect(ask.text).toContain('Qual tarefa?');
    const draft = await send('lavar');
    expect(draft.kind).toBe('ASK_FIELD');
    expect(draft.text).toContain('1) Lavar o carro');
    await send('1');
    expect((await send('confirmar')).text).toContain('Concluí');
  });

  it('tarefa recorrente avisa que a próxima é criada', async () => {
    const { send, tasksService } = buildService([taskRow({ id: 'r1', title: 'Regar', isRecurring: true })]);
    const draft = await walk(send, 'concluir tarefa regar', '1');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('Ela se repete: ao concluir, a próxima é criada.');
    const done = await send('confirmar');
    expect(done.text).toContain('próxima é criada');
    expect(tasksService.update).toHaveBeenCalledWith('A', 'r1', { status: 'DONE' });
  });

  it('concluir tarefa já concluída (no meio do fluxo) recusa', async () => {
    const { send, tasks } = buildService();
    await send('concluir tarefa luz');
    tasks.find((task) => task.id === 't1')!.status = 'DONE';
    const refused = await send('1');
    expect(refused.kind).toBe('ERROR');
    expect(refused.text).toContain('já está concluída');
  });

  it('nome que não é de ninguém: nada de rascunho e nada da outra conta', async () => {
    const { send, sessions } = buildService();
    const reply = await send('concluir tarefa luz de b');
    expect(reply.kind).toBe('INFO');
    expect(sessions).toHaveLength(0);
  });
});

describe('editar tarefa (12.2, D5)', () => {
  it('escolhe, muda título e depois a data, e confirma com antes -> depois', async () => {
    const { send, tasks, tasksService } = buildService();
    await send('editar tarefa luz');
    const ask = await send('1');
    expect(ask.kind).toBe('ASK_FIELD');
    expect(ask.text).toContain('O que mudar?');
    const draft = await send('título pagar o boleto');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('Título: Pagar luz → pagar o boleto');
    // depois da prévia ainda dá para mudar outro campo:
    const withDate = await send('data 20/12');
    expect(withDate.kind).toBe('CONFIRM_DRAFT');
    expect(withDate.text).toContain('Data: atrasada (14/11) → 20/12');
    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toContain('Alterei a tarefa');
    expect(tasksService.update).toHaveBeenCalledWith('A', 't1', { title: 'pagar o boleto', dueDate: '2026-12-20T00:00:00.000Z' });
    expect(tasks.find((task) => task.id === 't1')?.title).toBe('pagar o boleto');
  });

  it('"sem data" limpa a data', async () => {
    const { send, tasks, tasksService } = buildService();
    await send('editar tarefa luz');
    await send('1');
    await send('sem data');
    const done = await send('confirmar');
    expect(done.kind).toBe('DONE');
    expect(tasksService.update).toHaveBeenCalledWith('A', 't1', { dueDate: null });
    expect(tasks.find((task) => task.id === 't1')?.dueDate).toBeNull();
  });

  it('confirmar nu na etapa de mudança não grava', async () => {
    const { send, tasksService } = buildService();
    await send('editar tarefa luz');
    await send('1');
    const reminder = await send('confirmar');
    expect(reminder.kind).toBe('ASK_FIELD');
    expect(reminder.text).toContain('Nada para mudar');
    expect(tasksService.update).not.toHaveBeenCalled();
  });

  it('mudança igual ao valor atual: prévia diz nada para mudar', async () => {
    const { send } = buildService();
    await send('editar tarefa luz');
    await send('1');
    const preview = await send('título Pagar luz');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('Nada para mudar aí.');
  });

  it('edição que não entendeu pergunta de novo', async () => {
    const { send } = buildService();
    await send('editar tarefa luz');
    await send('1');
    const bad = await send('valor 50');
    expect(bad.kind).toBe('ERROR');
    expect(bad.text).toContain('título lavar o carro');
  });

  it('conflito: tarefa mexida na tela entre a escolha e a confirmação', async () => {
    const { send, tasks, tasksService } = buildService();
    await send('editar tarefa luz');
    await send('1');
    await send('título pagar gás');
    const row = tasks.find((task) => task.id === 't1')!;
    row.title = 'mexida na tela';
    row.updatedAt = new Date(Date.now() + 60_000);
    const conflict = await send('confirmar');
    expect(conflict.kind).toBe('ERROR');
    expect(conflict.text).toContain('mudou desde que você escolheu');
    expect(tasksService.update).not.toHaveBeenCalled();
  });
});

describe('apagar tarefa (12.2, D5)', () => {
  it('pede a palavra "apagar"; "confirmar" não grava; subtarefas no aviso', async () => {
    const { send, tasks, tasksService } = buildService();
    await send('apagar tarefa luz');
    const draft = await send('1');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    expect(draft.text).toContain('As subtarefas vão junto.');
    expect(draft.text).toContain('não dá para desfazer');
    expect(draft.quickReplies).toEqual(['apagar', 'cancelar']);
    const soft = await send('confirmar');
    expect(soft.kind).toBe('CONFIRM_DRAFT');
    expect(soft.text).toContain('responda apagar');
    expect(tasksService.remove).not.toHaveBeenCalled();
    const done = await send('apagar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toContain('Apaguei a tarefa "Pagar luz"');
    expect(tasks.some((task) => task.id === 't1')).toBe(false);
  });

  it('tarefa sumida no meio: recusa e limpa o rascunho', async () => {
    const { send, tasks, tasksService } = buildService();
    await send('apagar tarefa luz');
    await send('1');
    tasks.splice(0, 1);
    const gone = await send('apagar');
    expect(gone.kind).toBe('ERROR');
    expect(gone.text).toContain('Não encontrei mais essa tarefa.');
    expect(tasksService.remove).not.toHaveBeenCalled();
  });
});

describe('isolamento e regras gerais', () => {
  it('nenhum comando de tarefa cita a tarefa da conta B', async () => {
    const { send } = buildService();
    for (const phrase of ['minhas tarefas', 'concluir tarefa pagar luz', 'editar tarefa pagar luz', 'apagar tarefa pagar luz']) {
      const reply = await send(phrase);
      expect(reply.text ?? '').not.toContain('de B');
    }
  });

  it('rascunho forjado com id de outra conta: nada é gravado (id + userId)', async () => {
    const { send, tasks, tasksService, sessions } = buildService();
    await send('apagar tarefa luz');
    await send('1');
    // ataca: troca o alvo do rascunho pelo id da conta B, como viria de um app adulterado.
    sessions[0].draft = { ...sessions[0].draft, targetId: 't4' };
    const reply = await send('apagar');
    expect(reply.kind).toBe('ERROR');
    expect(tasksService.remove).not.toHaveBeenCalled();
    expect(tasks.some((task) => task.id === 't4')).toBe(true);
  });

  it('edição em andamento: novo comando de escrita lembra o rascunho', async () => {
    const { send } = buildService();
    await send('editar tarefa luz');
    await send('1');
    const reminder = await send('gastei 50 no mercado');
    expect(reminder.text).toContain('rascunho em andamento');
  });

  it('trava de escrita do WhatsApp vale para tarefa: o rascunho abre, o canal não grava', async () => {
    const { send, tasksService } = buildService(undefined, false);
    const draft = await send('criar tarefa pagar luz', 'A', 'WHATSAPP');
    expect(draft.kind).toBe('CONFIRM_DRAFT');
    const refused = await send('confirmar', 'A', 'WHATSAPP');
    expect(refused.kind).toBe('INFO');
    expect(refused.text).toContain('confirme no app');
    expect(tasksService.create).not.toHaveBeenCalled();
  });
});
