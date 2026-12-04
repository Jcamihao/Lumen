import { randomUUID } from 'crypto';
import { ConversationChannel, ConversationOutcome } from '@prisma/client';
import { ConversationReply } from './conversation.types';
import { Engine, T0, USER_ID, Who, World, buildEngine, expectNoLeakFor, seedWorld } from './isolation.fixture';

/** Tutorial do bot (12.10, contrato 2026-12-01): convite, passos, botoes e porta com rascunho aberto. */
describe('tutorial do bot (12.10)', () => {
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
    engine.service.handleMenuAction({ userId: USER_ID[who], channel: ConversationChannel.APP, messageId: randomUUID(), nodeId, receivedAt: new Date() });
  const say = (who: Who, text: string): Promise<ConversationReply> =>
    engine.service.handleMessage({ userId: USER_ID[who], channel: ConversationChannel.APP, messageId: randomUUID(), text, receivedAt: new Date() });
  const lastEventOf = (who: Who) => world.events.filter((row) => row.userId === USER_ID[who]).at(-1);

  describe('abertura', () => {
    it('"tutorial" abre o convite com comecar + os 8 passos e registra o evento tutorial', async () => {
      const reply = await say('A', 'tutorial');

      expect(reply).toMatchObject({ kind: 'MENU', state: 'IDLE', menu: { nodeId: 'tutorial', backId: 'menu', topId: 'menu' } });
      expect(reply.menu?.options.map((option) => option.id)).toEqual(['tutorial.start', 'tutorial.1', 'tutorial.2', 'tutorial.3', 'tutorial.4', 'tutorial.5', 'tutorial.6', 'tutorial.7', 'tutorial.8']);
      expect(reply.text).toContain('Um tour rápido');
      expect(lastEventOf('A')).toMatchObject({ intent: 'tutorial', outcome: ConversationOutcome.RECOGNIZED });
      expectNoLeakFor('A', reply.text);
    });

    it.each(['tour', 'me ensina', 'como funciona'])('"%s" abre o mesmo convite', async (text) => {
      expect((await say('A', text)).menu?.nodeId).toBe('tutorial');
    });

    it('clicar a folha 🎓 Tutorial do menu inicial abre o convite (evento da acao)', async () => {
      const reply = await click('A', 'tutorial');

      expect(reply).toMatchObject({ kind: 'MENU', menu: { nodeId: 'tutorial' } });
      expect(lastEventOf('A')).toMatchObject({ intent: 'tutorial', outcome: ConversationOutcome.RECOGNIZED });
    });

    it('"tutorial 3" abre o passo direto; "tutorial 9" nao e tutorial', async () => {
      const step = await say('A', 'tutorial 3');

      expect(step).toMatchObject({ kind: 'MENU', menu: { nodeId: 'tutorial.3' } });
      expect(step.text).toContain('3/8');
      expect(lastEventOf('A')).toMatchObject({ intent: 'tutorial' });

      expect((await say('B', 'tutorial 9')).kind).not.toBe('MENU');
    });
  });

  describe('navegacao pelos botoes', () => {
    it('Comecar abre o passo 1; cada clique de passo registra menu_nav do no', async () => {
      const first = await click('A', 'tutorial.start');

      expect(first).toMatchObject({ kind: 'MENU', menu: { nodeId: 'tutorial.1', backId: 'menu', topId: 'menu' } });
      expect(first.text).toContain('1/8 · Falar do seu jeito');
      expect(first.text).toContain('gastei 20 no mercado');
      expect(lastEventOf('A')).toMatchObject({ intent: 'menu_nav:tutorial.1' });
    });

    it('➡️ Continuar avanca e ⏮️ Voltar retorna, sem estado no servidor', async () => {
      expect((await click('A', 'tutorial.2.next')).menu?.nodeId).toBe('tutorial.3');
      expect((await click('A', 'tutorial.3.back')).menu?.nodeId).toBe('tutorial.2');
    });

    it('passo 1 nao tem Voltar; ultimo passo encerra com instrucao e dica do menu', async () => {
      const second = await click('A', 'tutorial.2');
      expect(second.menu?.options.map((option) => option.id)).toEqual(['tutorial.2.back', 'tutorial.2.next']);

      const done = await click('A', 'tutorial.done');

      expect(done.kind).toBe('HELP');
      expect(done.text).toContain('Tour encerrado');
      expect(done.text).toContain('Dica: da próxima vez, é só dizer: menu');
      expect(lastEventOf('A')).toMatchObject({ intent: 'menu_nav:tutorial.done' });
      expect(world.sessions).toHaveLength(0);
    });

    it('id de passo inexistente cai no menu inicial, sem erro e sem gravar', async () => {
      const reply = await click('A', 'tutorial.9');

      expect(reply).toMatchObject({ kind: 'MENU', menu: { nodeId: 'menu' } });
      expectNoLeakFor('A', reply.text);
    });
  });

  describe('porta com rascunho aberto', () => {
    it('"tutorial" no meio de um lancamento nao cancela: INFO e rascunho segue', async () => {
      await say('A', '50 mercado');
      const before = world.sessions.map((row) => row.id);

      const reply = await say('A', 'tutorial');

      expect(reply.kind).toBe('INFO');
      expect(reply.text).toContain('cancelar');
      expect(world.sessions.map((row) => row.id)).toEqual(before);
      expect(lastEventOf('A')).toMatchObject({ intent: 'tutorial' });

      expect((await say('A', 'confirmar')).kind).toBe('DONE');
    });

    it('navegar no tutorial com rascunho aberto nao apaga o rascunho', async () => {
      await say('A', '50 mercado');
      const before = world.sessions.map((row) => row.id);

      const reply = await click('A', 'tutorial.3');

      expect(reply).toMatchObject({ kind: 'MENU', state: 'AWAITING_CONFIRMATION', menu: { nodeId: 'tutorial.3' } });
      expect(world.sessions.map((row) => row.id)).toEqual(before);
    });
  });

  describe('ajuda e isolamento', () => {
    it('"ajuda" apresenta o tutorial', async () => {
      const reply = await say('A', 'ajuda');

      expect(reply.kind).toBe('HELP');
      expect(reply.text).toContain('🎓 Tutorial');
      expect(reply.text).toContain('"tutorial"');
    });

    it('o tour de B nao vira nada na conta de A', async () => {
      await say('B', 'tutorial');
      await click('B', 'tutorial.5');

      expectNoLeakFor('A', (await click('A', 'menu')).text);
      expect(world.events.filter((row) => row.userId === USER_ID.A).every((row) => !String(row.intent).startsWith('menu_nav:tutorial'))).toBe(true);
    });
  });
});
