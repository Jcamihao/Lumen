import { ConversationChannel } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ConversationReply } from './conversation.types';
import { Engine, T0, USER_ID, Who, World, buildEngine, seedWorld } from './isolation.fixture';

/**
 * Preferencias por usuario (contrato 12.5): o menu abre com as opcoes mais usadas primeiro,
 * contado nos eventos que ja existem (menu.usage). Mundo e fakes da isolamento; aqui o foco e
 * a ordem que sai no menuText/menu view, nao o vazamento (describe 15 cuida disso).
 */
describe('preferencias no menu (12.5)', () => {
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

  it('sem uso nenhum: identico a arvore (regua do menu de sempre)', async () => {
    const raiz = await click('A', 'menu');
    expect(raiz.menu?.options.map((option) => option.id)).toEqual(['inicio', 'financas', 'cartao', 'metas', 'tarefas', 'avisos', 'conta', 'ajuda', 'tutorial']);
    const financas = await click('A', 'financas');
    expect(financas.menu?.options[0].id).toBe('financas.despesa');
  });

  it('abrir uma area duas vezes sobe ela na raiz; empate mantem a arvore', async () => {
    await click('A', 'financas');
    await click('A', 'financas');
    const raiz = await click('A', 'menu');
    expect(raiz.menu?.options[0].id).toBe('financas');
    // O resto continua em ordem de arvore (todos zerados).
    expect(raiz.menu?.options.slice(1).map((option) => option.id)).toEqual(['inicio', 'cartao', 'metas', 'tarefas', 'avisos', 'conta', 'ajuda', 'tutorial']);
    expect(raiz.text).toContain('1. 💰 Finanças');
  });

  it('usar por TEXTO uma folha sobe ela na area (contagem shared com o botao)', async () => {
    await say('A', 'ultimos lancamentos');
    await say('A', 'ultimos lancamentos');
    await say('A', 'ultimos lancamentos');
    const financas = await click('A', 'financas');
    expect(financas.menu?.options[0].id).toBe('financas.ultimos');
    expect(financas.text).toContain('1. 🧾 Últimos lançamentos');
  });

  it('usar uma folha por BOTAO sobe igual (o evento e o da acao, nao menu_nav)', async () => {
    await click('A', 'financas.ultimos');
    const financas = await click('A', 'financas');
    expect(financas.menu?.options[0].id).toBe('financas.ultimos');
  });

  it('contagem por INTENCAO: usar o saldo pelo texto sobe o botao "Saldo" no Início', async () => {
    await say('A', 'como está o meu saldo?');
    await say('A', 'saldo');
    const inicio = await click('A', 'inicio');
    expect(inicio.menu?.options[0].id).toBe('inicio.saldo');
  });

  it('menu com folha de instrucao: abrir a instrucao sobe a opcao (evento menu_nav dela)', async () => {
    const alvo = 'conta.mudar';
    await click('A', 'conta.mudar');
    const conta = await click('A', 'conta');
    expect(conta.menu?.options[0].id).toBe(alvo);
  });

  it('erro na contagem: menu sai na ordem da arvore, sem erro para o usuario', async () => {
    await say('A', 'ultimos lancamentos');
    const groupBy = world.prisma.conversationEvent.groupBy as jest.Mock;
    groupBy.mockRejectedValueOnce(new Error('banco caiu'));
    const financas = await click('A', 'financas');
    expect(financas.kind).toBe('MENU');
    expect(financas.menu?.options[0].id).toBe('financas.despesa');
    groupBy.mockRejectedValue(undefined);
  });

  it('a contagem olha so o no aberto (raiz nao puxa chave de folha de area nenhuma)', async () => {
    await click('A', 'menu');
    const calls = (world.prisma.conversationEvent.groupBy as jest.Mock).mock.calls as Array<[{ where: Record<string, unknown> }]>;
    const where = calls.at(-1)![0].where as { userId: string; intent: { in: string[] } };
    expect(where.userId).toBe(USER_ID.A);
    expect(where.intent.in).toContain('menu_nav:financas');
    expect(where.intent.in.some((key) => key === 'recent_transactions')).toBe(false);
  });
});
