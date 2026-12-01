import { randomUUID } from 'crypto';
import { ConversationReply } from './conversation.types';
import { Engine, SECRETS, T0, USER_ID, World, Who, buildEngine, seedWorld } from './isolation.fixture';

/**
 * Motor de conversa nas lacunas (contrato 12.4): as quatro leituras novas, a retirada espelhando o
 * aporte e os dois rascunhos de cartão (padrão e arquivar) com previa + confirmar. Mundo e fakes da
 * isolacao (isolation.fixture); aqui o foco e o texto e a maquina, nao o vazamento.
 */
describe('lacunas no bot (12.4): leituras, retirada e cartao', () => {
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

  it('"meus insights" lista com o rotulo de severidade', async () => {
    world.insights.push({ id: 'ins-A-crit', userId: USER_ID.A, message: 'Cartão estourado Zeta', severity: 'CRITICAL', createdAt: new Date('2026-11-13T09:00:00.000Z') });
    const reply = await send('A', 'meus insights');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toContain('O que o Lumen andou vendo:');
    expect(reply.text).toContain('- Cartão estourado Zeta · crítico');
    expect(reply.text).toContain('- Segredo visto Zeta · atenção');
  });

  it('"minha previsao" mostra saldo, dia e rotulo de risco', async () => {
    const reply = await send('A', 'minha previsao');
    expect(reply.kind).toBe('INFO');
    expect(reply.text).toBe('Sua previsão: saldo de R$ 1234,56 em 30/11 — janela tranquila.');
  });

  it('"ultimos lancamentos" enumera e soma o que passou da decima linha', async () => {
    for (let index = 0; index < 11; index += 1) {
      world.transactions.push({
        id: `tx-A-many-${index}`,
        userId: USER_ID.A,
        type: 'EXPENSE',
        amount: 10 + index,
        description: `Compra ${index}`,
        date: new Date(`2026-11-0${Math.min(index % 9, 9) + 1}T00:00:00.000Z`) ?? new Date('2026-11-05T00:00:00.000Z'),
      });
    }
    const reply = await send('A', 'ultimos lancamentos');
    expect(reply.text).toContain('Últimos lançamentos:');
    expect(reply.text).toContain('Compra');
    expect(reply.text).toContain('+3 outros');
  });

  it('sem lancamentos: resposta vazia', async () => {
    for (let index = world.transactions.length - 1; index >= 0; index -= 1) {
      if (world.transactions[index].userId === USER_ID.C) world.transactions.splice(index, 1);
    }
    const reply = await send('C', 'ultimos lancamentos');
    expect(reply.text).toBe('Nenhum lançamento ainda.');
  });

  it('historico: duas metas perguntam com lista numerada; numero devolve o historico e fecha', async () => {
    world.goals.push({ id: 'goal-A2', userId: USER_ID.A, title: 'Zeta Leste', status: 'ACTIVE', targetAmount: null, currentAmount: 10 });
    world.transactions.push({
      id: 'tx-A-goal',
      userId: USER_ID.A,
      type: 'INCOME',
      amount: 100,
      description: 'Aporte Zeta',
      date: new Date('2026-11-10T00:00:00.000Z'),
      linkedGoalId: 'goal-A2',
    });
    const ask = await send('A', 'historico de aportes');
    expect(ask.text).toContain('De qual meta? Responda com o número:');
    expect(ask.text).toContain('1. Viagem Zeta');
    expect(ask.text).toContain('2. Zeta Leste');
    const info = await send('A', '2');
    expect(info.kind).toBe('INFO');
    expect(info.text).toContain('Aportes da meta "Zeta Leste":');
    expect(info.text).toContain('- 10/11 · R$ 100,00 · você');
    expect(sessionOf('A')).toBeUndefined();
  });

  it('historico: texto na escolha vira busca nova; um acerto fecha com INFO, nenhum acerta e recusa', async () => {
    world.goals.push({ id: 'goal-A2', userId: USER_ID.A, title: 'Zeta Leste', status: 'ACTIVE', targetAmount: null, currentAmount: 10 });
    await send('A', 'historico de aportes');
    expect(sessionOf('A')).toBeDefined();
    const info = await send('A', 'zeta leste');
    expect(info.kind).toBe('INFO');
    expect(info.text).toContain('Aportes da meta "Zeta Leste":');
    expect(info.text).toContain('Nenhum aporte nessa meta ainda.');

    await send('A', 'historico da meta');
    const refused = await send('A', 'nada a ver');
    expect(refused.kind).toBe('ERROR');
    expect(refused.text).toBe('Não achei meta com isso.');
    expect(sessionOf('A')).toBeDefined();
  });

  it('historico de meta concluida funciona (busca em todas as metas)', async () => {
    world.goals.push({ id: 'goal-A-done', userId: USER_ID.A, title: 'Zeta Concluida', status: 'ACHIEVED', targetAmount: 100, currentAmount: 100 });
    const info = await send('A', 'historico da meta zeta concluida');
    expect(info.kind).toBe('INFO');
    expect(info.text).toContain('Aportes da meta "Zeta Concluida":');
  });

  it('retirar com tudo na frase: previa mostra valor e saldo, confirmar aplica', async () => {
    const preview = await send('A', 'retirar 20 da meta viagem zeta');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('Retirar da meta: R$ 20,00 de "Viagem Zeta"');
    expect(preview.text).toContain('Responda confirmar para retirar ou cancelar.');
    const before = Number(world.goals.find((row) => row.id === 'goal-A')!.currentAmount);
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toContain(`Retirados R$ 20,00 da meta "Viagem Zeta".`);
    expect(Number(world.goals.find((row) => row.id === 'goal-A')!.currentAmount)).toBeCloseTo(before - 20, 2);
  });

  it('retirar sem valor pergunta uma vez; o valor vira previa', async () => {
    const ask = await send('A', 'retirar da meta viagem zeta');
    expect(ask.text).toContain('Quanto quer retirar?');
    const preview = await send('A', '35');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('R$ 35,00');
    expect(sessionOf('A')!.state).toBe('AWAITING_CONFIRMATION');
  });

  it('retirar de meta que nao existe: recusa com a lista das ativas', async () => {
    const reply = await send('A', 'retirar 20 da meta submarino');
    expect(reply.kind).toBe('ERROR');
    expect(reply.text).toContain('Não achei uma meta ativa com esse nome.');
    expect(reply.text).toContain('Viagem Zeta');
  });

  it('retirar sem metas ativas: o caminho do aporte (sem vagas)', async () => {
    for (const row of world.goals) row.status = 'ARCHIVED';
    const reply = await send('A', 'retirar 20 da meta viagem zeta');
    expect(reply.kind).toBe('ERROR');
    expect(reply.text).toContain('Você não tem metas ativas.');
  });

  it('definir padrao com nome unico: previa e confirmar aplicam', async () => {
    const preview = await send('A', 'definir nubank como cartao padrao');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('Definir "Nubank" como cartão padrão.');
    const done = await send('A', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toBe('Cartão "Nubank" definido como padrão.');
    expect(world.cards.find((row) => row.id === 'cr-A-nubank')!.isDefault).toBe(true);
  });

  it('definir padrao sem nome, dois cartoes: escolha numerada vira previa no lugar', async () => {
    const ask = await send('B', 'definir cartao padrao');
    expect(ask.text).toContain('Qual cartão? Responda com o número:');
    expect(ask.text).toContain('Itaú (padrão)');
    const preview = await send('B', '2');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('Definir "Bradesco" como cartão padrão.');
    const done = await send('B', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(world.cards.find((row) => row.id === 'cr-B-bradesco')!.isDefault).toBe(true);
    expect(world.cards.find((row) => row.id === 'cr-B-itau')!.isDefault).toBe(false);
  });

  it('arquivar: previa avisa que nada e apagado e que o bot nao desarquiva', async () => {
    const preview = await send('B', 'arquivar bradesco');
    expect(preview.kind).toBe('CONFIRM_DRAFT');
    expect(preview.text).toContain('Arquivar o cartão "Bradesco".');
    expect(preview.text).toContain('O cartão sai da lista, mas nada é apagado. O bot não desarquiva — para desfazer, use a tela.');
    const done = await send('B', 'confirmar');
    expect(done.kind).toBe('DONE');
    expect(done.text).toContain('Cartão "Bradesco" arquivado.');
    expect(world.cards.find((row) => row.id === 'cr-B-bradesco')!.archivedAt).not.toBeNull();
  });

  it('arquivar termo que nao casa: recusa com a lista dos ativos', async () => {
    const reply = await send('B', 'arquivar amex');
    expect(reply.kind).toBe('ERROR');
    expect(reply.text).toContain('Não achei cartão com "amex"');
    expect(reply.text).toContain('Itaú');
    expect(world.sessions.filter((row) => row.userId === USER_ID.B)).toHaveLength(0);
  });

  it('sem cartao nenhum: a resposta curta de sempre', async () => {
    for (let index = world.cards.length - 1; index >= 0; index -= 1) {
      if (world.cards[index].userId === USER_ID.C) world.cards.splice(index, 1);
    }
    const reply = await send('C', 'arquivar cartao');
    expect(reply.kind).toBe('ERROR');
    const reply2 = await send('C', 'definir cartao padrao');
    expect(reply2.kind).toBe('ERROR');
  });

  it('cancelar descarta o rascunho de arquivar sem gravar', async () => {
    await send('B', 'arquivar bradesco');
    expect(sessionOf('B')).toBeDefined();
    const cancelled = await send('B', 'cancelar');
    expect(cancelled.kind).toBe('CANCELLED');
    expect(world.cards.find((row) => row.id === 'cr-B-bradesco')!.archivedAt).toBeNull();
  });

  it(`nenhuma leitura das lacunas rouba segredo alheio (${SECRETS.A.goal} segue no nome da meta)`, async () => {
    for (const text of ['meus insights', 'minha previsao', 'ultimos lancamentos', 'historico de aportes']) {
      const reply = await send('B', text);
      expect(reply.text).not.toContain(SECRETS.A.insight);
      expect(reply.text).not.toContain(SECRETS.A.goal);
    }
  });
});
