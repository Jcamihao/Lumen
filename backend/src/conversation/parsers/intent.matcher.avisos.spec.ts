import { matchIntent } from './intent.matcher';

/**
 * Matcher de Avisos e Conta (contrato 12.3, D1): as frases novas e — igual à 12.2 — as ambiguidades
 * que NÃO podem casar ("li a fatura" sem a palavra alerta, "marcar todos" sozinho, "editar X" sem substantivo).
 */

describe('lembretes', () => {
  it('ler', () => {
    expect(matchIntent('meus lembretes')).toEqual({ intent: 'reminders' });
    expect(matchIntent('listar lembretes')).toEqual({ intent: 'reminders' });
    expect(matchIntent('lembretes')).toEqual({ intent: 'reminders' });
    expect(matchIntent('meus lembretes agendados')).toEqual({ intent: 'reminders' });
  });

  it('criar com e sem corpo', () => {
    expect(matchIntent('criar lembrete pagar luz')).toEqual({ intent: 'create_reminder', body: 'pagar luz' });
    expect(matchIntent('novo lembrete')).toEqual({ intent: 'create_reminder', body: '' });
    expect(matchIntent('criar lembrete pagar luz 12/12')).toEqual({ intent: 'create_reminder', body: 'pagar luz 12/12' });
  });

  it('editar e apagar exigem a palavra lembrete', () => {
    expect(matchIntent('editar lembrete pagar luz')).toEqual({ intent: 'edit_reminder', body: 'pagar luz' });
    expect(matchIntent('excluir o lembrete pagar luz')).toEqual({ intent: 'delete_reminder', body: 'pagar luz' });
    // Sem a palavra, o corpo solto pertence ao 8a (lançamento) ou a nada — nunca a um lembrete.
    expect(matchIntent('editar pagar luz')?.intent).not.toBe('edit_reminder');
    expect(matchIntent('apagar pagar luz')?.intent).not.toBe('delete_reminder');
    // A palavra da 12.2 continua sendo da 12.2.
    expect(matchIntent('apagar tarefa pagar luz')?.intent).toBe('delete_task');
  });

  it('pergunta não vira comando', () => {
    expect(matchIntent('criar lembrete?')).toBe(null);
  });
});

describe('alertas', () => {
  it('ler', () => {
    expect(matchIntent('meus alertas')).toEqual({ intent: 'alerts' });
    expect(matchIntent('minhas notificações')).toEqual({ intent: 'alerts' });
    expect(matchIntent('meus avisos')).toEqual({ intent: 'alerts' });
  });

  it('marcar um exige a palavra e aceita "como lido" de qualquer lado', () => {
    expect(matchIntent('marcar alerta fatura')).toEqual({ intent: 'mark_alert', body: 'fatura' });
    expect(matchIntent('li o alerta fatura')).toEqual({ intent: 'mark_alert', body: 'fatura' });
    expect(matchIntent('marcar aviso fatura')).toEqual({ intent: 'mark_alert', body: 'fatura' });
    expect(matchIntent('marcar alerta como lido fatura')).toEqual({ intent: 'mark_alert', body: 'fatura' });
    expect(matchIntent('marcar alerta fatura como lido')).toEqual({ intent: 'mark_alert', body: 'fatura' });
    expect(matchIntent('marcar alerta')).toEqual({ intent: 'mark_alert', body: '' });
  });

  it('sem a palavra alerta não marca nada', () => {
    expect(matchIntent('li a fatura')).toBe(null);
    expect(matchIntent('marcar fatura')).toBe(null);
    // "marcar tarefa X" não é alerta (nem tarefa: o matcher de tarefa não usa "marcar").
    expect(matchIntent('marcar tarefa x')).toBe(null);
  });

  it('marcar todos exige o substantivo', () => {
    expect(matchIntent('marcar todos os alertas')).toEqual({ intent: 'mark_all_alerts' });
    expect(matchIntent('li todos os avisos')).toEqual({ intent: 'mark_all_alerts' });
    expect(matchIntent('li todas as notificações')).toEqual({ intent: 'mark_all_alerts' });
    expect(matchIntent('marcar todos')).toBe(null);
    expect(matchIntent('marcar todos os lançamentos')).toBe(null);
  });
});

describe('conta', () => {
  it('consulta de plano', () => {
    expect(matchIntent('meu plano')).toEqual({ intent: 'my_plan' });
    expect(matchIntent('qual meu plano')).toEqual({ intent: 'my_plan' });
    expect(matchIntent('que plano eu tenho')).toEqual({ intent: 'my_plan' });
    expect(matchIntent('meus limites')).toEqual({ intent: 'my_plan' });
  });

  it('mudar plano cai na instrução de ir à tela (D6)', () => {
    expect(matchIntent('mudar de plano')).toEqual({ intent: 'plan_change' });
    expect(matchIntent('quero mudar de plano')).toEqual({ intent: 'plan_change' });
    expect(matchIntent('cancelar assinatura')).toEqual({ intent: 'plan_change' });
  });
});

describe('feedback e bug', () => {
  it('verbo escolhe o tipo; corpo com texto livre e "?" é bem-vindo', () => {
    expect(matchIntent('feedback adorei o app')).toEqual({ intent: 'send_feedback', feedbackType: 'FEEDBACK', body: 'adorei o app' });
    expect(matchIntent('comentário faltou escuro')).toEqual({ intent: 'send_feedback', feedbackType: 'FEEDBACK', body: 'faltou escuro' });
    expect(matchIntent('feedback')).toEqual({ intent: 'send_feedback', feedbackType: 'FEEDBACK', body: '' });
    expect(matchIntent('reportar bug o saldo não bate')).toEqual({ intent: 'send_feedback', feedbackType: 'BUG_REPORT', body: 'o saldo não bate' });
    expect(matchIntent('relatar um bug o botão travar?')).toEqual({ intent: 'send_feedback', feedbackType: 'BUG_REPORT', body: 'o botão travar?' });
  });
});

describe('não canibaliza o que já era dos outros', () => {
  it('as frases das fases anteriores continuam no lugar', () => {
    expect(matchIntent('minhas tarefas')?.intent).toBe('tasks');
    expect(matchIntent('criar tarefa pagar luz')?.intent).toBe('create_task');
    expect(matchIntent('meu limite')?.intent).not.toBe('my_plan');
    expect(matchIntent('definir limite do cartão 5000')?.intent).toBe('set_credit_limit');
    expect(matchIntent('limite do cartão 5000')?.intent).toBe('credit_card');
  });
});
