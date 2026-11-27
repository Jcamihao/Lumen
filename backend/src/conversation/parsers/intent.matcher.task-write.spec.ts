import { matchIntent } from './intent.matcher';

/** Contrato 12.2, D2: vocabulário de tarefas no bot. Só o que a fase faz; o resto cai como caía. */
describe('comandos de tarefa (12.2)', () => {
  it('criar tarefa com e sem nome', () => {
    expect(matchIntent('criar tarefa pagar luz')).toMatchObject({ intent: 'create_task', body: 'pagar luz' });
    expect(matchIntent('nova tarefa comprar pão')).toMatchObject({ intent: 'create_task', body: 'comprar pão' });
    expect(matchIntent('criar tarefa')).toMatchObject({ intent: 'create_task', body: '' });
  });

  it('concluir com a palavra "tarefa" busca por parte do nome', () => {
    expect(matchIntent('concluir tarefa pagar luz')).toMatchObject({ intent: 'complete_task', body: 'pagar luz' });
    expect(matchIntent('concluir tarefa')).toMatchObject({ intent: 'complete_task', body: '' });
    expect(matchIntent('concluir tarefa pagar luz')).not.toHaveProperty('strict');
  });

  it('concluir sem a palavra "tarefa" é busca EXATA (strict) e não engole número', () => {
    expect(matchIntent('conclui pagar luz')).toMatchObject({ intent: 'complete_task', body: 'pagar luz', strict: true });
    expect(matchIntent('terminei lavar o carro')).toMatchObject({ intent: 'complete_task', body: 'lavar o carro', strict: true });
    expect(matchIntent('completei pagar luz')).toMatchObject({ intent: 'complete_task', strict: true });
    expect(matchIntent('fiz pagar luz')).toMatchObject({ intent: 'complete_task', strict: true });
    // corpo com número sem a palavra "tarefa" é provável lançamento, não título: fica com o 8a/3a.
    expect(matchIntent('fiz 50 no mercado')?.intent).not.toBe('complete_task');
    expect(matchIntent('completei 2')?.intent).not.toBe('complete_task');
    // "concluir" sozinho é ambíguo: não abre rascunho de tarefa.
    expect(matchIntent('concluir')?.intent).not.toBe('complete_task');
  });

  it('editar e apagar EXIGEM a palavra "tarefa" (sem ela, o substantivo é do 8a)', () => {
    expect(matchIntent('editar tarefa pagar luz')).toMatchObject({ intent: 'edit_task', body: 'pagar luz' });
    expect(matchIntent('apagar tarefa pagar luz')).toMatchObject({ intent: 'delete_task', body: 'pagar luz' });
    expect(matchIntent('editar tarefa')).toMatchObject({ intent: 'edit_task', body: '' });
    expect(matchIntent('apagar tarefa')).toMatchObject({ intent: 'delete_task', body: '' });
    expect(matchIntent('editar pagar luz')?.intent).not.toBe('edit_task');
    expect(matchIntent('apagar pagar luz')?.intent).not.toBe('delete_task');
  });

  it('não rouba os outros domínios', () => {
    expect(matchIntent('editar meta viagem')?.intent).toBe('edit_goal');
    expect(matchIntent('apagar meta viagem')?.intent).toBe('delete_goal');
    expect(matchIntent('mudar limite do nubank 2000')?.intent).toBe('set_credit_limit');
    expect(matchIntent('renomear cartão nubank para itaú')?.intent).toBe('rename_card');
    // "renomear tarefa ..." não vira renomeação de cartão (tarefa está na lista de bloqueio).
    expect(matchIntent('renomear tarefa x para y')?.intent).not.toBe('rename_card');
  });

  it('pergunta não é comando', () => {
    expect(matchIntent('criar tarefa pagar luz?')?.intent).not.toBe('create_task');
    expect(matchIntent('concluir tarefa pagar luz?')?.intent).not.toBe('complete_task');
  });

  it('comprimento: comando curto; texto corrido não', () => {
    expect(matchIntent('concluir tarefa ' + 'palavra '.repeat(20).trim())?.intent).not.toBe('complete_task');
  });
});

describe('consultas de tarefa (12.2, D4)', () => {
  it('as quatro consultas', () => {
    expect(matchIntent('minhas tarefas')?.intent).toBe('tasks');
    expect(matchIntent('tarefas')?.intent).toBe('tasks');
    expect(matchIntent('tarefas pendentes')?.intent).toBe('tasks');
    expect(matchIntent('tarefas de hoje')?.intent).toBe('tasks_today');
    expect(matchIntent('o que tenho pra hoje')?.intent).toBe('tasks_today');
    expect(matchIntent('tarefas atrasadas')?.intent).toBe('tasks_overdue');
    expect(matchIntent('tarefas vencidas')?.intent).toBe('tasks_overdue');
    expect(matchIntent('tarefas concluídas')?.intent).toBe('tasks_done');
    expect(matchIntent('tarefas feitas')?.intent).toBe('tasks_done');
  });

  it('pergunta longa fica com a IA, não com a consulta', () => {
    expect(matchIntent('você não acha que minhas tarefas estão demais essa semana?')).toBeNull();
  });
});
