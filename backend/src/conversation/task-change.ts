import { TaskChangeDraft } from './conversation.types';
import { normalize, normalizeWord } from './parsers/normalize';
import { parseDateToken } from './parsers/date.parser';

/**
 * Concluir, editar e apagar tarefas por conversa (contrato 12.2). Funções puras: sem banco, sem Nest.
 * Segue o padrão dos contratos 8a/8b (transaction-change.ts e target-change.ts); o que muda é o alvo,
 * a ação nova (COMPLETE) e o vocabulário.
 */

/** Lista numerada igual à dos 8a/8b: até 5 candidatos. */
export const TASK_CHANGE_MAX_CANDIDATES = 5;
/** Listas de leitura (D4): até 10 linhas com "+N outras". */
export const TASK_LIST_MAX_ITEMS = 10;
/** Título: mínimo do DTO da tela (CreateTaskDto); máximo prático de conversa. */
export const TASK_TITLE_MIN = 2;
export const TASK_TITLE_MAX = 200;

export const TASK_REPLIES = {
  askWhichTask: 'Qual tarefa? Diga parte do nome. Ex.: apagar tarefa pagar o boleto',
  pickHeaderTask: 'Qual tarefa? Responda com o número:',
  askChangeTask: 'O que mudar? título lavar o carro, data 12/12 ou sem data. Ex.: título pagar o aluguel',
  askTaskTitle: 'Qual o nome da tarefa? Ex.: pagar o boleto.',
  taskNotFound: 'Não achei tarefa com isso.',
  taskGone: 'Não encontrei mais essa tarefa.',
  taskChanged: 'Essa tarefa mudou desde que você escolheu; refaça a busca.',
  taskAlreadyDone: 'Essa tarefa já está concluída.',
  changeNotUnderstoodTask: 'Não entendi a mudança. Use: título lavar o carro, data 12/12 ou sem data.',
  titleShort: `O nome precisa ter pelo menos ${TASK_TITLE_MIN} letras.`,
  titleLong: `O nome passou de ${TASK_TITLE_MAX} letras. Use um texto menor.`,
  dateInvalid: 'Essa data não existe. Use dd/mm ou dd/mm/aaaa, ex.: 12/12.',
  /** Apagar leva as subtarefas junto (semântica da tela: deleteMany em cascata). */
  taskDeleteNote: 'As subtarefas vão junto.',
  /** Recorrência da tela: concluir uma tarefa recorrente cria a próxima. */
  recurringNote: 'Ela se repete: ao concluir, a próxima é criada.',
  nothingToChange: 'Nada para mudar aí.',
  editConfirm: 'Responda confirmar para salvar ou cancelar.',
  createConfirm: 'Responda confirmar para criar ou cancelar.',
  completeConfirm: 'Responda confirmar para concluir ou cancelar.',
  // Mesmo texto dos 8a/8b (o prefixo do motor usa TX_REPLIES.deleteNeedsWord; a prévia repete os dois).
  deleteWarning: 'Isto apaga de vez e não dá para desfazer.',
  deleteNeedsWord: 'Para apagar, responda apagar.',
} as const;

/** Textos das leituras de tarefa (contrato 12.2, D4): cabeçalho por modo e lista vazia. */
export const TASK_READ_TEXT = {
  headerAll: 'Suas tarefas:',
  headerToday: 'Para hoje:',
  headerOverdue: 'Tarefas atrasadas:',
  headerDone: 'Tarefas concluídas:',
  emptyAll: 'Nenhuma tarefa pendente.',
  emptyToday: 'Nada para hoje.',
  emptyOverdue: 'Nenhuma tarefa atrasada.',
  emptyDone: 'Nenhuma tarefa concluída ainda.',
  moreSuffix: 'outras',
} as const;

export const TASK_STATUS_PT = {
  PENDING: 'pendente',
  IN_PROGRESS: 'em andamento',
  DONE: 'concluída',
  CANCELLED: 'cancelada',
} as const;

/** Tarefa candidata, com updatedAt para o conflito (padrão 8b). dueDate 'AAAA-MM-DD' ou null. */
export interface TaskCandidate {
  id: string;
  title: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
  dueDate: string | null;
  isRecurring: boolean;
  updatedAt: Date;
}

/** Data em dd/mm (a mesma forma da linha do 8b: sem preposição). */
export function formatTaskDate(ymd: string): string {
  const [, month, day] = ymd.split('-');
  return `${day}/${month}`;
}

/** 'hoje' quando bate com o dia de quem fala; atrasada quando passou; senão dd/mm. */
export function taskDateLabel(dueDate: string | null, today: string): string {
  if (dueDate === null) return 'sem data';
  if (dueDate === today) return 'hoje';
  if (dueDate < today) return `atrasada (${formatTaskDate(dueDate)})`;
  return formatTaskDate(dueDate);
}

export function formatTaskLine(index: number, task: TaskCandidate, today: string): string {
  const extra = task.status === 'PENDING' || task.status === 'IN_PROGRESS' ? '' : ` · ${TASK_STATUS_PT[task.status]}`;
  return `${index + 1}) ${task.title} · ${taskDateLabel(task.dueDate, today)}${extra}`;
}

export function describeTask(task: TaskCandidate, today: string): string {
  return `${task.title} · ${taskDateLabel(task.dueDate, today)}`;
}

/** Casa termo (sem acento e caixa) com o título da tarefa — mesma regra dos 8a/8b. */
export function matchesTaskTitle(title: string, term: string): boolean {
  return normalize(title).includes(term);
}

/** Resposta sem a palavra "tarefa" ("terminei pagar o boleto"): só título EXATO (contrato 12.2, D2). */
export function taskTitleEquals(title: string, term: string): boolean {
  return normalize(title) === term;
}

/**
 * Mudança pedida em uma mensagem na etapa de editar (contrato 12.2, D5): título/nome, data, sem data.
 * Uma mudança por mensagem, como no 8a/8b.
 */
export type TaskChangeParse =
  | { ok: true; field: 'title'; text: string }
  | { ok: true; field: 'dueDate'; ymd: string | null }
  | { ok: false; text: string };

export function parseTaskChange(value: string, today: string): TaskChangeParse {
  const trimmed = value.trim();
  const phrase = normalize(trimmed);
  if (phrase === 'sem data') return { ok: true, field: 'dueDate', ymd: null };
  const space = trimmed.search(/\s/);
  const key = normalizeWord(space === -1 ? trimmed : trimmed.slice(0, space));
  const rest = space === -1 ? '' : trimmed.slice(space).trim();

  if (key === 'titulo' || key === 'nome') {
    if (rest.length < TASK_TITLE_MIN) return { ok: false, text: TASK_REPLIES.titleShort };
    if (rest.length > TASK_TITLE_MAX) return { ok: false, text: TASK_REPLIES.titleLong };
    return { ok: true, field: 'title', text: rest };
  }
  if (key === 'data' || key === 'para' || key === 'prazo') {
    const date = parseDateToken(rest, today);
    if (date === null) return { ok: false, text: TASK_REPLIES.changeNotUnderstoodTask };
    if (date.kind === 'INVALID') return { ok: false, text: TASK_REPLIES.dateInvalid };
    return { ok: true, field: 'dueDate', ymd: date.ymd };
  }
  return { ok: false, text: TASK_REPLIES.changeNotUnderstoodTask };
}

export function isTaskChangeDraft(draft: unknown): draft is TaskChangeDraft {
  return (draft as { kind?: string } | null)?.kind === 'TASK_CHANGE';
}

/** Prévia neutra (contrato 12.2, D8) da tarefa nova: nome e data, sem tom. */
export function taskDraftText(draft: { title: string | null; dueDate: string | null }, today: string): string {
  const described = draft.title === null ? 'a informar' : `${draft.title} · ${taskDateLabel(draft.dueDate, today)}`;
  return [`Criar tarefa: ${described}.`, TASK_REPLIES.createConfirm].join('\n');
}

/** Rascunho de tarefa nova (12.2): data null = "sem data" é estado normal (contrato D3). */
export function isTaskDraft(draft: unknown): draft is { kind: 'TASK' } {
  return (draft as { kind?: string } | null)?.kind === 'TASK';
}
