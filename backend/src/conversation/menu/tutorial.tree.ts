import { MenuNode } from './menu.types';

/**
 * Tutorial do bot (12.10, contrato 2026-12-01): tour estático de 8 passos no formato do menu.
 * Mora numa arvore PROPRIA (fora da MENU_ROOT) justamente para nao herdar as invariantes do menu
 * (folha de frase precisa casar matchIntent, raiz com as areas do contrato) — o passo é aula, nao
 * comando. A raiz do menu so aponta pra ca por uma folha-frase "tutorial".
 *
 * Navegacao sem estado: cada tela (nó-grupo) tem os botoes ⏮️/➡️ como folhas cuja "frase" e um
 * atalho interno `__tutorial_goto:<id do passo>` que handleMenuAction resolve abrindo o passo.
 * Quem digitar essa frase na cara do bot nao ganha nada: o matcher nao a conhece e ela cai no
 * caminho de sempre (Selah/nao reconhecido). O convite e os passos tambem abre por texto:
 * "tutorial", "tutorial 3".
 */
export const TUTORIAL_ROOT_ID = 'tutorial';
export const TUTORIAL_STEPS_TOTAL = 8;
const GOTO_PREFIX = '__tutorial_goto:';

interface StepSpec {
  emoji: string;
  tema: string;
  guide: string;
  texto: string;
}

const STEPS: StepSpec[] = [
  {
    emoji: '🗣️',
    tema: 'Falar do seu jeito',
    guide: 'sem palavra mágica',
    texto:
      'Falar com o Lumen é como mandar mensagem pra um amigo.\n' +
      '• "gastei 20 no mercado"\n' +
      '• "recebi 3000 de salário"\n' +
      '• "como está o meu saldo?"\n' +
      'Se faltar alguma informação, ele pergunta — e nada é gravado sem você confirmar.',
  },
  {
    emoji: '✍️',
    tema: 'Lançar movimentos',
    guide: 'despesa, receita, parcelado',
    texto:
      'Os lançamentos que mais valem a pena:\n' +
      '• despesa: "gastei 50 no mercado"\n' +
      '• receita: "caiu 500 do freela"\n' +
      '• parcelado: "comprei um celular em 10x de 150"\n' +
      '• na meta: "guardei 100 na viagem"\n' +
      'Ele mostra a prévia e só grava quando você responde confirmar.',
  },
  {
    emoji: '🖱️',
    tema: 'Os botões',
    guide: 'menu, voltar, cancelar',
    texto:
      'Prefere tocar a digitar?\n' +
      '• "menu" abre os botões por área\n' +
      '• "voltar" sobe um nível, "menu" volta ao início\n' +
      '• "cancelar" descarta o que você estava escrevendo\n' +
      'Depois de cada operação, ele mostra a frase pra você digitar direto da próxima vez.',
  },
  {
    emoji: '📊',
    tema: 'Ler sem pedir',
    guide: 'saldo, previsão, insights',
    texto:
      'Pergunte e ele responde na hora:\n' +
      '• "como está o meu saldo?"\n' +
      '• "resumo do mês" · "o que vence esta semana"\n' +
      '• "minha previsão" · "meus insights"\n' +
      '• "últimos lançamentos"\n' +
      'Tudo sempre só da sua conta.',
  },
  {
    emoji: '🎯',
    tema: 'Metas',
    guide: 'criar, guardar, retirar',
    texto:
      'Caixinhas e objetivos pelo nome:\n' +
      '• "criar meta viagem" (ele pergunta o valor-alvo)\n' +
      '• "guardar 100 na meta viagem"\n' +
      '• "retirar 20 da meta viagem"\n' +
      '• "histórico de aportes da meta viagem"\n' +
      'A retirada também passa pela prévia antes de gravar.',
  },
  {
    emoji: '💳',
    tema: 'Cartões',
    guide: 'nomeados, limite, padrão',
    texto:
      'Cada cartão seu pelo nome:\n' +
      '• "meus cartões" · "limite do nubank"\n' +
      '• "definir limite do cartão 5000" · "limpar limite"\n' +
      '• "definir nubank como cartão padrão"\n' +
      '• "arquivar cartão nubank" (tira da lista sem apagar nada)',
  },
  {
    emoji: '✅',
    tema: 'Tarefas e avisos',
    guide: 'tarefas, lembretes, alertas',
    texto:
      'O dia a dia organizado:\n' +
      '• "criar tarefa pagar luz" · "tarefas de hoje"\n' +
      '• "concluir tarefa pagar luz"\n' +
      '• "criar lembrete pagar luz" (ele avisa às 09:00)\n' +
      '• "meus alertas" · "marcar todos os alertas"',
  },
  {
    emoji: '🚩',
    tema: 'Para fechar',
    guide: 'feedback, bug, importações',
    texto:
      'As três últimas que valem:\n' +
      '• "feedback adorei o app" · "reportar bug o saldo não bate"\n' +
      '• importar nota fiscal é pela tela Importações, no app\n' +
      '• e o resto é falar do seu jeito — o menu cabe em um toque\n' +
      'Aperte "terminar" ou digite "menu" para explorar.',
  },
];

function stepNode(index: number): MenuNode {
  const spec = STEPS[index];
  const number = index + 1;
  const children: MenuNode[] = [];
  if (index > 0) {
    children.push({ id: `tutorial.${number}.back`, title: '⏮️ Voltar', guide: 'volta um passo', example: `tutorial ${index}`, action: { type: 'phrase', phrase: `${GOTO_PREFIX}tutorial.${index}` } });
  }
  if (number < TUTORIAL_STEPS_TOTAL) {
    children.push({ id: `tutorial.${number}.next`, title: '➡️ Continuar', guide: 'segue o tour', example: `tutorial ${number + 1}`, action: { type: 'phrase', phrase: `${GOTO_PREFIX}tutorial.${number + 1}` } });
  } else {
    children.push({
      id: 'tutorial.done',
      title: '✅ Terminar',
      guide: 'encerra o tour',
      example: 'menu',
      action: {
        type: 'instruction',
        text: 'Tour encerrado — daqui pra frente é falar do seu jeito. "menu" abre os botões e "ajuda" lista as frases. Estou por aqui sempre. 💪',
      },
    });
  }
  return {
    id: `tutorial.${number}`,
    title: `${spec.emoji} ${number}/${TUTORIAL_STEPS_TOTAL} · ${spec.tema}`,
    guide: spec.guide,
    example: `tutorial ${number}`,
    intro: `🎓 Tutorial ${number}/${TUTORIAL_STEPS_TOTAL} — ${spec.tema}\n${spec.texto}`,
    children,
  };
}

/** Atalho interno de navegacao do tutorial (vindo de botao, nunca de texto digitado). */
export function tutorialGotoTarget(phrase: string): string | null {
  return phrase.startsWith(GOTO_PREFIX) ? phrase.slice(GOTO_PREFIX.length) : null;
}

/** Raiz do tutorial (o convite): intro + comecar + um botao por passo (pular direto e permitido). */
export function tutorialRootNode(): MenuNode {
  return {
    id: TUTORIAL_ROOT_ID,
    title: '🎓 Tutorial · passo a passo',
    guide: 'um tour rápido pelo bot',
    intro: 'Um tour rápido, sem compromisso — cada tela leva 30 segundos.\nComece do início ou pule direto pro tema que quiser 👇',
    children: [{ id: 'tutorial.start', title: '▶️ Começar do início', guide: 'do passo 1 ao 8', example: 'tutorial 1', action: { type: 'phrase', phrase: `${GOTO_PREFIX}tutorial.1` } }, ...STEPS.map((_, index) => stepNode(index))],
  };
}

/** No do tutorial pelo id (convite, passos e botoes ⏮️/➡️). Id desconhecido = undefined. */
export function getTutorialNode(id: string): MenuNode | undefined {
  // Arvore pequena e estatica: monta de novo por chamada e devolve o no OU A FOLHA pedida (nunca o pai).
  if (id === TUTORIAL_ROOT_ID) return tutorialRootNode();
  if (!id.startsWith('tutorial.')) return undefined;
  for (const step of tutorialRootNode().children ?? []) {
    if (step.id === id) return step;
    const leaf = (step.children ?? []).find((child) => child.id === id);
    if (leaf) return leaf;
  }
  return undefined;
}
