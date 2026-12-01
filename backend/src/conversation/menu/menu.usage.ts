import { matchIntent } from '../parsers/intent.matcher';
import { MenuNode } from './menu.types';

/**
 * Preferencias por usuario (12.5): que usa mais uma opcao do menu ve ela mais em cima.
 * A contagem vem do ConversationEvent que JA existe (decisao D1 — nada novo armazenado, so
 * etiquetas de intencao, nunca texto). Cada opcao tem UMA chave de uso:
 *  - grupo (tem filhos) e folha de instrucao: o evento de abrir, `menu_nav:<id>`;
 *  - folha de frase: a intencao que o matcher tira da frase da folha — assim vale o uso por
 *    botao e o uso digitado, que gravam o mesmo evento.
 * Frase que nao casa intencao ganha chave `unused:<id>` (inexistente em evento => ordem da arvore).
 */
export function usageKeyOf(node: MenuNode): string {
  if (node.children || node.action?.type === 'instruction') {
    return `menu_nav:${node.id}`;
  }
  if (node.action?.type === 'phrase') {
    return matchIntent(node.action.phrase)?.intent ?? `unused:${node.id}`;
  }
  return `unused:${node.id}`;
}

/** Chaves dos filhos diretos de um no (o conjunto que o groupBy do motor busca). */
export function usageKeysOf(node: MenuNode): string[] {
  return [...new Set((node.children ?? []).map(usageKeyOf))];
}

/**
 * Ordem de renderizacao (D3): contagem descendente, empate = ordem da arvore (estavel).
 * Sem contagem nenhuma o resultado e a arvore pura — o padrao nunca muda (D4).
 */
export function orderForRender(children: MenuNode[], counts?: ReadonlyMap<string, number>): MenuNode[] {
  if (!counts || counts.size === 0) return children;
  return children
    .map((child, index) => ({ child, index, count: counts.get(usageKeyOf(child)) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map((ranked) => ranked.child);
}
