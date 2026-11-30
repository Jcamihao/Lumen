import { normalizeSelahReply } from './selah-reply';

const run = (payload: Record<string, unknown>) => normalizeSelahReply(payload as any);
const RTL_MARK = String.fromCharCode(0x202e);

const full = {
  answer: '  Seu saldo caiu 12%.  ',
  highlights: [' Gasto com lazer ', 'Conta de luz', '', 'Assinaturas', 'Mercado', 'Transporte', 'Viagem', 'Excedente'],
  suggestedActions: ['Revisar assinaturas'],
  reasoning: ['a', 'b', 'c', 'd', 'e'],
  evidence: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'],
  followUpPrompt: '  Quer ver o mês?  ',
  confidenceReason: ' Dados de 3 meses ',
  provider: ' Selah Cloud ',
  focusArea: 'Lazer',
  confidence: ' HIGH ',
  disclaimer: 'Estimativa.',
  generatedAt: '2026-11-15T12:00:00.000Z',
  model: ' selah-2 ',
};

describe('normalizeSelahReply (caracterização)', () => {
  it('payload completo: sanitiza e devolve o formato da resposta (snapshot)', () => {
    expect(run(full)).toMatchSnapshot();
  });

  it('corta listas nos limites: highlights 6, reasoning 4, evidence 5; vazios somem antes do corte', () => {
    const reply = run(full)!;

    expect(reply.highlights).toEqual(['Gasto com lazer', 'Conta de luz', 'Assinaturas', 'Mercado', 'Transporte', 'Viagem']);
    expect(reply.explainability.reasoning).toEqual(['a', 'b', 'c', 'd']);
    expect(reply.explainability.evidence).toEqual(['e1', 'e2', 'e3', 'e4', 'e5']);
  });

  it('answer vazio, só espaços, não-texto ou ausente = null (sem resposta da IA)', () => {
    expect(run({ answer: '' })).toBeNull();
    expect(run({ answer: '   \n\t ' })).toBeNull();
    expect(run({ answer: 42 })).toBeNull();
    expect(run({})).toBeNull();
  });

  it('campos faltando recebem os padrões; generatedAt vazio usa o relógio atual', () => {
    jest.useFakeTimers({ now: new Date('2026-11-15T12:00:00.000Z') });
    try {
      const reply = run({ answer: 'Oi' })!;

      expect(reply).toMatchObject({
        answer: 'Oi',
        highlights: [],
        suggestedActions: [],
        provider: 'SelahIA',
        focusArea: 'Visao geral',
        confidence: 'medium',
        disclaimer: null,
        generatedAt: '2026-11-15T12:00:00.000Z',
        model: undefined,
        source: 'selah_ia',
      });
      expect(reply.continuity.followUpPrompt).toBeNull();
      expect(reply.explainability).toEqual({ reasoning: [], evidence: [], confidenceReason: '' });
      expect(run({ answer: 'Oi', generatedAt: '  ' })!.generatedAt).toBe('2026-11-15T12:00:00.000Z');
    } finally {
      jest.useRealTimers();
    }
  });

  it('confiança fora de low/high/medium vira medium; caixa e espaços são aceitos', () => {
    expect(run({ answer: 'x', confidence: 'certeza total' })!.confidence).toBe('medium');
    expect(run({ answer: 'x', confidence: ' Low ' })!.confidence).toBe('low');
  });

  it('textos em branco caem no padrão; resposta longa não é cortada', () => {
    const long = 'resposta longa '.repeat(400).trim();

    const reply = run({
      answer: long,
      provider: '  ',
      focusArea: '',
      disclaimer: '   ',
      followUpPrompt: '  ',
    })!;

    expect(reply.answer).toBe(long);
    expect(reply.provider).toBe('SelahIA');
    expect(reply.focusArea).toBe('Visao geral');
    expect(reply.disclaimer).toBeNull();
    expect(reply.continuity.followUpPrompt).toBeNull();
  });

  it('listas: não-array vira []; itens viram texto e vazios/falsy somem', () => {
    const reply = run({
      answer: 'x',
      highlights: 'um texto',
      suggestedActions: [1, null, '', '  ', { a: 1 }, true, 0],
    })!;

    expect(reply.highlights).toEqual([]);
    expect(reply.suggestedActions).toEqual(['1', '[object Object]', 'true']);
  });

  it('caracteres estranhos passam intactos; só as pontas são aparadas', () => {
    const answer = `  Ótimo! 🎉 "aspas" ${RTL_MARK}abc\n\tlinha  `;

    expect(run({ answer })!.answer).toBe(answer.trim());
  });
});
