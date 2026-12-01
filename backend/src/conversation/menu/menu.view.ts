import { MENU_ROOT_ID } from './menu.tree';
import { parentOf } from './menu.tree.queries';
import { orderForRender } from './menu.usage';
import { MenuNode, MenuView } from './menu.types';

export const MENU_REPLIES = {
  nothingToCancel: 'Nada para cancelar.',
  navigationHint: 'Digite a frase entre aspas. "voltar" sobe um nível; "menu" volta ao início.',
};

function guideOf(child: MenuNode): string {
  return child.guide ? `${child.title}: ${child.guide}` : child.title;
}

/** Titulo do menu; so a raiz leva a saudacao ("Bom dia! Lumen · ..."). */
function titleLine(node: MenuNode, greeting?: string): string {
  return greeting && node.id === MENU_ROOT_ID ? `${greeting}! ${node.title}` : node.title;
}

/** Titulo e frase de abertura do grupo (quando tem). */
function openingLines(node: MenuNode, greeting?: string): string[] {
  return node.intro ? [titleLine(node, greeting), node.intro] : [titleLine(node, greeting)];
}

/** Cabecalho com botoes: abertura e uma linha de guia por opcao (12.5: ordem por uso, empate = arvore). */
function menuHeader(node: MenuNode, greeting?: string, counts?: ReadonlyMap<string, number>): string {
  return [...openingLines(node, greeting), ...orderForRender(node.children ?? [], counts).map(guideOf)].join('\n');
}

/** Forma do menu para o canal: opcoes, e Voltar/Menu quando nao e a raiz. */
export function menuViewOf(node: MenuNode, greeting?: string, counts?: ReadonlyMap<string, number>): MenuView {
  const isRoot = node.id === MENU_ROOT_ID;
  const parentId = parentOf(node.id);
  return {
    nodeId: node.id,
    title: menuHeader(node, greeting, counts),
    options: orderForRender(node.children ?? [], counts).map((child) => ({ id: child.id, label: child.title })),
    ...(isRoot ? {} : { backId: parentId ?? MENU_ROOT_ID, topId: MENU_ROOT_ID }),
  };
}

/** Texto do menu para canal sem botao: lista numerada com o guia, e a frase para digitar nas folhas. */
export function menuText(node: MenuNode, greeting?: string, counts?: ReadonlyMap<string, number>): string {
  const lines = orderForRender(node.children ?? [], counts).map((child, index) => {
    const hint = child.example && !child.children ? ` — "${child.example}"` : '';
    return `${index + 1}. ${guideOf(child)}${hint}`;
  });
  return [...openingLines(node, greeting), ...lines, MENU_REPLIES.navigationHint].join('\n');
}

/** Todo resultado obtido por botao termina com a frase de atalho da folha (contrato secao 3, item 6). */
export function withDica(text: string, example: string | undefined): string {
  return example ? `${text}\n\nDica: da próxima vez, é só dizer: ${example}` : text;
}
