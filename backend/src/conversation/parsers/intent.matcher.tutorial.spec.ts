import { matchIntent } from './intent.matcher';

/** Frases do tutorial (contrato 12.10, D2): set exato + a forma numerada, sem engolir vizinhos. */
describe('Matcher: tutorial (12.10)', () => {
  it.each(['tutorial', '/tutorial', 'tour', 'me ensina', 'me ensina a usar o bot', 'como funciona', 'como uso o bot'])(
    '"%s" vira tutorial sem passo',
    (text) => {
      expect(matchIntent(text)).toEqual({ intent: 'tutorial' });
    },
  );

  it('aceita maiuscula, pontuacao no fim e o acento de "ensina"', () => {
    expect(matchIntent('Tutorial!')).toEqual({ intent: 'tutorial' });
    expect(matchIntent('  ME ENSINA  ')).toEqual({ intent: 'tutorial' });
  });

  it.each(['1', '2', '3', '4', '5', '6', '7', '8'])('"tutorial %s" vira tutorial com o passo no body', (step) => {
    expect(matchIntent(`tutorial ${step}`)).toEqual({ intent: 'tutorial', body: step });
  });

  it.each(['tutorial 9', 'tutorial 0', 'tutorial 10', 'tutorial do nubank', 'como funciona o cartao?', 'me ensina a lancar despesas', 'quero um tour'])
    ('"%s" nao e tutorial', (text) => {
      expect(matchIntent(text)?.intent).not.toBe('tutorial');
    });

  it('o atalho interno de navegacao nao e frase digitavel', () => {
    expect(matchIntent('__tutorial_goto:tutorial.2')).toBeNull();
  });
});
