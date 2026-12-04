/**
 * Testes de isolamento A/B/C do motor de conversa (item 6, regras invioláveis da spec de 2026-11-14).
 * Banco em memoria que RESPEITA o `where` (ver isolation.fixture.ts): se um filtro de `userId` sair do
 * codigo, algum teste aqui falha. A tabela de mutantes esta em .superpowers/sdd/isolamento-item-6/resultado-6.md.
 */
import { HttpException, Logger, NotFoundException } from '@nestjs/common';
import { ConversationChannel } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ConversationController } from './conversation.controller';
import { ConversationReply } from './conversation.types';
import {
  Engine,
  JID,
  KEYWORD,
  SECRETS,
  T0,
  USER_ID,
  WHO,
  Who,
  World,
  buildEngine,
  forbiddenFor,
  seedWorld,
} from './isolation.fixture';
import { EnvelopeMonthChangedError, EnvelopeWriteUncertainError } from '../envelopes/conversation-write.types';

type Channel = 'APP' | 'WHATSAPP';

describe('Isolamento A/B/C do motor de conversa', () => {
  let world: World;
  let engine: Engine;
  let logged: string[];
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const) {
      spies.push(
        jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
          logged.push(args.map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : String(arg))).join(' '));
        }),
      );
    }
  });

  afterEach(() => {
    jest.useRealTimers();
    spies.splice(0).forEach((spy) => spy.mockRestore());
  });

  const send = (who: Who, text: string, channel: Channel = 'APP', messageId: string = randomUUID()): Promise<ConversationReply> =>
    engine.service.handleMessage({
      userId: USER_ID[who],
      channel: channel as ConversationChannel,
      messageId,
      text,
      receivedAt: new Date(),
    });

  /** Abre um rascunho completo (aguardando confirmacao) e devolve id e versao. */
  async function openDraft(who: Who, text: string, channel: Channel = 'APP') {
    const reply = await send(who, text, channel);
    expect(reply.kind).toBe('CONFIRM_DRAFT');
    return { id: reply.draft!.draftId, version: reply.draft!.draftVersion, reply };
  }

  const expenseText = (who: Who) => `50 ${KEYWORD[who].category}`;

  function expectNoLeak(who: Who, value: unknown) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    for (const forbidden of forbiddenFor(who)) {
      expect(text).not.toContain(forbidden);
    }
  }

  const sessionOf = (who: Who, channel: Channel) => world.sessions.find((row) => row.userId === USER_ID[who] && row.channel === channel);

  async function captureHttp(run: () => Promise<unknown>): Promise<HttpException> {
    try {
      await run();
    } catch (error) {
      return error as HttpException;
    }
    throw new Error('esperava erro HTTP e nao houve');
  }

  describe('1. id de rascunho de outra conta (ler, confirmar, cancelar, reabrir)', () => {
    describe.each<Channel>(['APP', 'WHATSAPP'])('canal %s', (channel) => {
      it('confirmar com draftId e versao de B, sendo A: nao encontrado, nada grava, rascunho de B intacto', async () => {
        const draftB = await openDraft('B', expenseText('B'), channel);
        const before = JSON.stringify(sessionOf('B', channel));

        const reply = await engine.service.confirmDraft(USER_ID.A, draftB.id, draftB.version);

        expect(reply).toBeNull();
        expect(world.writeCount).toBe(0);
        expect(JSON.stringify(sessionOf('B', channel))).toBe(before);
      });

      it('cancelar com draftId de B, sendo A: nao encontrado e o rascunho de B continua', async () => {
        const draftB = await openDraft('B', expenseText('B'), channel);

        expect(await engine.service.cancelDraft(USER_ID.A, draftB.id)).toBeNull();

        expect(sessionOf('B', channel)).toBeDefined();
        expect(world.events.filter((row) => row.outcome === 'CANCELLED')).toHaveLength(0);
      });

      it('reabrir (getSession) de A nunca devolve rascunho de B', async () => {
        await openDraft('B', expenseText('B'), channel);
        await openDraft('C', expenseText('C'), channel);

        expect(await engine.service.getSession(USER_ID.A)).toEqual({ state: 'IDLE' });
      });

      it('resposta para id de outra conta e para id inexistente e a mesma, no servico e no controller', async () => {
        const draftB = await openDraft('B', expenseText('B'), channel);
        const missing = randomUUID();
        const controller = new ConversationController(engine.service);
        const asA = { sub: USER_ID.A } as never;

        expect(await engine.service.confirmDraft(USER_ID.A, draftB.id, draftB.version)).toEqual(
          await engine.service.confirmDraft(USER_ID.A, missing, draftB.version),
        );
        const foreignConfirm = await captureHttp(() => controller.confirm(asA, { draftId: draftB.id, draftVersion: draftB.version }));
        const missingConfirm = await captureHttp(() => controller.confirm(asA, { draftId: missing, draftVersion: draftB.version }));
        expect(foreignConfirm).toBeInstanceOf(NotFoundException);
        expect(foreignConfirm.getStatus()).toBe(404);
        expect(foreignConfirm.getResponse()).toEqual(missingConfirm.getResponse());

        const foreignCancel = await captureHttp(() => controller.cancel(asA, { draftId: draftB.id }));
        const missingCancel = await captureHttp(() => controller.cancel(asA, { draftId: missing }));
        expect(foreignCancel.getStatus()).toBe(404);
        expect(foreignCancel.getResponse()).toEqual(missingCancel.getResponse());
        expect(sessionOf('B', channel)).toBeDefined();
      });

      it('A confirma com o draftId de B e a versao de A: tambem nao encontrado, e o rascunho proprio de A nao e consumido', async () => {
        const draftA = await openDraft('A', expenseText('A'), channel);
        const draftB = await openDraft('B', expenseText('B'), channel);

        expect(await engine.service.confirmDraft(USER_ID.A, draftB.id, draftA.version)).toBeNull();
        expect(await engine.service.confirmDraft(USER_ID.B, draftA.id, draftB.version)).toBeNull();

        expect(world.writeCount).toBe(0);
        expect(sessionOf('A', channel)).toBeDefined();
        expect(sessionOf('B', channel)).toBeDefined();
      });

      it('a conta dona confirma o proprio rascunho normalmente (controle positivo)', async () => {
        const draftB = await openDraft('B', expenseText('B'), channel);

        const reply = await engine.service.confirmDraft(USER_ID.B, draftB.id, draftB.version);

        expect(reply?.kind).toBe('DONE');
        expect(world.snapshot(USER_ID.B).transactions).toHaveLength(3);
        expect(world.snapshot(USER_ID.A).transactions).toHaveLength(2);
      });
    });
  });

  describe('2. userId trocado no corpo', () => {
    it('/conversation/message com userId de B no corpo: o rascunho nasce na conta do JWT', async () => {
      const controller = new ConversationController(engine.service);
      const dto = { messageId: randomUUID(), text: expenseText('A'), userId: USER_ID.B, accountId: USER_ID.B } as never;

      await controller.message({ sub: USER_ID.A } as never, dto);

      expect(sessionOf('A', 'APP')).toBeDefined();
      expect(sessionOf('B', 'APP')).toBeUndefined();
      expect(world.events.every((row) => row.userId === USER_ID.A)).toBe(true);
    });

    it('/confirm e /cancel com userId de B no corpo: agem so na conta do JWT', async () => {
      const controller = new ConversationController(engine.service);
      const draftA = await openDraft('A', expenseText('A'));
      const draftB = await openDraft('B', expenseText('B'));

      await captureHttp(() => controller.confirm({ sub: USER_ID.A } as never, { draftId: draftB.id, draftVersion: draftB.version, userId: USER_ID.B } as never));
      await captureHttp(() => controller.cancel({ sub: USER_ID.A } as never, { draftId: draftB.id, userId: USER_ID.B } as never));
      expect(sessionOf('B', 'APP')).toBeDefined();
      expect(world.writeCount).toBe(0);

      const done = await controller.confirm({ sub: USER_ID.A } as never, { draftId: draftA.id, draftVersion: draftA.version, userId: USER_ID.B } as never);
      expect(done.kind).toBe('DONE');
      expect(world.snapshot(USER_ID.A).transactions).toHaveLength(3);
      expect(world.snapshot(USER_ID.B).transactions).toHaveLength(2);
    });
  });

  describe('3. idempotencia: mesma mensagem e confirmar repetido', () => {
    it('mesma mensagem duas vezes: a segunda e DUPLICATE e nao cria outro rascunho nem evento', async () => {
      const messageId = randomUUID();
      const first = await send('A', expenseText('A'), 'APP', messageId);
      const eventsAfterFirst = world.events.length;

      const second = await send('A', expenseText('A'), 'APP', messageId);

      expect(first.kind).toBe('CONFIRM_DRAFT');
      expect(second.kind).toBe('DUPLICATE');
      expect(world.events).toHaveLength(eventsAfterFirst);
      expect(world.sessions.filter((row) => row.userId === USER_ID.A)).toHaveLength(1);
    });

    it('o mesmo messageId em canais diferentes da mesma conta nao colide: os dois processam', async () => {
      const messageId = 'mesmo-id-nos-dois-canais';
      const app = await send('A', expenseText('A'), 'APP', messageId);
      const whatsapp = await send('A', expenseText('A'), 'WHATSAPP', messageId);

      expect(app.kind).toBe('CONFIRM_DRAFT');
      expect(whatsapp.kind).toBe('CONFIRM_DRAFT');
    });

    it('o mesmo messageId em contas diferentes nao colide: as duas processam', async () => {
      const messageId = 'mesma-key-id';
      const a = await send('A', expenseText('A'), 'WHATSAPP', messageId);
      const b = await send('B', expenseText('B'), 'WHATSAPP', messageId);

      expect(a.kind).toBe('CONFIRM_DRAFT');
      expect(b.kind).toBe('CONFIRM_DRAFT');
    });

    it('"confirmar" duas vezes em sequencia: grava uma vez so', async () => {
      await openDraft('A', expenseText('A'), 'WHATSAPP');

      const first = await send('A', 'confirmar', 'WHATSAPP');
      const second = await send('A', 'confirmar', 'WHATSAPP');

      expect(first.kind).toBe('DONE');
      expect(second.kind).not.toBe('DONE');
      expect(world.domainWrites.filter((call) => call.method === 'transactions.create')).toHaveLength(1);
    });

    it('10 confirmacoes em paralelo (botao e mensagens de WhatsApp misturados): exatamente 1 gravacao', async () => {
      const draft = await openDraft('A', expenseText('A'), 'WHATSAPP');

      const replies = await Promise.all([
        ...Array.from({ length: 5 }, () => engine.service.confirmDraft(USER_ID.A, draft.id, draft.version)),
        ...Array.from({ length: 5 }, () => send('A', 'confirmar', 'WHATSAPP')),
      ]);

      expect(replies.filter((reply) => reply?.kind === 'DONE')).toHaveLength(1);
      expect(world.domainWrites.filter((call) => call.method === 'transactions.create')).toHaveLength(1);
      expect(world.events.filter((row) => row.appliedKey)).toHaveLength(1);
      expect(sessionOf('A', 'WHATSAPP')).toBeUndefined();
    });

    it('confirmar o mesmo draftId e versao depois de gravado: nao encontrado', async () => {
      const draft = await openDraft('A', expenseText('A'));
      await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

      expect(await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version)).toBeNull();
      expect(world.domainWrites).toHaveLength(1);
    });
  });

  describe('5. conversas paralelas A/B/C', () => {
    async function flow(who: Who, round: number) {
      const replies: ConversationReply[] = [];
      const say = async (text: string) => {
        const reply = await send(who, text, round % 2 === 0 ? 'APP' : 'WHATSAPP');
        replies.push(reply);
        return reply;
      };

      const balance = await say('saldo');
      // O saldo muda a cada rodada (as despesas gravadas descontam); na primeira ele e o valor semeado.
      if (round === 0) expect(JSON.stringify(balance)).toContain(SECRETS[who].balance);
      expect(balance.kind).toBe('INFO');

      const draft = await say(expenseText(who));
      expect(draft.kind).toBe('CONFIRM_DRAFT');
      expect(draft.draft?.category).toBe(SECRETS[who].category);

      const goals = await say('metas');
      expect(JSON.stringify(goals)).toContain(SECRETS[who].goal);

      expect((await say('confirmar')).kind).toBe('DONE');

      const contribution = await say(`guardar 200 na ${KEYWORD[who].goal}`);
      expect(contribution.kind).toBe('CONFIRM_DRAFT');
      expect(JSON.stringify(contribution)).toContain(SECRETS[who].goal);
      expect((await say('sim')).kind).toBe('DONE');

      expect(JSON.stringify(await say('contas fixas'))).toContain(SECRETS[who].recurring);
      expect(JSON.stringify(await say(`gastos com ${KEYWORD[who].category}`))).toContain(SECRETS[who].category);
      await say('limite');
      await say('criar reserva 400 gasolina');
      await say('cancelar');
      await say('criar meta nova 2 mil');
      await say('cancelar');
      await say('saldo');
      return replies;
    }

    it('3 conversas intercaladas por varias rodadas: estado, resposta e dados ficam de cada conta', async () => {
      const all: Record<Who, ConversationReply[]> = { A: [], B: [], C: [] };
      for (let round = 0; round < 4; round += 1) {
        const results = await Promise.all(WHO.map((who) => flow(who, round)));
        WHO.forEach((who, index) => all[who].push(...results[index]));
      }

      for (const who of WHO) {
        for (const reply of all[who]) {
          expectNoLeak(who, reply);
        }
        // 4 rodadas x (1 despesa + 1 aporte) por conta.
        const own = world.snapshot(USER_ID[who]);
        expect(own.transactions).toHaveLength(2 + 4 * 2);
        expect(own.goals[0].current).toBe({ A: 1000, B: 2500, C: 300 }[who] + 4 * 200);
      }
      // Cada gravacao foi feita com o userId de quem pediu, e so existem sessoes (se sobrou alguma) de dono unico.
      const writesBy = (who: Who) => world.domainWrites.filter((call) => call.userId === USER_ID[who]).length;
      expect(writesBy('A')).toBe(8);
      expect(writesBy('B')).toBe(8);
      expect(writesBy('C')).toBe(8);
      expect(world.transactions.filter((row) => !WHO.some((who) => row.userId === USER_ID[who]))).toHaveLength(0);
      expect(world.events.every((row) => WHO.some((who) => row.userId === USER_ID[who]))).toBe(true);
      // Nenhum servico de dominio foi chamado com userId fora do ator das proprias linhas.
      expect(new Set(world.calls.map((call) => call.userId))).toEqual(new Set(WHO.map((who) => USER_ID[who])));
    });

    it('cada conta so le o que e dela: resposta de A nunca cita categoria, meta, saldo ou conta fixa de B ou C', async () => {
      await send('B', 'saldo');
      for (const who of WHO) {
        for (const text of ['saldo', 'resumo', 'metas', 'contas fixas', 'parcelas', 'reservas', 'limite', 'o que vence', `gastos com ${KEYWORD[who].category}`, 'gastos']) {
          expectNoLeak(who, await send(who, text));
        }
      }
    });

    it('A pedindo a categoria de B pelo nome: nao casa, nao vaza o nome nem o id', async () => {
      const reply = await send('A', `50 ${KEYWORD.B.category}`);

      expect(reply.kind).toBe('ASK_FIELD');
      expect(sessionOf('A', 'APP')?.draft.categoryId).toBeNull();
      expectNoLeak('A', reply);
      const ownIds = world.categories.filter((row) => row.userId === USER_ID.A && row.type === 'EXPENSE').map((row) => row.id);
      expect(sessionOf('A', 'APP')?.draft.categoryOptions).toEqual(expect.arrayContaining([]));
      for (const id of sessionOf('A', 'APP')?.draft.categoryOptions as string[]) expect(ownIds).toContain(id);
    });

    it('A responde com o nome da categoria de B a pergunta de categoria: cai em "sem categoria", nunca no id de B', async () => {
      await send('A', '50 xyzsemcategoria');
      const reply = await send('A', 'padaria beta');

      expect(reply.kind).toBe('CONFIRM_DRAFT');
      expect(sessionOf('A', 'APP')?.draft.categoryId).toBeNull();
      expectNoLeak('A', reply);
    });

    it('gasto por categoria: a transacao de B apontando para a categoria de A nao entra na soma de A', async () => {
      world.transactions.push({ id: 'tx-B-orfa', userId: USER_ID.B, type: 'EXPENSE', amount: 999, date: new Date('2026-11-05T00:00:00.000Z'), categoryId: 'cat-A-main' });

      const reply = await send('A', `gastos com ${KEYWORD.A.category}`);

      expect(JSON.stringify(reply)).toContain('8.765,44');
      expect(JSON.stringify(reply)).not.toContain('9.764,44');
    });

    it('gasto por categoria: categoria homonima de B nao se mistura com a de A', async () => {
      world.categories.push({ id: 'cat-B-mercado', userId: USER_ID.B, name: 'Mercado Beta', type: 'EXPENSE' });
      world.transactions.push({ id: 'tx-B-mercado', userId: USER_ID.B, type: 'EXPENSE', amount: 321, date: new Date('2026-11-05T00:00:00.000Z'), categoryId: 'cat-B-mercado' });

      const reply = await send('A', `gastos com ${KEYWORD.A.category}`);

      expect(JSON.stringify(reply)).toContain(SECRETS.A.category);
      expect(JSON.stringify(reply)).toContain('8.765,44');
      expect(JSON.stringify(reply)).not.toContain('Mercado Beta');
    });

    it('nome de reserva de B nao conta como "nome repetido" para A', async () => {
      world.envelopes.push({ id: 'env-B', userId: USER_ID.B, name: 'gasolina', monthlyAmount: 100 });

      const reply = await send('A', 'criar reserva 400 gasolina');

      expect(reply.kind).toBe('CONFIRM_DRAFT');
    });
  });

  describe('6. D9: getSession entre APP e WHATSAPP', () => {
    it('B nunca recebe o rascunho WHATSAPP de A', async () => {
      await openDraft('A', expenseText('A'), 'WHATSAPP');

      expect(await engine.service.getSession(USER_ID.B)).toEqual({ state: 'IDLE' });
      expect(await engine.service.getSession(USER_ID.C)).toEqual({ state: 'IDLE' });
    });

    it('B com sessao APP e A so com WHATSAPP: A ve o rascunho WHATSAPP dela, nunca o APP de B', async () => {
      const draftB = await openDraft('B', expenseText('B'), 'APP');
      const draftA = await openDraft('A', expenseText('A'), 'WHATSAPP');

      const sessionA = await engine.service.getSession(USER_ID.A);

      expect(sessionA.draft?.draftId).toBe(draftA.id);
      expect(sessionA.draft?.draftId).not.toBe(draftB.id);
      expectNoLeak('A', sessionA);
    });

    it('A com sessao APP e WHATSAPP: devolve a APP', async () => {
      const whatsapp = await openDraft('A', expenseText('A'), 'WHATSAPP');
      const app = await openDraft('A', expenseText('A'), 'APP');

      const session = await engine.service.getSession(USER_ID.A);

      expect(session.draft?.draftId).toBe(app.id);
      expect(session.draft?.draftId).not.toBe(whatsapp.id);
    });

    it('A com sessao WHATSAPP e B com sessao APP: cada uma ve a sua', async () => {
      const draftA = await openDraft('A', expenseText('A'), 'WHATSAPP');
      const draftB = await openDraft('B', expenseText('B'), 'APP');

      expect((await engine.service.getSession(USER_ID.A)).draft?.draftId).toBe(draftA.id);
      expect((await engine.service.getSession(USER_ID.B)).draft?.draftId).toBe(draftB.id);
    });

    it('expirada = IDLE, em APP e em WHATSAPP; APP expirada cai para a WHATSAPP valida', async () => {
      await openDraft('A', expenseText('A'), 'APP');
      const whatsapp = await openDraft('A', expenseText('A'), 'WHATSAPP');
      sessionOf('A', 'APP')!.expiresAt = new Date(T0.getTime() - 1);

      expect((await engine.service.getSession(USER_ID.A)).draft?.draftId).toBe(whatsapp.id);

      sessionOf('A', 'WHATSAPP')!.expiresAt = new Date(T0.getTime() - 1);
      expect(await engine.service.getSession(USER_ID.A)).toEqual({ state: 'IDLE' });
    });

    it('rascunho WHATSAPP ainda em coleta (nao aguarda confirmacao) nao aparece no app', async () => {
      await send('A', '50 xyzsemcategoria', 'WHATSAPP');

      expect(await engine.service.getSession(USER_ID.A)).toEqual({ state: 'IDLE' });
    });

    it('rascunho forjado com categoria de B: o cartao mostra "sem categoria", nunca o nome de B', async () => {
      const draft = await openDraft('A', expenseText('A'));
      sessionOf('A', 'APP')!.draft.categoryId = 'cat-B-main';

      const session = await engine.service.getSession(USER_ID.A);

      expect(session.draft?.category).toBeNull();
      expectNoLeak('A', session);
      expect(draft.id).toBe(session.draft?.draftId);
    });

    it('opcoes forjadas com categoria e meta de B: a pergunta nao mostra o nome delas', async () => {
      await send('A', '50 xyzsemcategoria');
      sessionOf('A', 'APP')!.draft.categoryOptions = ['cat-B-main'];

      const reply = await send('A', '60 xyzoutro');

      expectNoLeak('A', reply);

      await send('A', 'cancelar');
      await send('A', 'guardar 200');
      const contribution = sessionOf('A', 'APP');
      if (contribution) {
        contribution.draft.goalOptions = ['goal-B', 'goal-A'];
        expectNoLeak('A', await send('A', 'criar meta qualquer'));
      }
    });
  });

  describe('defesa em profundidade: id de sessao ou evento de outra conta nunca e alterado', () => {
    // Metodos privados chamados direto com a sessao de A e o userId de B: o servico nao pode agir sobre a linha de A.
    const priv = () => engine.service as unknown as Record<string, (...args: unknown[]) => Promise<ConversationReply>>;

    it('applyDraft com userId de B sobre a sessao de A: nao reivindica, nao grava', async () => {
      await openDraft('A', expenseText('A'));
      const row = sessionOf('A', 'APP')!;

      const reply = await priv().applyDraft({ userId: USER_ID.B, session: row, messageId: null, now: new Date() });

      expect(reply.kind).toBe('DUPLICATE');
      expect(world.writeCount).toBe(0);
      expect(sessionOf('A', 'APP')).toBeDefined();
    });

    it('cancelSession e expireSession com userId de B sobre a sessao de A: a sessao de A fica', async () => {
      await openDraft('A', expenseText('A'));
      const row = sessionOf('A', 'APP')!;

      await priv().cancelSession(USER_ID.B, row, null);
      expect(sessionOf('A', 'APP')).toBeDefined();
      await priv().expireSession(USER_ID.B, row, null);
      expect(sessionOf('A', 'APP')).toBeDefined();
    });

    it('fillPendingField com userId de B sobre a sessao de A: nao atualiza o rascunho de A', async () => {
      await send('A', 'gastei mercado');
      const versionBefore = sessionOf('A', 'APP')!.version;

      // Copia da linha: o motor muda o rascunho em memoria antes de gravar; o que conta e o que ficou no banco.
      const reply = await priv().fillPendingField({
        input: { userId: USER_ID.B, channel: 'APP', messageId: randomUUID(), text: '50', receivedAt: new Date() },
        session: structuredClone(sessionOf('A', 'APP')!),
        text: '50',
      });

      expect(reply.kind).toBe('ERROR');
      expect(sessionOf('A', 'APP')?.version).toBe(versionBefore);
      expect(sessionOf('A', 'APP')?.draft.amountCents).toBe(0);
    });

    describe('atualizacao do evento da confirmacao: so a linha da propria conta (colisao de id simulada)', () => {
      async function setup(draftText: string) {
        await send('B', 'saldo', 'APP', 'evento-de-B');
        const eventB = world.events.find((row) => row.userId === USER_ID.B)!;
        const eventBBefore = JSON.stringify(eventB);
        const draft = await openDraft('A', draftText);
        world.appliedEventIdOverride = eventB.id;
        return { eventB, eventBBefore, draft };
      }

      it('sucesso: o resultado nao vai para o evento de B', async () => {
        const { eventB, eventBBefore, draft } = await setup(expenseText('A'));

        const reply = await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

        expect(reply?.kind).toBe('DONE');
        expect(JSON.stringify(eventB)).toBe(eventBBefore);
      });

      it('falha inesperada: o evento de B nao recebe ERROR nem perde a chave', async () => {
        const { eventB, eventBBefore, draft } = await setup(expenseText('A'));
        world.services.transactions.create.mockRejectedValueOnce(new Error('banco caiu'));

        const reply = await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

        expect(reply?.kind).toBe('ERROR');
        expect(JSON.stringify(eventB)).toBe(eventBBefore);
      });

      it('condicao revisavel (mes da reserva mudou): o evento de B nao muda', async () => {
        const { eventB, eventBBefore, draft } = await setup('criar reserva 400 gasolina');
        world.services.envelopes.createForConversation.mockRejectedValueOnce(new EnvelopeMonthChangedError('2026-12-01'));

        const reply = await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

        expect(reply?.kind).toBe('CONFIRM_DRAFT');
        expect(JSON.stringify(eventB)).toBe(eventBBefore);
      });

      it('escrita incerta: o evento de B nao muda', async () => {
        const { eventB, eventBBefore, draft } = await setup('criar reserva 400 gasolina');
        world.services.envelopes.createForConversation.mockRejectedValueOnce(new EnvelopeWriteUncertainError());

        const reply = await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

        expect(reply?.kind).toBe('ERROR');
        expect(JSON.stringify(eventB)).toBe(eventBBefore);
      });
    });
  });

  describe('7. logs e erros nao carregam dado de outra conta', () => {
    const SECRET_TEXT = 'saldo 7.777,77 de user-B e nota Padaria Beta ultrasecreto123';

    function expectCleanLogs() {
      const joined = logged.join('\n');
      for (const forbidden of [...forbiddenFor('A'), 'ultrasecreto123', 'nota ']) {
        expect(joined).not.toContain(forbidden);
      }
    }

    it('leitura que falha com mensagem cheia de dado alheio: resposta generica e log so com intencao e nome do erro', async () => {
      world.services.goals.list.mockRejectedValue(new Error(SECRET_TEXT));
      world.services.dashboard.getSummary.mockRejectedValue(new Error(SECRET_TEXT));
      world.services.creditCycle.getCurrent.mockRejectedValue(new Error(SECRET_TEXT));
      world.services.recurring.list.mockRejectedValue(new Error(SECRET_TEXT));

      for (const text of ['metas', 'saldo', 'limite', 'contas fixas', 'definir limite 5000']) {
        const reply = await send('A', text);
        expect(reply.kind).toBe('ERROR');
        expectNoLeak('A', reply);
        expect(JSON.stringify(reply)).not.toContain('ultrasecreto123');
      }
      expect(logged.length).toBeGreaterThan(0);
      expectCleanLogs();
    });

    it('gravacao recusada pelo dominio com texto de nota na mensagem: o texto nao chega ao usuario nem ao log', async () => {
      world.services.transactions.create.mockRejectedValueOnce(new HttpException(SECRET_TEXT, 400));
      const draft = await openDraft('A', expenseText('A'));

      const reply = await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

      expect(reply?.kind).toBe('ERROR');
      expect(JSON.stringify(reply)).not.toContain('ultrasecreto123');
      expect(JSON.stringify(reply)).not.toContain('user-B');
      expectCleanLogs();
    });

    it('erro inesperado ao gravar: resposta generica, sem a mensagem do erro', async () => {
      world.services.transactions.create.mockRejectedValueOnce(new Error(SECRET_TEXT));
      const draft = await openDraft('A', expenseText('A'));

      const reply = await engine.service.confirmDraft(USER_ID.A, draft.id, draft.version);

      expect(reply?.kind).toBe('ERROR');
      expect(JSON.stringify(reply)).not.toContain('ultrasecreto123');
      expectCleanLogs();
    });

    it('o texto digitado nao vai para evento, sessao de outro canal nem log: nem em fluxo normal', async () => {
      await send('A', '50 mercado ultrasecreto123');
      await send('A', 'confirmar');
      await send('A', 'ultrasecreto123 para entender');

      expect(JSON.stringify(world.events)).not.toContain('ultrasecreto123');
      expectCleanLogs();
    });
  });

  describe('8. WHATSAPP_WRITES_ENABLED=false: nenhuma gravacao por mensagem do WhatsApp', () => {
    const DRAFTS: Array<[string, (who: Who) => string]> = [
      ['despesa', (who) => `50 ${KEYWORD[who].category}`],
      ['receita', () => 'recebi 100 salario'],
      ['meta', () => 'criar meta viagem2 3 mil'],
      ['cofrinho', () => 'criar cofrinho emergencia'],
      ['aporte', (who) => `guardar 200 na ${KEYWORD[who].goal}`],
      ['reserva', () => 'criar reserva 400 gasolina'],
      ['limite do cartao', () => 'definir limite do cartão 5000'],
      ['conta fixa', () => 'criar conta fixa 120 internet mensal primeiro 20/11/2026'],
      ['parcela', () => 'criar parcelado 1200 geladeira em 12x primeiro 20/11/2026'],
    ];
    const CONFIRMS = ['confirmar', 'Confirmar', 'CONFIRMAR', 'confirmár', 'Confirmar!', ' confirmar ', 'sim', 'SIM', 'Sim.', 'ok', 'OK', 'Ok!', '\tok\n', '  sim  ', 'confirmar\n'];

    it.each(DRAFTS)('rascunho de %s: nenhuma variacao de "confirmar" chega ao dominio', async (_name, text) => {
      engine.settings.writesEnabled = false;
      const reply = await send('A', text('A'), 'WHATSAPP');
      expect(reply.kind === 'CONFIRM_DRAFT' || reply.kind === 'ASK_FIELD').toBe(true);

      for (const confirm of CONFIRMS) {
        const answer = await send('A', confirm, 'WHATSAPP');
        expect(answer.kind).not.toBe('DONE');
      }

      expect(world.writeCount).toBe(0);
      expect(world.events.filter((row) => row.appliedKey || row.outcome === 'COMPLETED')).toHaveLength(0);
      expect(sessionOf('A', 'WHATSAPP')).toBeDefined();
    });

    it('controle: com a trava ligada o mesmo "confirmar" grava', async () => {
      engine.settings.writesEnabled = true;
      await send('A', expenseText('A'), 'WHATSAPP');

      expect((await send('A', 'confirmar', 'WHATSAPP')).kind).toBe('DONE');
      expect(world.writeCount).toBe(1);
    });

    it('importar nota, ajuda e leituras nao gravam, com e sem rascunho, com a trava desligada', async () => {
      engine.settings.writesEnabled = false;
      for (const text of ['importar nota', 'importar nota fiscal', 'ler nota', 'ajuda', 'saldo', 'metas']) {
        await send('A', text, 'WHATSAPP');
      }
      await send('A', expenseText('A'), 'WHATSAPP');
      for (const text of ['importar nota', 'ajuda', 'saldo', 'metas', 'ok', 'sim']) {
        await send('A', text, 'WHATSAPP');
      }
      expect(world.writeCount).toBe(0);
    });

    it('rascunho de A em WHATSAPP e "confirmar" de B em WHATSAPP: nao grava nada para ninguem', async () => {
      engine.settings.writesEnabled = false;
      await send('A', expenseText('A'), 'WHATSAPP');
      await send('B', 'confirmar', 'WHATSAPP');
      await send('B', 'sim', 'WHATSAPP');

      expect(world.writeCount).toBe(0);
      expect(sessionOf('A', 'WHATSAPP')).toBeDefined();
    });
  });

  describe('9. editar e apagar lancamento (8a): so a propria conta', () => {
    const addTx = (who: Who, id: string, description: string, amount: number, day = '2026-11-14') => {
      world.transactions.push({
        id,
        userId: USER_ID[who],
        type: 'EXPENSE',
        description,
        amount,
        date: new Date(`${day}T00:00:00.000Z`),
        categoryId: null,
        createdAt: T0,
        updatedAt: T0,
        recurringTransactionId: null,
        installmentPurchaseId: null,
        linkedGoalId: null,
        receiptScan: null,
      });
    };
    const sessionOf = (who: Who) => world.sessions.find((row) => row.userId === USER_ID[who]);

    it('a lista de A nao traz lancamento de B com o mesmo termo, e a de B so o dela', async () => {
      addTx('A', 'a-1', 'Mercado Teste A', 10);
      addTx('B', 'b-1', 'Mercado Teste B', 20);
      const forA = await send('A', 'apagar mercado teste');
      expect(forA.text).toContain('Mercado Teste A');
      expect(forA.text).not.toContain('Mercado Teste B');
      const forB = await send('B', 'apagar mercado teste');
      expect(forB.text).toContain('Mercado Teste B');
      expect(forB.text).not.toContain('Mercado Teste A');
    });

    it('apagar com id de B plantado na sessao de A: nao encontrado, igual ao inexistente, B intacto', async () => {
      addTx('A', 'a-1', 'Mercado Teste A', 10);
      addTx('B', 'b-1', 'Mercado Teste B', 20);
      const pickA = async () => {
        await send('A', 'apagar mercado teste');
        await send('A', '1');
      };
      await pickA();
      sessionOf('A')!.draft.targetId = 'b-1';
      const forged = await send('A', 'apagar');
      expect(forged.kind).toBe('ERROR');
      await pickA();
      sessionOf('A')!.draft.targetId = 'nao-existe';
      const missing = await send('A', 'apagar');
      expect(forged.text).toBe(missing.text);
      expect(world.transactions.some((tx) => tx.id === 'b-1')).toBe(true);
      expect(world.services.transactions.remove).not.toHaveBeenCalledWith(USER_ID.A, 'b-1');
    });

    it('editar com id de B plantado: B nao muda, resposta igual a do id inexistente', async () => {
      addTx('A', 'a-1', 'Mercado Teste A', 10);
      addTx('B', 'b-1', 'Mercado Teste B', 20);
      await send('A', 'corrigir mercado teste');
      await send('A', '1');
      sessionOf('A')!.draft.targetId = 'b-1';
      await send('A', 'valor 99');
      const forged = await send('A', 'confirmar');
      expect(forged.kind).toBe('ERROR');
      expect(world.transactions.find((tx) => tx.id === 'b-1')!.amount).toBe(20);
      expect(world.services.transactions.update).not.toHaveBeenCalledWith(USER_ID.A, 'b-1', expect.anything());
    });

    it('A confirma o rascunho de apagar de B (com id e versao de B): nao encontrado, nada apagado', async () => {
      addTx('B', 'b-1', 'Mercado Teste B', 20);
      await send('B', 'apagar mercado teste');
      await send('B', '1');
      const session = sessionOf('B')!;
      const result = await engine.service.confirmDraft(USER_ID.A, session.id, session.version);
      expect(result).toBeNull();
      expect(sessionOf('B')).toBeDefined();
      expect(world.transactions.some((tx) => tx.id === 'b-1')).toBe(true);
    });

    it('A confirma o apagar de B com a flag de apagar explicita: null igual ao inexistente, B intacto', async () => {
      addTx('B', 'b-1', 'Mercado Teste B', 20);
      await send('B', 'apagar mercado teste');
      await send('B', '1');
      const session = sessionOf('B')!;
      const forged = await engine.service.confirmDraft(USER_ID.A, session.id, session.version, true);
      const missing = await engine.service.confirmDraft(USER_ID.A, 'nao-existe', session.version, true);
      expect(forged).toBeNull();
      expect(forged).toEqual(missing);
      expect(sessionOf('B')).toBeDefined();
      expect(world.transactions.some((tx) => tx.id === 'b-1')).toBe(true);
      expect(world.services.transactions.remove).not.toHaveBeenCalled();
    });

    it('B confirma o proprio apagar com flag: so o item de B sai; A nao e tocado', async () => {
      addTx('A', 'a-1', 'Mercado Teste A', 10);
      addTx('B', 'b-1', 'Mercado Teste B', 20);
      await send('B', 'apagar mercado teste');
      await send('B', '1');
      const session = sessionOf('B')!;
      const reply = await engine.service.confirmDraft(USER_ID.B, session.id, session.version, true);
      expect(reply?.kind).toBe('DONE');
      expect(world.services.transactions.remove).toHaveBeenCalledWith(USER_ID.B, 'b-1');
      expect(world.transactions.some((tx) => tx.id === 'b-1')).toBe(false);
      expect(world.transactions.some((tx) => tx.id === 'a-1')).toBe(true);
    });

    it('cartao com id de B plantado (apagar e editar): linha neutra no turno e no GET, sem descricao nem valor de B', async () => {
      addTx('A', 'a-1', 'Mercado Teste A', 10);
      addTx('B', 'b-1', 'Segredo de B', 987.65);
      await send('A', 'apagar mercado teste');
      await send('A', '1');
      sessionOf('A')!.draft.targetId = 'b-1';
      const restoredDelete = await engine.service.getSession(USER_ID.A);
      expect(restoredDelete.draft?.rows).toEqual([{ label: 'Lançamento', value: 'escolhido' }]);
      expect(JSON.stringify(restoredDelete)).not.toMatch(/Segredo|987[.,]65/);
      world.sessions.splice(0, world.sessions.length);
      await send('A', 'corrigir mercado teste');
      await send('A', '1');
      sessionOf('A')!.draft.targetId = 'b-1';
      sessionOf('A')!.draft.changes = { amountCents: 4500, categoryId: 'cat-B-main' };
      const restoredEdit = await engine.service.getSession(USER_ID.A);
      expect(restoredEdit.draft?.rows).toEqual([{ label: 'Lançamento', value: 'escolhido' }]);
      expect(JSON.stringify(restoredEdit)).not.toMatch(/Segredo|987[.,]65/);
    });

    it('cartao de editar com categoria de B plantada na mudanca: nunca mostra o nome da categoria de B', async () => {
      addTx('A', 'a-1', 'Mercado Teste A', 10);
      await send('A', 'corrigir mercado teste');
      await send('A', '1');
      sessionOf('A')!.draft.changes = { categoryId: 'cat-B-main' };
      const restored = await engine.service.getSession(USER_ID.A);
      expect(restored.draft?.rows).toEqual([{ label: 'Categoria', value: 'sem categoria → sem categoria' }]);
    });

    it('logs do fluxo de apagar e editar nao carregam descricao nem valor', async () => {
      addTx('A', 'a-1', 'Descricao secreta XYZ', 777.77);
      await send('A', 'apagar secreta xyz');
      await send('A', '1');
      await send('A', 'apagar');
      await send('A', 'corrigir secreta xyz');
      await send('A', '1');
      await send('A', 'valor 12');
      expect(logged.join('\n')).not.toMatch(/secreta|777[.,]77|XYZ/i);
    });
  });
});

describe('10. cartao no lancamento (9b-1): cartao de outra conta nunca casa nem aparece', () => {
  let world: World;
  let engine: Engine;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const send = (who: Who, text: string): Promise<ConversationReply> =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), text, receivedAt: new Date() });
  const draftOf = (who: Who) => world.sessions.find((row) => row.userId === USER_ID[who])?.draft;

  it('A nao ve o Bradesco de B; "no itau" de A nao pega o Itau de B', async () => {
    const notFound = await send('A', '50 no cartao bradesco');
    expect(notFound.kind).toBe('ERROR');
    expect(notFound.text).toContain('Cartões: Nubank');
    expect(notFound.text).not.toContain('Bradesco');
    expect(world.sessions.some((row) => row.userId === USER_ID.A)).toBe(false);

    await send('A', '50 mercado no itau');
    expect(draftOf('A')).toMatchObject({ cardId: null, paymentMethod: null });
  });

  it('B usa o proprio cartao: o id gravado no rascunho e o de B', async () => {
    await send('B', '50 mercado no itau');
    expect(draftOf('B')).toMatchObject({ cardId: 'cr-B-itau', cardName: 'Itaú', paymentMethod: 'CREDIT' });
  });
});

describe('11. leitura por cartao e meus cartoes (9b-2): so cartao da propria conta', () => {
  let world: World;
  let engine: Engine;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const send = (who: Who, text: string): Promise<ConversationReply> =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), text, receivedAt: new Date() });

  it('cartao de B nao casa para A: a resposta e a mesma do nome inexistente, e o ciclo nao e lido', async () => {
    const alheio = await send('A', 'cartao bradesco');
    const inexistente = await send('A', 'cartao picapau');
    expect(alheio.text).toContain('Cartões: Nubank');
    expect(alheio.text).not.toContain('Bradesco');
    expect(alheio.text.replace('"bradesco"', '"X"')).toBe(inexistente.text.replace('"picapau"', '"X"'));
    expect(world.calls.some((call) => call.method === 'creditCycle.getCycleForCard' && call.userId === USER_ID.A)).toBe(false);
  });

  it('"no/do X" de A com nome de cartao de B nao vira leitura (forma sem a palavra cartao)', async () => {
    const reply = await send('A', 'quanto sobrou no itau');
    expect(reply.text).not.toContain('Cartão:');
    expect(reply.text).not.toContain('Itaú');
    expect(reply.text).not.toContain('Bradesco');
  });

  it('B le o proprio cartao pelo nome e recebe o cartao dele, nunca o de A', async () => {
    const reply = await send('B', 'cartao Bradesco');
    expect(reply.text.startsWith('Cartão: Bradesco\n')).toBe(true);
    const nubankDeA = await send('B', 'cartao nubank');
    expect(nubankDeA.text).toContain('Cartões: Itaú, Bradesco');
    expect(nubankDeA.text).not.toContain('Nubank,');
  });

  it('"meus cartoes" lista so os do dono; conta sem cartao recebe a resposta curta', async () => {
    const a = await send('A', 'meus cartoes');
    expect(a.text).toBe('Seus cartões:\n- Nubank (padrão): fechamento dia 5, vencimento dia 12');
    const b = await send('B', 'meus cartoes');
    expect(b.text).toContain('- Itaú (padrão)');
    expect(b.text).toContain('- Bradesco');
    expect(b.text).not.toContain('Nubank');
    const c = await send('C', 'meus cartoes');
    expect(c.text).toBe('Você ainda não tem cartão ativo.');
    expect((await send('C', 'cartao Nubank')).text).toBe('Você ainda não tem cartão ativo.');
  });
});

describe('12. tarefas no bot (12.2): so a tarefa da propria conta, em tudo', () => {
  let world: World;
  let engine: Engine;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const send = (who: Who, text: string): Promise<ConversationReply> =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), text, receivedAt: new Date() });
  const draftOf = (who: Who) => world.sessions.find((row) => row.userId === USER_ID[who])?.draft;
  const snapshotTasks = (who: Who) => world.tasks.filter((row) => row.userId === USER_ID[who]).map((row) => `${row.id}:${row.status}:${row.title}`);

  it('as quatro consultas listam so a tarefa do dono (A, B e C)', async () => {
    for (const who of WHO) {
      const own = SECRETS[who].task;
      const alheios = WHO.filter((other) => other !== who).map((other) => SECRETS[other].task);
      for (const phrase of ['minhas tarefas', 'tarefas de hoje', 'tarefas atrasadas', 'tarefas concluídas']) {
        const reply = await send(who, phrase);
        for (const forbidden of alheios) expect(reply.text).not.toContain(forbidden);
      }
      const list = await send(who, 'minhas tarefas');
      expect(list.text).toContain(own);
    }
  });

  it('buscar pelo termo que só casa com tarefa de B: A recebe "não achei", sem rascunho', async () => {
    const reply = await send('A', 'concluir tarefa pagar luz beta');
    expect(reply.text).toContain('Não achei tarefa com isso.');
    expect(world.sessions.some((row) => row.userId === USER_ID.A)).toBe(false);
  });

  it('editar com id de B plantado no rascunho de A: recusa, B intacto, nada gravado', async () => {
    const before = snapshotTasks('B');
    await send('A', 'editar tarefa Lavar');
    await send('A', '1');
    const session = world.sessions.find((row) => row.userId === USER_ID.A)!;
    session.draft.targetId = 'task-B';
    await send('A', 'título invadir a tarefa de B');
    const forged = await send('A', 'confirmar');
    expect(forged.kind).toBe('ERROR');
    expect(forged.text).toContain('Não encontrei mais essa tarefa.');
    expect(snapshotTasks('B')).toEqual(before);
    expect(world.services.tasks.update).not.toHaveBeenCalledWith(USER_ID.A, 'task-B', expect.anything());
    expect(world.snapshot(USER_ID.B).tasks).toEqual(before.map((row) => {
      const [id, status, title] = row.split(':');
      return { id, status, title };
    }));
  });

  it('A confirma a remoção de tarefa de B (id e versão de B): null igual ao inexistente, B intacto', async () => {
    await send('B', 'apagar tarefa Pagar');
    await send('B', '1');
    const session = world.sessions.find((row) => row.userId === USER_ID.B)!;
    const forged = await engine.service.confirmDraft(USER_ID.A, session.id, session.version, true);
    const missing = await engine.service.confirmDraft(USER_ID.A, 'nao-existe', session.version, true);
    expect(forged).toBeNull();
    expect(forged).toEqual(missing);
    expect(world.sessions.some((row) => row.userId === USER_ID.B)).toBe(true);
    expect(world.tasks.some((row) => row.id === 'task-B')).toBe(true);
    expect(world.services.tasks.remove).not.toHaveBeenCalled();
  });

  it('criar e concluir da propria conta gravam so para o dono', async () => {
    const beforeB = snapshotTasks('B');
    await send('A', 'criar tarefa comprar ração');
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(world.tasks.some((row) => row.userId === USER_ID.A && row.title === 'comprar ração')).toBe(true);
    expect(snapshotTasks('B')).toEqual(beforeB);

    await send('A', 'concluir tarefa Lavar');
    await send('A', '1');
    const concluded = await send('A', 'confirmar');
    expect(concluded.kind).toBe('DONE');
    expect(world.tasks.find((row) => row.id === 'task-A')?.status).toBe('DONE');
    expect(snapshotTasks('B')).toEqual(beforeB);
  });

  it('nenhuma resposta de tarefa de A carrega segredo de B ou C', async () => {
    for (const phrase of ['minhas tarefas', 'tarefas de hoje', 'concluir tarefa', 'editar tarefa Lavar', 'apagar tarefa Lavar']) {
      await send('A', phrase);
      const last = world.events.filter((row) => row.userId === USER_ID.A).at(-1);
      expect(last).toBeTruthy();
    }
    for (const who of WHO) {
      for (const forbidden of forbiddenFor(who)) {
        for (const session of world.sessions.filter((row) => row.userId === USER_ID[who])) {
          expect(JSON.stringify(session.draft)).not.toContain(forbidden);
        }
      }
    }
  });
});

describe('13. avisos e conta no bot (12.3): lembrete, alerta e feedback só da própria conta', () => {
  let world: World;
  let engine: Engine;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const send = (who: Who, text: string): Promise<ConversationReply> =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), text, receivedAt: new Date() });
  const snapshotReminders = (who: Who) => world.reminders.filter((row) => row.userId === USER_ID[who]).map((row) => `${row.id}:${row.status}:${row.title}`);
  const snapshotNotifications = (who: Who) => world.notifications.filter((row) => row.userId === USER_ID[who]).map((row) => `${row.id}:${row.isRead}`);

  it('as listas de lembrete e alerta só mostram o dono (A, B e C)', async () => {
    for (const who of WHO) {
      const alheios = WHO.filter((other) => other !== who);
      const lembretes = await send(who, 'meus lembretes');
      const alertas = await send(who, 'meus alertas');
      for (const other of alheios) {
        expect(lembretes.text).not.toContain(SECRETS[other].reminder);
        expect(alertas.text).not.toContain(SECRETS[other].alert);
      }
      expect(lembretes.text).toContain(SECRETS[who].reminder);
      expect(alertas.text).toContain(SECRETS[who].alert);
    }
  });

  it('buscar pelo termo que só casa com lembrete/alerta de B: A recebe "não achei", sem rascunho', async () => {
    expect((await send('A', 'apagar lembrete Renovar moto')).text).toContain('Não achei lembrete com isso.');
    expect((await send('A', 'marcar alerta Assinatura Beta')).text).toContain('Não achei alerta não lido com isso.');
    expect(world.sessions.filter((row) => row.userId === USER_ID.A)).toHaveLength(0);
  });

  it('editar com id de lembrete de B plantado no rascunho de A: recusa, B intacto, nada gravado', async () => {
    const before = snapshotReminders('B');
    await send('A', 'editar lembrete Pagar água');
    await send('A', '1');
    const session = world.sessions.find((row) => row.userId === USER_ID.A)!;
    session.draft.targetId = 'rem-B';
    await send('A', 'data 12/12');
    const forged = await send('A', 'confirmar');
    expect(forged.kind).toBe('ERROR');
    expect(forged.text).toContain('Não encontrei mais esse lembrete.');
    expect(snapshotReminders('B')).toEqual(before);
    expect(world.services.reminders.update).not.toHaveBeenCalledWith(USER_ID.A, 'rem-B', expect.anything());
  });

  it('A confirma a remoção de lembrete de B (id e versão de B): null igual ao inexistente, B intacto', async () => {
    await send('B', 'apagar lembrete Renovar');
    await send('B', '1');
    await send('B', 'apagar');
    expect(world.services.reminders.remove).toHaveBeenCalledTimes(1);
    world.reminders.push({
      id: 'rem-B2',
      userId: USER_ID.B,
      title: SECRETS.B.reminder,
      remindAt: new Date('2026-11-25T12:00:00.000Z'),
      status: 'SCHEDULED',
      sentAt: null,
      updatedAt: new Date('2026-11-14T10:00:00.000Z'),
    });
    await send('B', 'apagar lembrete Renovar');
    await send('B', '1');
    const session = world.sessions.find((row) => row.userId === USER_ID.B)!;
    const forged = await engine.service.confirmDraft(USER_ID.A, session.id, session.version, true);
    const missing = await engine.service.confirmDraft(USER_ID.A, 'nao-existe', session.version, true);
    expect(forged).toBeNull();
    expect(forged).toEqual(missing);
    expect(world.sessions.some((row) => row.userId === USER_ID.B)).toBe(true);
    expect(world.reminders.some((row) => row.id === 'rem-B2')).toBe(true);
    expect(world.services.reminders.remove).toHaveBeenCalledTimes(1);
  });

  it('"marcar todos" marca só os não lidos de A; alerta de B continua não lido', async () => {
    const beforeB = snapshotNotifications('B');
    await send('A', 'marcar todos os alertas');
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(world.notifications.find((row) => row.id === 'not-A')?.isRead).toBe(true);
    expect(snapshotNotifications('B')).toEqual(beforeB);
    expect(world.services.notifications.markAsRead.mock.calls.every(([userId]: string[]) => userId === USER_ID.A)).toBe(true);
  });

  it('criar, editar e apagar lembrete da própria conta gravam só para o dono', async () => {
    const beforeB = snapshotReminders('B');
    await send('A', 'criar lembrete pagar internet');
    const created = await send('A', 'confirmar');
    expect(created.kind).toBe('DONE');
    expect(world.reminders.some((row) => row.userId === USER_ID.A && row.title === 'pagar internet')).toBe(true);

    await send('A', 'apagar lembrete pagar água');
    await send('A', '1');
    const deleted = await send('A', 'apagar');
    expect(deleted.kind).toBe('DONE');
    expect(world.reminders.some((row) => row.id === 'rem-A')).toBe(false);
    expect(snapshotReminders('B')).toEqual(beforeB);
  });

  it('feedback vira chamado de A com o e-mail de A; nada cai no de B', async () => {
    await send('A', 'reportar bug o extrato não abre direito');
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(world.supportRequests).toHaveLength(1);
    expect(world.supportRequests[0].userId).toBe(USER_ID.A);
    expect(world.supportRequests[0].emailSnapshot).toBe(`${USER_ID.A.toLowerCase()}@lumen.test`);
    expect(world.supportRequests[0].type).toBe('BUG_REPORT');
    expect(world.snapshot(USER_ID.B).supportRequests).toEqual([]);
  });

  it('"meu plano" consulta a conta de quem fala e não vaza nada', async () => {
    const reply = await send('A', 'meu plano');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toContain('Seu plano: Grátis.');
    for (const who of WHO) {
      for (const forbidden of forbiddenFor(who)) {
        expect(reply.text).not.toContain(forbidden);
      }
    }
    expect(world.calls.filter((call) => call.method === 'entitlements.getUsage').every((call) => call.userId === USER_ID.A)).toBe(true);
    expect((await send('A', 'mudar de plano')).text).toBe('Mudar de plano é pela tela: menu Conta > Assinatura.');
  });

  it('nenhum rascunho de aviso ou conta de A carrega segredo de B ou C', async () => {
    for (const phrase of ['meus lembretes', 'criar lembrete', 'editar lembrete Pagar água', 'marcar alerta Fatura', 'feedback', 'meu plano']) {
      await send('A', phrase);
    }
    for (const who of WHO) {
      for (const forbidden of forbiddenFor(who)) {
        for (const session of world.sessions.filter((row) => row.userId === USER_ID[who])) {
          expect(JSON.stringify(session.draft)).not.toContain(forbidden);
        }
      }
    }
  });
});

describe('14. lacunas no bot (12.4): insight, previsao, lancamentos, historico, retirada e cartao só da própria conta', () => {
  let world: World;
  let engine: Engine;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const send = (who: Who, text: string): Promise<ConversationReply> =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), text, receivedAt: new Date() });
  const sessionOf = (who: Who) => world.sessions.find((row) => row.userId === USER_ID[who]);

  it('insights: cada conta so ve a propria mensagem', async () => {
    for (const who of WHO) {
      const alheios = WHO.filter((other) => other !== who);
      const reply = await send(who, 'meus insights');
      expect(reply.text).toContain(SECRETS[who].insight);
      for (const other of alheios) {
        expect(reply.text).not.toContain(SECRETS[other].insight);
      }
    }
  });

  it('previsao: cada conta so ve o proprio saldo previsto', async () => {
    for (const who of WHO) {
      const alheios = WHO.filter((other) => other !== who);
      const reply = await send(who, 'minha previsao');
      expect(reply.kind).toBe('INFO');
      for (const other of alheios) {
        expect(reply.text).not.toContain(SECRETS[other].balance);
      }
    }
  });

  it('ultimos lancamentos: so os lancamentos do dono aparecem', async () => {
    for (const who of WHO) {
      world.transactions.push({
        id: `tx-${who}-desc`,
        userId: USER_ID[who],
        type: 'EXPENSE',
        amount: 11.11,
        description: `Segredo lancado ${who}`,
        date: new Date('2026-11-05T00:00:00.000Z'),
      });
    }
    for (const who of WHO) {
      const alheios = WHO.filter((other) => other !== who);
      const reply = await send(who, 'ultimos lancamentos');
      expect(reply.text).toContain(`Segredo lancado ${who}`);
      for (const other of alheios) {
        expect(reply.text).not.toContain(`Segredo lancado ${other}`);
      }
    }
  });

  it('historico: meta unica do dono devolve INFO sem sessao; nada de B aparece', async () => {
    world.transactions.push({
      id: 'tx-A-goal',
      userId: USER_ID.A,
      type: 'INCOME',
      amount: 100,
      description: 'Aporte Zeta',
      date: new Date('2026-11-10T00:00:00.000Z'),
      linkedGoalId: 'goal-A',
    });
    world.transactions.push({
      id: 'tx-B-goal',
      userId: USER_ID.B,
      type: 'INCOME',
      amount: 55,
      description: 'Aporte Beta',
      date: new Date('2026-11-10T00:00:00.000Z'),
      linkedGoalId: 'goal-B',
    });
    const info = await send('A', 'historico de aportes');
    expect(info.kind).toBe('INFO');
    expect(info.text).toContain(SECRETS.A.goal);
    expect(info.text).toContain('R$ 100,00');
    expect(info.text).not.toContain(SECRETS.B.goal);
    expect(info.text).not.toContain('55,00');
    expect(sessionOf('A')).toBeUndefined();
    expect(world.services.goals.listContributions).not.toHaveBeenCalledWith(USER_ID.A, 'goal-B');
  });

  it('historico com varias metas: lista numerada so com metas do dono; escolha fecha a sessao; id de B plantado re-pergunta', async () => {
    world.goals.push({ id: 'goal-A2', userId: USER_ID.A, title: 'Zeta Leste', status: 'ACTIVE', targetAmount: null, currentAmount: 10 });
    const alheios = WHO.filter((other) => other !== 'A');
    const ask = await send('A', 'historico de aportes');
    expect(ask.text).toContain(SECRETS.A.goal);
    expect(ask.text).toContain('Zeta Leste');
    for (const other of alheios) {
      expect(ask.text).not.toContain(SECRETS[other].goal);
    }
    const session = sessionOf('A');
    expect(session).toBeDefined();

    session!.draft.goalIds = ['goal-B'];
    const again = await send('A', '1');
    expect(again.text).not.toContain(SECRETS.B.goal);
    expect(again.text).toContain('indisponível');
    expect(sessionOf('A')).toBeDefined();
    expect(world.services.goals.listContributions).not.toHaveBeenCalledWith(USER_ID.A, 'goal-B');
  });

  it('retirar: A retira da propria meta com saldo de B intacto; id de B plantado nao grava', async () => {
    const beforeB = Number(world.goals.find((row) => row.id === 'goal-B')!.currentAmount);
    const beforeA = Number(world.goals.find((row) => row.id === 'goal-A')!.currentAmount);
    await send('A', 'retirar 50 da meta');
    const session = sessionOf('A');
    expect(session).toBeDefined();
    expect(JSON.stringify(session!.draft)).toContain(SECRETS.A.goal);
    await send('A', 'confirmar');
    expect(Number(world.goals.find((row) => row.id === 'goal-A')!.currentAmount)).toBeCloseTo(beforeA - 50, 2);
    expect(Number(world.goals.find((row) => row.id === 'goal-B')!.currentAmount)).toBe(beforeB);

    await send('A', 'retirar 1 da meta');
    const forged = sessionOf('A')!;
    forged.draft.goalId = 'goal-B';
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('ERROR');
    expect(world.goals.find((row) => row.id === 'goal-B')!.currentAmount).toBe(beforeB);
  });

  it('retirar acima do saldo: a guarda do servico passa como mensagem, nada muda', async () => {
    await send('A', 'retirar 999999 da meta');
    const before = Number(world.goals.find((row) => row.id === 'goal-A')!.currentAmount);
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('ERROR');
    expect(done.text).toContain('Saldo insuficiente');
    expect(Number(world.goals.find((row) => row.id === 'goal-A')!.currentAmount)).toBe(before);
  });

  it('cartao padrao: A nao promote nem ve cartao de B; id de B plantado nao grava', async () => {
    const beforeB = world.cards.filter((row) => row.userId === USER_ID.B).map((row) => `${row.id}:${row.isDefault}`);
    await send('A', 'definir cartao padrao');
    const session = sessionOf('A');
    expect(session).toBeDefined();
    expect(JSON.stringify(session!.draft)).not.toContain('Itaú');
    await send('A', 'confirmar');
    expect(world.cards.find((row) => row.id === 'cr-A-nubank')!.isDefault).toBe(true);
    expect(world.cards.filter((row) => row.userId === USER_ID.B).map((row) => `${row.id}:${row.isDefault}`)).toEqual(beforeB);

    await send('B', 'definir cartao padrao');
    const forged = sessionOf('B')!;
    expect(forged.draft.kind).toBe('CARD_PICK');
    forged.draft.cardIds = ['cr-A-nubank'];
    const pick = await send('B', '1');
    expect(JSON.stringify(pick)).not.toContain('Nubank');
  });

  it('arquivar: A arquiva so o proprio; o padrao nao arquiva (guarda do servico vira a mensagem)', async () => {
    await send('B', 'arquivar bradesco');
    const session = sessionOf('B');
    expect(session).toBeDefined();
    expect(session!.draft.cardName).toBe('Bradesco');
    const done = await send('B', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(world.cards.find((row) => row.id === 'cr-B-bradesco')!.archivedAt).not.toBeNull();

    await send('A', 'arquivar nubank');
    const defaultDraft = sessionOf('A')!;
    const refused = await send('A', 'confirmar');
    expect(refused.kind).toBe('ERROR');
    expect(refused.text).toContain('Promova outro cartao');
    expect(world.cards.find((row) => row.id === 'cr-A-nubank')!.archivedAt).toBeNull();
    expect(defaultDraft).toBeDefined();
  });
});

describe('15. preferencias do menu (12.5): a ordem segue o uso do proprio dono', () => {
  let world: World;
  let engine: Engine;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    world = seedWorld();
    engine = buildEngine(world, true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const click = (who: Who, nodeId: string) =>
    engine.service.handleMenuAction({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), nodeId, receivedAt: new Date() });
  const say = (who: Who, text: string) =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: 'APP', messageId: randomUUID(), text, receivedAt: new Date() });

  it('A usa financas muito e ve a area em cima; B e C continuam na ordem da arvore', async () => {
    await click('A', 'financas');
    await click('A', 'financas');
    for (const who of WHO) {
      const raiz = await click(who, 'menu');
      const ordem = raiz.menu?.options.map((option) => option.id);
      if (who === 'A') {
        expect(ordem?.[0]).toBe('financas');
      } else {
        expect(ordem).toEqual(['inicio', 'financas', 'cartao', 'metas', 'tarefas', 'avisos', 'conta', 'ajuda', 'tutorial']);
      }
    }
  });

  it('a consulta de contagem sai SEMPRE filtrada pelo dono (nenhuma chave sem userId)', async () => {
    await say('A', 'ultimos lancamentos');
    await click('B', 'financas');
    const groupBy = world.prisma.conversationEvent.groupBy as jest.Mock;
    expect(groupBy).toHaveBeenCalled();
    for (const call of groupBy.mock.calls as Array<[{ where: { userId?: string } }]>) {
      expect(typeof call[0].where.userId).toBe('string');
    }
    // Numa conta que nunca usou nada, a contagem de B devolve a ordem da arvore.
    const financasB = await click('B', 'financas');
    expect(financasB.menu?.options[0].id).toBe('financas.despesa');
  });

  it('o uso de A nao troca a ordem do menu de B nem por folha nem por instrucao', async () => {
    await say('A', 'ultimos lancamentos');
    await click('A', 'financas.ultimos');
    await click('A', 'conta.mudar');
    const financasA = await click('A', 'financas');
    const financasB = await click('B', 'financas');
    expect(financasA.menu?.options[0].id).toBe('financas.ultimos');
    expect(financasB.menu?.options[0].id).toBe('financas.despesa');
    const contaA = await click('A', 'conta');
    expect(contaA.menu?.options[0].id).toBe('conta.mudar');
    const contaB = await click('B', 'conta');
    expect(contaB.menu?.options[0].id).toBe('conta.plano');
  });
});
