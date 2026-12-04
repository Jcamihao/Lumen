import { normalizeWord } from './normalize';
import { dropTrailingCurrencySign, parseAmountPrefix } from './amount.parser';
import { cleanCardTerm } from '../credit-limit';
import { CARD_LOOSE_MAX_WORDS, hasReadVocabulary, matchReadQuestion } from './read-question';
import { matchNaturalWrite } from './write-natural';

export type ReadIntent =
  | 'balance'
  | 'month_summary'
  | 'spend_total'
  | 'upcoming_dues'
  | 'installments'
  | 'fixed_bills'
  | 'goals'
  | 'envelopes'
  | 'list_cards'
  | 'categories'
  | 'tasks'
  | 'tasks_today'
  | 'tasks_overdue'
  | 'tasks_done'
  | 'reminders'
  | 'alerts'
  | 'my_plan'
  | 'plan_change'
  | 'insights'
  | 'forecast'
  | 'recent_transactions'
  | 'help';

/**
 * Depois da frase da consulta, até quantas palavras ainda contam como comando curto
 * ("o que vence esta semana", "metas de viagem"). Acima disso é pergunta livre e vai ao Selah.
 */
const FINANCE_READ_MAX_EXTRA_WORDS = 3;

/** Consultas de finanças por conversa (contrato 3a, secao 2; "reservas" = envelopes, contrato 3b1 parte A). */
const FINANCE_READ_PHRASES: Array<{ intent: ReadIntent; phrases: string[] }> = [
  { intent: 'upcoming_dues', phrases: ['o que vence', 'vencimentos', 'proximos vencimentos', 'contas a vencer'] },
  { intent: 'installments', phrases: ['minhas parcelas', 'parcelas', 'parcelados', 'compras parceladas'] },
  { intent: 'fixed_bills', phrases: ['contas fixas', 'despesas fixas', 'gastos recorrentes', 'recorrencias'] },
  { intent: 'categories', phrases: ['minhas categorias', 'ver categorias', 'categorias'] },
  { intent: 'goals', phrases: ['minhas metas', 'metas', 'minhas caixinhas', 'caixinhas'] },
  {
    intent: 'envelopes',
    phrases: ['minhas reservas', 'reservas', 'como esta minha reserva', 'envelopes'],
  },
];

/** Consultas de tarefas (contrato 12.2, D4): as mesmas regras de "curto com sobra" das finanças. */
const TASK_READ_PHRASES: Array<{ intent: ReadIntent; phrases: string[] }> = [
  {
    intent: 'tasks_today',
    phrases: ['tarefas de hoje', 'minhas tarefas de hoje', 'o que tenho pra hoje', 'o que tenho para hoje'],
  },
  { intent: 'tasks_overdue', phrases: ['tarefas atrasadas', 'tarefas vencidas'] },
  { intent: 'tasks_done', phrases: ['tarefas concluidas', 'tarefas feitas'] },
  { intent: 'tasks', phrases: ['minhas tarefas', 'tarefas pendentes', 'tarefas', 'quais tarefas'] },
];

/**
 * Consultas de Avisos e Conta (contrato 12.3, D1): mesmos "curto com sobra". "meus avisos" abre a
 * central porque o usuário não sabe o nome interno da área. "meu limite" ficou de fora de propósito:
 * perto demais da leitura de cartão ("limite do cartão X").
 */
const AVISOS_READ_PHRASES: Array<{ intent: ReadIntent; phrases: string[] }> = [
  { intent: 'reminders', phrases: ['meus lembretes', 'listar lembretes', 'lembretes'] },
  {
    intent: 'alerts',
    phrases: ['meus alertas', 'alertas', 'minhas notificacoes', 'notificacoes', 'meus avisos'],
  },
  { intent: 'my_plan', phrases: ['meu plano', 'qual meu plano', 'que plano eu tenho', 'meus limites'] },
  // D6: mudar plano é pagamento — o bot só devolve a instrução de ir à tela (frases de intenção).
  {
    intent: 'plan_change',
    phrases: [
      'mudar de plano',
      'mudar plano',
      'alterar plano',
      'trocar de plano',
      'quero mudar de plano',
      'quero trocar de plano',
      'quero assinar',
      'assinar',
      'cancelar assinatura',
      'cancelar plano',
    ],
  },
];

/**
 * Frases do tutorial (contrato 12.10, D2): casa a frase inteira, sem sobra (evita engolir
 * "tutorial do nubank" e perguntas livres). Inclui a forma com barra do Telegram ("/tutorial").
 */
const TUTORIAL_PHRASES = new Set([
  'tutorial',
  '/tutorial',
  'tour',
  'me ensina',
  'me ensina a usar o bot',
  'como funciona',
  'como uso o bot',
]);

/**
 * Consultas das lacunas (contrato 12.4, D1): mesmos "curto com sobra". "meus avisos" nao entra aqui
 * de proposito — pertence aos alertas desde a 12.3; insights responde por "meus insights" e variants
 * proprias.
 */
const LACUNAS_READ_PHRASES: Array<{ intent: ReadIntent; phrases: string[] }> = [
  {
    intent: 'insights',
    phrases: ['meus insights', 'o que o lumen viu', 'o que o lumen andou vendo', 'listar insights'],
  },
  {
    intent: 'forecast',
    phrases: ['minha previsao', 'previsao', 'previsao do saldo', 'como vai fechar o mes', 'como fecha o mes'],
  },
  { intent: 'recent_transactions', phrases: ['ultimos lancamentos', 'meus ultimos lancamentos', 'lancamentos recentes'] },
];

export type IntentMatch =
  | { intent: ReadIntent }
  | { intent: 'import_receipt' }
  | { intent: 'spend_by_category'; categoryQuery: string }
  // Leitura de cartao (9b-2): cardTerm = nome dito; loose = "no/do X" sem a palavra cartao (so vale se X for nome exato de cartao).
  | { intent: 'credit_card'; cardTerm?: string; loose?: true }
  | { intent: 'create_expense' | 'create_income'; body: string; missingAmount?: true }
  | { intent: 'create_goal'; body: string; cofrinho?: true }
  | { intent: 'contribute_goal'; body: string }
  | { intent: 'create_envelope' | 'set_credit_limit' | 'create_recurring' | 'create_installment'; body: string }
  | { intent: 'clear_credit_limit'; body: string }
  // Cartao pela conversa (9b-3): criar (recusado por ora) e renomear (rascunho com confirmacao).
  | { intent: 'create_category'; body: string }
  | { intent: 'edit_category' | 'delete_category'; body: string }
  | { intent: 'create_card'; body: string }
  | { intent: 'rename_card'; body: string }
  | { intent: 'edit_transaction' | 'delete_transaction'; body: string }
  | { intent: 'edit_goal' | 'delete_goal' | 'edit_envelope' | 'delete_envelope'; body: string }
  | {
      intent:
        | 'edit_recurring'
        | 'delete_recurring'
        | 'edit_installment'
        | 'delete_installment';
      body: string;
    }
  // Tarefas no bot (contrato 12.2, D2): criar; concluir (strict = sem a palavra "tarefa", só título exato); editar/apagar.
  | { intent: 'create_task'; body: string }
  | { intent: 'complete_task'; body: string; strict?: true }
  | { intent: 'edit_task' | 'delete_task'; body: string }
  // Avisos e Conta no bot (contrato 12.3, D1): lembretes (editar/apagar EXIGEM a palavra), marcar alerta
  // (EXIGE a palavra tambem) e feedback com tipo pelo verbo.
  | { intent: 'create_reminder'; body: string }
  | { intent: 'edit_reminder' | 'delete_reminder'; body: string }
  | { intent: 'mark_alert'; body: string }
  | { intent: 'mark_all_alerts' }
  | { intent: 'send_feedback'; feedbackType: 'FEEDBACK' | 'BUG_REPORT'; body: string }
  // Lacunas do bot (contrato 12.4): histórico exige contexto de aporte; retirar espelha o aporte;
  // definir padrão exige a palavra "padrão"; arquivar usa o verbo inédito.
  | { intent: 'goal_history'; body: string }
  | { intent: 'withdraw_goal'; body: string }
  | { intent: 'set_default_card'; body: string }
  | { intent: 'archive_card'; body: string }
  // Tutorial (contrato 12.10): body opcional = passo pedido por texto ("tutorial 3").
  | { intent: 'tutorial'; body?: string };

const EXPENSE_VERBS = ['gastei', 'paguei', 'comprei'];

/** Verbo sem valor só vira comando curto ("gastei mercado"); frase longa ou pergunta é conversa livre. */
const MISSING_AMOUNT_MAX_WORDS = 3;

/** Comando de escrita de meta (contrato 3b1, secao 3): até 6 palavras no total e sem "?". */
const GOAL_COMMAND_MAX_WORDS = 6;
const GOAL_CREATE_PHRASES = ['criar meta', 'nova meta', 'criar cofrinho', 'criar caixinha', 'nova caixinha'];
const GOAL_CONTRIBUTE_PHRASES = ['guardar', 'aportar', 'poupar', 'depositar', 'colocar', 'aporte de'];

/**
 * Casa a mensagem com uma intencao da tabela do contrato. Devolve null se nada casou.
 * Ordem importa: create antes de leitura; "gastos com X" antes de "gastos".
 */
export function matchIntent(rawText: string): IntentMatch | null {
  const raw = dropTrailingCurrencySign(rawText);
  const tokens = raw.trim().split(/\s+/).filter((token) => token.length > 0);
  const words = tokens.map(normalizeWord);
  if (words.length === 0) {
    return null;
  }

  const envelopeOrLimit = matchEnvelopeOrLimit(raw, tokens, words);
  if (envelopeOrLimit) return envelopeOrLimit;

  const cardWrite = matchCardWrite(raw, tokens, words);
  if (cardWrite) return cardWrite;

  const categoryCreate = matchCategoryCreate(raw, tokens, words);
  if (categoryCreate) return categoryCreate;

  const taskWrite = matchTaskWrite(raw, tokens, words);
  if (taskWrite) return taskWrite;

  const reminderWrite = matchReminderWrite(raw, tokens, words);
  if (reminderWrite) return reminderWrite;

  const alertWrite = matchAlertWrite(raw, tokens, words);
  if (alertWrite) return alertWrite;

  const lacunasWrite = matchLacunasWrite(raw, tokens, words);
  if (lacunasWrite) return lacunasWrite;

  const feedbackWrite = matchFeedbackWrite(raw, tokens, words);
  if (feedbackWrite) return feedbackWrite;

  const transactionChange = matchTransactionChange(raw, tokens, words);
  if (transactionChange) return transactionChange;

  const natural = matchNaturalWrite(raw, tokens, words);
  if (natural) return natural;

  const income = matchIncome(tokens, words);
  if (income) return income;

  const expense = matchExpense(tokens, words);
  if (expense) return expense;

  const goalWrite = matchGoalWrite(raw, tokens, words);
  if (goalWrite) return goalWrite;

  const byCategory = matchSpendByCategory(tokens, words);
  if (byCategory) return byCategory;

  const phrase = words.join(' ');
  if (phrase === 'ajuda' || startsWithPhrase(phrase, 'o que voce faz')) return { intent: 'help' };
  if (TUTORIAL_PHRASES.has(phrase)) return { intent: 'tutorial' };
  const tutorialStep = /^tutorial ([1-8])$/.exec(phrase);
  if (tutorialStep) return { intent: 'tutorial', body: tutorialStep[1] };
  if (matchImportReceipt(raw, phrase)) return { intent: 'import_receipt' };
  if (startsWithPhrase(phrase, 'saldo') || phrase === 'quanto tenho') {
    return { intent: 'balance' };
  }
  if (startsWithPhrase(phrase, 'resumo')) return { intent: 'month_summary' };
  if (phrase === 'quanto gastei' || phrase === 'gastos' || startsWithPhrase(phrase, 'gastos do mes')) {
    return { intent: 'spend_total' };
  }
  const finance = matchFinanceRead(raw, phrase);
  if (finance) return finance;
  const taskRead = matchFromPhraseTable(TASK_READ_PHRASES, raw, phrase);
  if (taskRead) return taskRead;
  const avisosRead = matchFromPhraseTable(AVISOS_READ_PHRASES, raw, phrase);
  if (avisosRead) return avisosRead;
  const lacunasRead = matchFromPhraseTable(LACUNAS_READ_PHRASES, raw, phrase);
  if (lacunasRead) return lacunasRead;
  if (LIST_CARD_PHRASES.includes(phrase)) return { intent: 'list_cards' };
  const cardRead = matchCardRead(raw, tokens, words);
  if (cardRead) return cardRead;
  if (
    phrase === 'limite' ||
    startsWithPhrase(phrase, 'limite do cartao') ||
    startsWithPhrase(phrase, 'cartao') ||
    startsWithPhrase(phrase, 'quanto sobrou no cartao')
  ) {
    return { intent: 'credit_card' };
  }
  return matchReadQuestion(raw, tokens, words);
}

/** "meus cartoes" e variantes: lista os cartoes ativos (contrato 9b, secao 2.4). Frase exata, sem nome. */
const LIST_CARD_PHRASES = ['meus cartoes', 'quais cartoes', 'listar cartoes', 'meus cartoes de credito'];

/** Cabecas de leitura por cartao. "cartao" na frase = explicito (nome que nao casa vira lista); sem ela, so nome exato. */
const CARD_READ_HEADS: Array<{ head: string; loose: boolean }> = [
  { head: 'cartao', loose: false },
  { head: 'limite do', loose: true },
  { head: 'limite da', loose: true },
  { head: 'limite no', loose: true },
  { head: 'limite na', loose: true },
  { head: 'quanto sobrou no', loose: true },
  { head: 'quanto sobrou na', loose: true },
  { head: 'quanto gastei no', loose: true },
  { head: 'quanto gastei na', loose: true },
  { head: 'fatura do', loose: true },
  { head: 'fatura da', loose: true },
  { head: 'fatura no', loose: true },
  { head: 'fatura na', loose: true },
];

/**
 * Leitura por cartao (9b-2). Sem valor na frase: "limite do Nubank", "quanto sobrou no Nubank", "fatura do Nubank",
 * "cartao Nubank", "limite do cartao Nubank". Com valor, a frase e de escrita ou de outro intent: segue o fluxo antigo.
 */
function matchCardRead(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  const phrase = words.join(' ');
  for (const { head, loose } of CARD_READ_HEADS) {
    if (!startsWithPhrase(phrase, head)) continue;
    const size = head.split(' ').length;
    const restTokens = tokens.slice(size);
    const restWords = words.slice(size);
    if (restTokens.some((token) => /\d/.test(token))) continue;
    const explicit = !loose || restWords[0] === 'cartao' || restWords[0] === 'cartoes';
    const term = cleanCardTerm(restTokens.join(' '));
    if (term === '') {
      // "quanto sobrou no cartao" e "cartao" puro: cartao padrao, como antes.
      if (explicit) return { intent: 'credit_card' };
      continue;
    }
    if (explicit) return { intent: 'credit_card', cardTerm: term };
    if (raw.includes('?') || term.split(/\s+/).length > CARD_LOOSE_MAX_WORDS || hasReadVocabulary(term)) continue;
    return { intent: 'credit_card', cardTerm: term, loose: true };
  }
  return null;
}

/** Criar e renomear cartao (9b-3, secao 7). Renomear exige "para" (sem ele, a frase segue o caminho de hoje). */
const CARD_CREATE_PHRASES = ['criar cartao', 'novo cartao', 'adicionar cartao', 'cadastrar cartao'];
/** "renomear X" so e cartao quando X nao e outro substantivo de financa ("renomear meta X para Y" e outro assunto). */
const RENAME_NOT_CARD = new Set(['meta', 'metas', 'cofrinho', 'reserva', 'reservas', 'envelope', 'conta', 'contas', 'parcela', 'parcelas', 'parcelado', 'parcelados', 'compra', 'compras', 'lancamento', 'fixa', 'fixas', 'tarefa', 'tarefas']);

function matchCardWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || tokens.length > NEW_WRITE_MAX_WORDS || raw.includes('?')) return null;
  const phrase = words.join(' ');
  for (const expected of CARD_CREATE_PHRASES) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'create_card', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  if (phrase === 'renomear cartao' || phrase === 'renomear um cartao' || phrase === 'renomear cartoes') {
    return { intent: 'rename_card', body: '' };
  }
  if (startsWithPhrase(phrase, 'renomear cartao') && words.includes('para')) {
    return { intent: 'rename_card', body: tokens.slice(2).join(' ') };
  }
  if (startsWithPhrase(phrase, 'renomear') && words.includes('para') && !RENAME_NOT_CARD.has(words[1] ?? '')) {
    return { intent: 'rename_card', body: tokens.slice(1).join(' ') };
  }
  for (const expected of ['mudar nome do', 'mudar nome da']) {
    if (startsWithPhrase(phrase, expected) && words[3] === 'cartao' && words.includes('para')) {
      return { intent: 'rename_card', body: tokens.slice(3).join(' ') };
    }
  }
  return null;
}

/** Criar categoria (menu guiado, fatia 2): "criar categoria Pets", "nova categoria". O nome e o tipo vem depois. */
const CATEGORY_CREATE_PHRASES = ['criar categoria', 'nova categoria', 'adicionar categoria', 'cadastrar categoria', 'criar uma categoria'];

function matchCategoryCreate(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || tokens.length > NEW_WRITE_MAX_WORDS || raw.includes('?')) return null;
  const phrase = words.join(' ');
  for (const expected of CATEGORY_CREATE_PHRASES) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'create_category', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  return null;
}

/** Editar e apagar por conversa (contratos 8a e 8b): comando curto, até 6 palavras e sem "?". */
const TRANSACTION_CHANGE_MAX_WORDS = 6;
const TRANSACTION_DELETE_VERBS = ['apagar', 'excluir', 'remover'];
const TRANSACTION_EDIT_VERBS = ['editar', 'corrigir', 'alterar'];
/** Artigos e poses que podem anteceder o substantivo do alvo ("editar a minha meta viagem"). */
const CHANGE_ARTICLES = new Set(['o', 'a', 'uma', 'um', 'minha', 'meu', 'minhas', 'meus']);

function matchTransactionChange(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (tokens.length > TRANSACTION_CHANGE_MAX_WORDS || raw.includes('?')) return null;
  let action: 'edit' | 'delete';
  if (TRANSACTION_DELETE_VERBS.includes(words[0])) {
    action = 'delete';
  } else if (TRANSACTION_EDIT_VERBS.includes(words[0])) {
    action = 'edit';
  } else {
    return null;
  }
  let rest = tokens.slice(1);
  // O substantivo escolhe o alvo (contrato 8b, secao 3); sem substantivo é lançamento (contrato 8a).
  while (rest.length > 0 && CHANGE_ARTICLES.has(normalizeWord(rest[0]))) rest = rest.slice(1);
  const noun = rest.length > 0 ? normalizeWord(rest[0]) : '';
  if (noun === 'meta' || noun === 'metas' || noun === 'cofrinho' || noun === 'caixinha' || noun === 'caixinhas') {
    return { intent: action === 'delete' ? 'delete_goal' : 'edit_goal', body: rest.slice(1).join(' ').trim() };
  }
  if (noun === 'reserva' || noun === 'reservas' || noun === 'envelope') {
    return { intent: action === 'delete' ? 'delete_envelope' : 'edit_envelope', body: rest.slice(1).join(' ').trim() };
  }
  // Conta fixa e parcelado (contrato 8c, secao 3): "conta fixa"/"fixa" e "parcela(s)"/"parcelado(s)"/
  // "compra(s) parcelada(s)". "conta" sozinho continua sendo lancamento (D1 do dono).
  const second = rest.length > 1 ? normalizeWord(rest[1]) : '';
  if (noun === 'categoria' || noun === 'categorias') {
    return { intent: action === 'delete' ? 'delete_category' : 'edit_category', body: rest.slice(1).join(' ').trim() };
  }
  if (noun === 'fixa' || noun === 'fixas') {
    return { intent: action === 'delete' ? 'delete_recurring' : 'edit_recurring', body: rest.slice(1).join(' ').trim() };
  }
  if ((noun === 'conta' || noun === 'contas') && (second === 'fixa' || second === 'fixas')) {
    return { intent: action === 'delete' ? 'delete_recurring' : 'edit_recurring', body: rest.slice(2).join(' ').trim() };
  }
  if (noun === 'parcela' || noun === 'parcelas' || noun === 'parcelado' || noun === 'parcelados') {
    return { intent: action === 'delete' ? 'delete_installment' : 'edit_installment', body: rest.slice(1).join(' ').trim() };
  }
  if ((noun === 'compra' || noun === 'compras') && (second === 'parcelada' || second === 'parceladas')) {
    return { intent: action === 'delete' ? 'delete_installment' : 'edit_installment', body: rest.slice(2).join(' ').trim() };
  }
  if (noun === 'lancamento') rest = rest.slice(1);
  let body = rest.join(' ').trim();
  // "apagar conta" sem termo: o motor pergunta qual lançamento (contrato 8a, secao 2).
  if (normalizeWord(body) === 'conta') body = '';
  return { intent: action === 'delete' ? 'delete_transaction' : 'edit_transaction', body };
}

/** Comandos de escrita novos (reserva, limite, conta fixa, parcelado): até 20 palavras e 500 caracteres. Não ampliam o matcher do 3b1. */
const NEW_WRITE_MAX_WORDS = 20;
const RAW_MAX_CHARS = 500;

/**
 * Tarefas no bot (contrato 12.2, D2). "Criar/nova tarefa X" cria; "concluir/terminei/completei/fiz X" conclui
 * (sem a palavra "tarefa" a busca é só por título EXATO); editar/apagar EXIGEM a palavra "tarefa"
 * (sem ela o substantivo é ambíguo e fica com o 8a — lançamento).
 */
const TASK_COMMAND_MAX_WORDS = 12;
const TASK_CREATE_PHRASES = ['criar tarefa', 'nova tarefa'];
const TASK_COMPLETE_VERBS = new Set(['concluir', 'conclui', 'conclua', 'terminei', 'completei', 'fiz']);

function matchTaskWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || raw.includes('?')) return null;
  const phrase = words.join(' ');
  for (const expected of TASK_CREATE_PHRASES) {
    if (!startsWithPhrase(phrase, expected)) continue;
    if (words.length > NEW_WRITE_MAX_WORDS) return null;
    return { intent: 'create_task', body: tokens.slice(expected.split(' ').length).join(' ').trim() };
  }
  if (tokens.length > TASK_COMMAND_MAX_WORDS) return null;
  const action: 'complete_task' | 'edit_task' | 'delete_task' | null = TASK_COMPLETE_VERBS.has(words[0])
    ? 'complete_task'
    : TRANSACTION_EDIT_VERBS.includes(words[0])
      ? 'edit_task'
      : TRANSACTION_DELETE_VERBS.includes(words[0])
        ? 'delete_task'
        : null;
  if (action === null) return null;
  let rest = tokens.slice(1);
  while (rest.length > 0 && CHANGE_ARTICLES.has(normalizeWord(rest[0]))) rest = rest.slice(1);
  const noun = rest.length > 0 ? normalizeWord(rest[0]) : '';
  const nounSaid = noun === 'tarefa' || noun === 'tarefas';
  if (nounSaid) rest = rest.slice(1);
  const body = rest.join(' ').trim();
  if (action === 'complete_task') {
    if (body.length === 0) {
      // "concluir tarefa" solto pergunta qual; "concluir" sozinho é ambíguo demais e fica com a ajuda.
      return nounSaid ? { intent: 'complete_task', body } : null;
    }
    // Sem a palavra "tarefa", corpo com número é provável lançamento ("fiz 50 no mercado"), não título.
    if (!nounSaid && /\d/.test(body)) return null;
    return { intent: 'complete_task', body, ...(nounSaid ? {} : { strict: true as const }) };
  }
  if (!nounSaid) return null;
  return { intent: action, body };
}

/**
 * Lembretes no bot (contrato 12.3, D1): "criar/novo lembrete X" cria (data vem no motor, D2);
 * editar/apagar EXIGEM a palavra "lembrete" — sem ela o substantivo é ambíguo (fica com o 8a ou com a
 * tarefa da 12.2). "me lembre de X" ficou fora (D10).
 */
const REMINDER_CREATE_PHRASES = ['criar lembrete', 'novo lembrete'];
const REMINDER_NOUNS = new Set(['lembrete', 'lembretes']);

function matchReminderWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || raw.includes('?')) return null;
  const phrase = words.join(' ');
  for (const expected of REMINDER_CREATE_PHRASES) {
    if (!startsWithPhrase(phrase, expected)) continue;
    if (words.length > NEW_WRITE_MAX_WORDS) return null;
    return { intent: 'create_reminder', body: tokens.slice(expected.split(' ').length).join(' ').trim() };
  }
  if (tokens.length > TASK_COMMAND_MAX_WORDS) return null;
  const action: 'edit_reminder' | 'delete_reminder' | null = TRANSACTION_EDIT_VERBS.includes(words[0])
    ? 'edit_reminder'
    : TRANSACTION_DELETE_VERBS.includes(words[0])
      ? 'delete_reminder'
      : null;
  if (action === null) return null;
  let rest = tokens.slice(1);
  while (rest.length > 0 && CHANGE_ARTICLES.has(normalizeWord(rest[0]))) rest = rest.slice(1);
  if (rest.length === 0 || !REMINDER_NOUNS.has(normalizeWord(rest[0]))) return null;
  return { intent: action, body: rest.slice(1).join(' ').trim() };
}

/**
 * Marcar alerta como lido (contrato 12.3, D1/D5): exige a palavra alerta/aviso/notificação — "já li X"
 * sem a palavra ficaria ambíguo demais (X pode ser livro, notícia, termo de uso). "marcar todos" exige
 * o substantivo também (senão brigaria com "concluir todas as tarefas").
 */
const ALERT_NOUNS = new Set(['alerta', 'alertas', 'aviso', 'avisos', 'notificacao', 'notificacoes']);
const MARK_ALERT_VERBS = new Set(['marcar', 'marquei', 'marque', 'li']);
const MARK_ALL_PHRASES = new Set([
  'marcar todos os alertas',
  'marquei todos os alertas',
  'li todos os alertas',
  'marcar todos os avisos',
  'marquei todos os avisos',
  'li todos os avisos',
  'marcar todas as notificacoes',
  'marquei todas as notificacoes',
  'li todas as notificacoes',
]);

function matchAlertWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || raw.includes('?')) return null;
  if (MARK_ALL_PHRASES.has(words.join(' '))) return { intent: 'mark_all_alerts' };
  if (!MARK_ALERT_VERBS.has(words[0]) || tokens.length > TASK_COMMAND_MAX_WORDS) return null;
  let rest = tokens.slice(1);
  const dropArticlesAnd = (filler: Set<string>) => {
    while (rest.length > 0 && (CHANGE_ARTICLES.has(normalizeWord(rest[0])) || filler.has(normalizeWord(rest[0])))) {
      rest = rest.slice(1);
    }
  };
  dropArticlesAnd(new Set(['como', 'lido', 'lidos']));
  if (rest.length === 0 || !ALERT_NOUNS.has(normalizeWord(rest[0]))) return null;
  rest = rest.slice(1);
  dropArticlesAnd(new Set(['como', 'lido', 'lidos']));
  // "marcar alerta fatura como lido": o enchendo do fim também sai.
  while (rest.length > 0 && ['como', 'lido', 'lidos'].includes(normalizeWord(rest[rest.length - 1]))) {
    rest = rest.slice(0, -1);
  }
  return { intent: 'mark_alert', body: rest.join(' ').trim() };
}

/**
 * Lacunas do bot (contrato 12.4, D1–D3): historico de aportes, retirada de meta, definir cartao
 * padrao e arquivar cartao. Vem antes das regras de meta e despesa: "retirar" nao e verbo de aporte,
 * e "tirar limite" ja foi capturado pela limpeza de teto la em cima. Historico EXIGE o contexto de
 * aporte/meta ("historico de gastos" fica com o corpo e o motor decide, como pede o contrato).
 */
const HISTORY_HEAD_PHRASES = [
  'historico de aportes',
  'historico da meta',
  'historico de',
  'aportes da meta',
  'aportes na meta',
  'quem guardou',
];
/** Ligadores que sobram na frente do corpo do histórico ("da meta viagem" -> "viagem"). */
const HISTORY_BODY_SKIP = new Set(['de', 'da', 'do', 'das', 'dos', 'na', 'no', 'o', 'a', 'para', 'pra', 'meta', 'cofrinho', 'caixinha']);
const WITHDRAW_VERBS = new Set(['retirar', 'retirei', 'retire', 'tirar', 'tirei', 'tire', 'sacar', 'saquei', 'saque']);
const DEFAULT_SET_VERBS = new Set(['definir', 'defina', 'defino', 'tornar', 'torne', 'quero', 'usar']);
const DEFAULT_READ_WORDS = new Set(['qual', 'quais', 'ver', 'vejo', 'mostrar', 'mostra', 'saber', 'listar']);
const ARCHIVE_VERBS = new Set(['arquivar', 'arquiva', 'arquive']);
/** Sobram no corpo dos cartoes: "arquivar o cartao nubank" -> "nubank". */
const CARD_BODY_SKIP = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'cartao', 'padrao', 'como', 'sendo', 'para', 'pra', 'meu', 'minha', 'do', 'da', 'de', 'na', 'no']);

function matchLacunasWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || raw.includes('?')) return null;
  const phrase = words.join(' ');

  for (const head of HISTORY_HEAD_PHRASES) {
    if (!startsWithPhrase(phrase, head)) continue;
    let rest = tokens.slice(head.split(' ').length);
    while (rest.length > 0 && HISTORY_BODY_SKIP.has(normalizeWord(rest[0]))) rest = rest.slice(1);
    return { intent: 'goal_history', body: rest.join(' ').trim() };
  }

  if (WITHDRAW_VERBS.has(words[0])) {
    // "tirar limite/teto" e limpar o teto do cartao (limpeza de ciclo) — nao e retirada de meta.
    if (tokens.length > 1 && ['limite', 'teto'].includes(words[1])) return null;
    if (tokens.length > GOAL_COMMAND_MAX_WORDS) return null;
    return { intent: 'withdraw_goal', body: tokens.slice(1).join(' ').trim() };
  }

  if (ARCHIVE_VERBS.has(words[0]) && tokens.length - 1 <= FINANCE_READ_MAX_EXTRA_WORDS + 2) {
    const body = tokens
      .slice(1)
      .filter((token) => !CARD_BODY_SKIP.has(normalizeWord(token)))
      .join(' ')
      .trim();
    return { intent: 'archive_card', body };
  }

  // Definir padrao EXIGE a palavra "padrao": "cartao nubank" sozinho continua sendo a leitura da 9b-2.
  if (DEFAULT_SET_VERBS.has(words[0]) && words.includes('padrao') && !words.some((word) => DEFAULT_READ_WORDS.has(word))) {
    if (tokens.length > GOAL_COMMAND_MAX_WORDS) return null;
    const body = tokens
      .filter((token, index) => index > 0 && !CARD_BODY_SKIP.has(normalizeWord(token)))
      .join(' ')
      .trim();
    return { intent: 'set_default_card', body };
  }

  return null;
}

/**
 * Feedback e bug para o suporte (contrato 12.3, D1/D7): o verbo escolhe o tipo. Corpo pode ter "?" e
 * texto livre — é mensagem, não comando; o limite é o da mensagem inteira.
 */
const BUG_REPORT_HEADS = ['reportar bug', 'relatar bug', 'reportar um bug', 'relatar um bug'];

function matchFeedbackWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS) return null;
  const phrase = words.join(' ');
  for (const head of BUG_REPORT_HEADS) {
    if (!startsWithPhrase(phrase, head)) continue;
    return {
      intent: 'send_feedback',
      feedbackType: 'BUG_REPORT',
      body: tokens.slice(head.split(' ').length).join(' ').trim(),
    };
  }
  if (words[0] === 'feedback' || words[0] === 'comentario') {
    return { intent: 'send_feedback', feedbackType: 'FEEDBACK', body: tokens.slice(1).join(' ').trim() };
  }
  return null;
}

/** As intenções novas (reserva, limite, conta fixa, parcelado) têm seu próprio limite de 20 palavras; não ampliam o matcher do 3b1. */
function matchEnvelopeOrLimit(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (raw.length > RAW_MAX_CHARS || tokens.length > NEW_WRITE_MAX_WORDS || raw.includes('?')) return null;
  const phrase = words.join(' ');
  for (const expected of ['criar reserva', 'nova reserva', 'criar envelope']) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'create_envelope', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  const phrases = ['definir limite do cartao', 'definir limite', 'mudar limite do cartao', 'mudar limite', 'alterar limite', 'novo limite'];
  /** Formas curtas (8d): "limite do nubank 2000". "cartao/credito" depois fica com a leitura. */
  const bareLimit = ['limite do', 'limite da', 'limite no', 'limite na'];
  for (const expected of phrases) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'set_credit_limit', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  for (const expected of bareLimit) {
    if (!startsWithPhrase(phrase, expected)) continue;
    const next = words[expected.split(' ').length] ?? '';
    if (next === 'cartao' || next === 'cartoes' || next === 'credito') continue;
    const rest = tokens.slice(expected.split(' ').length);
    // Sem valor na frase, "limite do X" nao e comando de escrita (e reclamacao/pergunta: ajuda ou IA).
    if (!rest.some((token) => /\d/.test(token))) continue;
    return { intent: 'set_credit_limit', body: rest.join(' ') };
  }
  for (const expected of ['limpar limite', 'limpar o limite', 'remover limite', 'tirar limite', 'limpar teto', 'remover teto']) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'clear_credit_limit', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  for (const expected of ['criar conta fixa', 'nova conta fixa']) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'create_recurring', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  for (const expected of ['criar parcelado', 'novo parcelado']) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'create_installment', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  return null;
}

/**
 * A frase sozinha (com ou sem "?") sempre casa. Com palavras depois, só casa se for curto e sem "?":
 * "minhas metas estão boas?" e "parcelas do carro vale a pena" são conversa e vão ao Selah.
 */
function matchFinanceRead(raw: string, phrase: string): IntentMatch | null {
  return matchFromPhraseTable(FINANCE_READ_PHRASES, raw, phrase);
}

/** Tabela de frases exatas (ou curtas com sobra, sem "?") — mesma regra do 3a para finanças e tarefas. */
function matchFromPhraseTable(
  table: Array<{ intent: ReadIntent; phrases: string[] }>,
  raw: string,
  phrase: string,
): IntentMatch | null {
  for (const { intent, phrases } of table) {
    for (const expected of phrases) {
      if (!startsWithPhrase(phrase, expected)) continue;
      const extraWords = phrase.slice(expected.length).split(' ').filter((word) => word.length > 0).length;
      if (extraWords === 0 || (extraWords <= FINANCE_READ_MAX_EXTRA_WORDS && !raw.includes('?'))) {
        return { intent };
      }
    }
  }
  return null;
}

/** Contrato do item 4, secao 9: mesma regra das leituras (frase sozinha, ou curta e sem "?"). */
const IMPORT_RECEIPT_PHRASES = ['importar nota fiscal', 'importar nota', 'ler nota', 'enviar nota'];

function matchImportReceipt(raw: string, phrase: string): boolean {
  for (const expected of IMPORT_RECEIPT_PHRASES) {
    if (!startsWithPhrase(phrase, expected)) continue;
    const extraWords = phrase.slice(expected.length).split(' ').filter((word) => word.length > 0).length;
    if (extraWords === 0 || (extraWords <= FINANCE_READ_MAX_EXTRA_WORDS && !raw.includes('?'))) return true;
  }
  return false;
}

function matchIncome(tokens: string[], words: string[]): IntentMatch | null {
  let skip = 0;
  if (words[0] === 'recebi' || words[0] === 'ganhei') {
    skip = 1;
  } else if (words[0] === 'entrada' && words[1] === 'de') {
    skip = 2;
  } else {
    return null;
  }
  const body = tokens.slice(skip).join(' ');
  return isAmountStart(body) ? { intent: 'create_income', body } : missingAmount('create_income', body);
}

function matchExpense(tokens: string[], words: string[]): IntentMatch | null {
  const skip = EXPENSE_VERBS.includes(words[0]) ? 1 : 0;
  const body = tokens.slice(skip).join(' ');
  if (isAmountStart(body)) return { intent: 'create_expense', body };
  return skip === 1 ? missingAmount('create_expense', body) : null;
}

function missingAmount(intent: 'create_expense' | 'create_income', body: string): IntentMatch | null {
  const wordCount = body.split(/\s+/).filter((word) => word.length > 0).length;
  if (body.includes('?') || wordCount > MISSING_AMOUNT_MAX_WORDS) {
    return null;
  }
  return { intent, body, missingAmount: true };
}

/**
 * Criar meta e aporte. Comando curto só: o corpo (nome, valor) é interpretado pelo motor
 * (parsers/goal.parser.ts), não aqui. Pergunta longa ou com "?" não casa e vai ao Selah.
 */
function matchGoalWrite(raw: string, tokens: string[], words: string[]): IntentMatch | null {
  if (tokens.length > GOAL_COMMAND_MAX_WORDS || raw.includes('?')) {
    return null;
  }
  const phrase = words.join(' ');
  for (const expected of GOAL_CREATE_PHRASES) {
    if (startsWithPhrase(phrase, expected)) {
      const body = tokens.slice(expected.split(' ').length).join(' ');
      // "criar cofrinho" é meta sem alvo: o motor não pergunta o alvo (contrato 3b1, secao 3).
      return expected === 'criar cofrinho' ? { intent: 'create_goal', body, cofrinho: true } : { intent: 'create_goal', body };
    }
  }
  for (const expected of GOAL_CONTRIBUTE_PHRASES) {
    if (startsWithPhrase(phrase, expected)) {
      return { intent: 'contribute_goal', body: tokens.slice(expected.split(' ').length).join(' ') };
    }
  }
  return null;
}

function matchSpendByCategory(tokens: string[], words: string[]): IntentMatch | null {
  const phrase = words.join(' ');
  let skip = 0;
  if (startsWithPhrase(phrase, 'gastos com')) {
    skip = 2;
  } else if (startsWithPhrase(phrase, 'quanto gastei com')) {
    skip = 3;
  } else {
    return null;
  }
  const categoryQuery = tokens.slice(skip).join(' ').trim();
  return categoryQuery.length > 0 ? { intent: 'spend_by_category', categoryQuery } : null;
}

/** Comeca com valor (mesmo invalido, como 0 ou -5): e tentativa de lançamento e recebe a correcao. */
function isAmountStart(body: string): boolean {
  if (body.length === 0) {
    return false;
  }
  const result = parseAmountPrefix(body);
  if (result.ok === true) {
    return true;
  }
  return result.reason !== 'NOT_AMOUNT';
}

function startsWithPhrase(phrase: string, expected: string): boolean {
  return phrase === expected || phrase.startsWith(`${expected} `);
}
