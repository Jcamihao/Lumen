import { usageKeyOf, usageKeysOf, orderForRender } from './menu.usage';
import { MenuNode } from './menu.types';

/** Chave de uso e ordenacao das preferencias (contrato 12.5). */
describe('menu.usage (12.5)', () => {
  const grupo: MenuNode = { id: 'g', title: 'G', children: [{ id: 'g.a', title: 'A', action: { type: 'phrase', phrase: 'saldo' } }] };
  const folhaFrase: MenuNode = { id: 'f', title: 'F', action: { type: 'phrase', phrase: 'ultimos lancamentos' } };
  const folhaInstrucao: MenuNode = { id: 'i', title: 'I', action: { type: 'instruction', text: 'Abra a tela.' } };
  const folhaSemAcao: MenuNode = { id: 's', title: 'S' };

  it('grupo conta a abertura (menu_nav:<id>)', () => {
    expect(usageKeyOf(grupo)).toBe('menu_nav:g');
  });

  it('folha de instrucao conta a abertura dela (e o que o motor grava)', () => {
    expect(usageKeyOf(folhaInstrucao)).toBe('menu_nav:i');
  });

  it('folha de frase conta a intencao que o matcher tira da frase (uso digitado vale igual)', () => {
    expect(usageKeyOf(folhaFrase)).toBe('recent_transactions');
  });

  it('folha sem acao ou frase que nao casa ganha chave inexistente (ordem da arvore para sempre)', () => {
    expect(usageKeyOf(folhaSemAcao)).toBe('unused:s');
    expect(usageKeyOf({ id: 'x', title: 'X', action: { type: 'phrase', phrase: 'blá blá blá' } })).toBe('unused:x');
  });

  it('usageKeysOf lista os filhos diretos sem repetir chave', () => {
    const node: MenuNode = { id: 'p', title: 'P', children: [folhaFrase, { ...folhaFrase, id: 'f2' }, grupo] };
    expect(usageKeysOf(node)).toEqual(['recent_transactions', 'menu_nav:g']);
    expect(usageKeysOf(folhaFrase)).toEqual([]);
  });

  describe('orderForRender', () => {
    const a: MenuNode = { id: 'a', title: 'A', action: { type: 'phrase', phrase: 'ultimos lancamentos' } };
    const b: MenuNode = { id: 'b', title: 'B', action: { type: 'phrase', phrase: 'meus insights' } };
    const c: MenuNode = { id: 'c', title: 'C', children: [] };

    it('sem contagem (ou mapa vazio) devolve a arvore pura', () => {
      expect(orderForRender([a, b, c])).toEqual([a, b, c]);
      expect(orderForRender([a, b, c], new Map())).toEqual([a, b, c]);
    });

    it('contagem maior sobe; quem nao tem conta fica atras em ordem de arvore', () => {
      const counts = new Map<string, number>([['menu_nav:c', 5], ['insights', 2]]);
      expect(orderForRender([a, b, c], counts).map((node) => node.id)).toEqual(['c', 'b', 'a']);
    });

    it('empate mantem a ordem da arvore (estavel)', () => {
      const counts = new Map<string, number>([['insights', 3], ['recent_transactions', 3]]);
      expect(orderForRender([a, b, c], counts).map((node) => node.id)).toEqual(['a', 'b', 'c']);
    });

    it('nao muta a lista de quem chama', () => {
      const children = [a, b, c];
      orderForRender(children, new Map([['menu_nav:c', 9]]));
      expect(children.map((node) => node.id)).toEqual(['a', 'b', 'c']);
    });
  });
});
