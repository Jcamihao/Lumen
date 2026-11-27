import {
  TASK_REPLIES,
  describeTask,
  formatTaskLine,
  isTaskChangeDraft,
  isTaskDraft,
  matchesTaskTitle,
  parseTaskChange,
  taskDateLabel,
  taskDraftText,
  taskTitleEquals,
  type TaskCandidate,
} from './task-change';

const TODAY = '2026-11-15';

const candidate = (overrides: Partial<TaskCandidate> = {}): TaskCandidate => ({
  id: 't1',
  title: 'Pagar luz',
  status: 'PENDING',
  dueDate: null,
  isRecurring: false,
  updatedAt: new Date('2026-11-10T10:00:00.000Z'),
  ...overrides,
});

describe('datas da tarefa (12.2)', () => {
  it('sem data, hoje, atrasada e dd/mm', () => {
    expect(taskDateLabel(null, TODAY)).toBe('sem data');
    expect(taskDateLabel('2026-11-15', TODAY)).toBe('hoje');
    expect(taskDateLabel('2026-11-10', TODAY)).toBe('atrasada (10/11)');
    expect(taskDateLabel('2026-12-05', TODAY)).toBe('05/12');
  });

  it('linha numerada: pendente sem sufixo, concluída com status', () => {
    expect(formatTaskLine(0, candidate(), TODAY)).toBe('1) Pagar luz · sem data');
    expect(formatTaskLine(1, candidate({ title: 'Regar', dueDate: '2026-11-15' }), TODAY)).toBe('2) Regar · hoje');
    expect(formatTaskLine(0, candidate({ status: 'DONE' }), TODAY)).toBe('1) Pagar luz · sem data · concluída');
    expect(formatTaskLine(0, candidate({ status: 'IN_PROGRESS', dueDate: '2026-11-01' }), TODAY)).toBe('1) Pagar luz · atrasada (01/11)');
  });

  it('descrição do alvo na prévia', () => {
    expect(describeTask(candidate({ dueDate: '2026-11-15' }), TODAY)).toBe('Pagar luz · hoje');
  });
});

describe('busca por título (12.2, D2)', () => {
  it('sem acento e caixa, contém vs exato', () => {
    expect(matchesTaskTitle('Pagar a LUZ', 'pagar a luz')).toBe(true);
    expect(matchesTaskTitle('Pagar a luz da casa', 'luz')).toBe(true);
    expect(matchesTaskTitle('Pagar a luz', 'luz')).toBe(true);
    expect(taskTitleEquals('Pagar a Luz', 'pagar a luz')).toBe(true);
    expect(taskTitleEquals('Pagar a luz da casa', 'luz')).toBe(false);
  });
});

describe('mudança na etapa de editar (12.2, D5)', () => {
  it('título e nome aceitam o mesmo campo', () => {
    expect(parseTaskChange('título lavar o carro', TODAY)).toEqual({ ok: true, field: 'title', text: 'lavar o carro' });
    expect(parseTaskChange('nome lavar o carro', TODAY)).toEqual({ ok: true, field: 'title', text: 'lavar o carro' });
  });

  it('data, para e prazo com as formas do parser (12.0b: sem "amanhã")', () => {
    expect(parseTaskChange('data 12/12', TODAY)).toEqual({ ok: true, field: 'dueDate', ymd: '2026-12-12' });
    expect(parseTaskChange('prazo 05/01/2027', TODAY)).toEqual({ ok: true, field: 'dueDate', ymd: '2027-01-05' });
    expect(parseTaskChange('para hoje', TODAY)).toEqual({ ok: true, field: 'dueDate', ymd: TODAY });
    expect(parseTaskChange('sem data', TODAY)).toEqual({ ok: true, field: 'dueDate', ymd: null });
  });

  it('recusas: título curto ou longo, data inválida, palavra desconhecida', () => {
    expect(parseTaskChange('título x', TODAY)).toEqual({ ok: false, text: TASK_REPLIES.titleShort });
    expect(parseTaskChange(`título ${'a'.repeat(201)}`, TODAY)).toEqual({ ok: false, text: TASK_REPLIES.titleLong });
    expect(parseTaskChange('data 32/12', TODAY)).toEqual({ ok: false, text: TASK_REPLIES.dateInvalid });
    expect(parseTaskChange('data amanhã', TODAY)).toEqual({ ok: false, text: TASK_REPLIES.changeNotUnderstoodTask });
    expect(parseTaskChange('valor 50', TODAY)).toEqual({ ok: false, text: TASK_REPLIES.changeNotUnderstoodTask });
  });
});

describe('prévia da tarefa nova e guardas de tipo', () => {
  it('nome e data na prévia (tom sempre neutro, D8)', () => {
    expect(taskDraftText({ title: 'Pagar luz', dueDate: null }, TODAY)).toBe(`Criar tarefa: Pagar luz · sem data.\n${TASK_REPLIES.createConfirm}`);
    expect(taskDraftText({ title: 'Pagar luz', dueDate: TODAY }, TODAY)).toContain('Pagar luz · hoje');
    expect(taskDraftText({ title: null, dueDate: null }, TODAY)).toContain('a informar');
  });

  it('isTaskChangeDraft e isTaskDraft só aceitam o próprio kind', () => {
    expect(isTaskChangeDraft({ kind: 'TASK_CHANGE' })).toBe(true);
    expect(isTaskChangeDraft({ kind: 'GOAL_CHANGE' })).toBe(false);
    expect(isTaskChangeDraft(null)).toBe(false);
    expect(isTaskDraft({ kind: 'TASK' })).toBe(true);
    expect(isTaskDraft({ kind: 'GOAL' })).toBe(false);
    expect(isTaskDraft(undefined)).toBe(false);
  });
});
