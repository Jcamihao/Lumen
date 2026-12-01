import { matchIntent } from './intent.matcher';

/** Lacunas do bot (contrato 12.4): leituras novas e escritas de cartão, retirada e histórico. */
describe('lacunas do bot (12.4)', () => {
  it.each([
    ['meus insights', 'insights'],
    ['o que o lumen viu', 'insights'],
    ['o que o lumen andou vendo', 'insights'],
    ['listar insights', 'insights'],
    ['minha previsao', 'forecast'],
    ['minha previsão', 'forecast'],
    ['previsao', 'forecast'],
    ['previsao do saldo', 'forecast'],
    ['como vai fechar o mes', 'forecast'],
    ['como fecha o mês', 'forecast'],
    ['ultimos lancamentos', 'recent_transactions'],
    ['meus ultimos lancamentos', 'recent_transactions'],
    ['lancamentos recentes', 'recent_transactions'],
  ])('"%s" lê %s', (text, intent) => {
    expect(matchIntent(text)).toEqual({ intent });
  });

  it('"meus avisos" continua sendo dos alertas (12.3), insights não rouba a palavra', () => {
    expect(matchIntent('meus avisos')).toEqual({ intent: 'alerts' });
  });

  it.each([
    ['historico de aportes', ''],
    ['historico de aportes da meta viagem', 'viagem'],
    ['histórico da meta viagem', 'viagem'],
    ['aportes da meta viagem', 'viagem'],
    ['aportes na meta viagem', 'viagem'],
    ['quem guardou', ''],
    ['quem guardou na viagem', 'viagem'],
  ])('"%s" vira goal_history com corpo "%s"', (text, body) => {
    expect(matchIntent(text)).toEqual({ intent: 'goal_history', body });
  });

  it('"historico de gastos" fica com o corpo (o motor decide), não é gasto do mês', () => {
    expect(matchIntent('historico de gastos')).toEqual({ intent: 'goal_history', body: 'gastos' });
  });

  it.each([
    ['retirar 200 da meta viagem', '200 da meta viagem'],
    ['retirei 50 da viagem', '50 da viagem'],
    ['tirar 100 da meta viagem', '100 da meta viagem'],
    ['saquei 30 da caixinha', '30 da caixinha'],
    ['retirar da meta viagem', 'da meta viagem'],
  ])('"%s" vira withdraw_goal com corpo "%s"', (text, body) => {
    expect(matchIntent(text)).toEqual({ intent: 'withdraw_goal', body });
  });

  it('"tirar limite do cartao" continua limpando o teto (não é retirada de meta)', () => {
    expect(matchIntent('tirar limite do cartao')).toEqual({ intent: 'clear_credit_limit', body: 'do cartao' });
  });

  it('"tirar teto do nubank" não vira retirada de meta (guarda do token seguinte)', () => {
    const match = matchIntent('tirar teto do nubank');
    expect(match === null || match.intent !== 'withdraw_goal').toBe(true);
  });

  it('"retirar 20 da meta viagem zeta" (6 palavras) é o limite aceito', () => {
    expect(matchIntent('retirar 20 da meta viagem zeta')).toEqual({ intent: 'withdraw_goal', body: '20 da meta viagem zeta' });
  });

  it('"limpar teto do nubank" continua limpando o teto', () => {
    expect(matchIntent('limpar teto do nubank')).toEqual({ intent: 'clear_credit_limit', body: 'do nubank' });
  });

  it('"colocar 50 na viagem" continua sendo aporte', () => {
    expect(matchIntent('colocar 50 na viagem')).toEqual({ intent: 'contribute_goal', body: '50 na viagem' });
  });

  it.each([
    ['definir nubank como cartao padrao', 'nubank'],
    ['tornar nubank o padrão', 'nubank'],
    ['quero o nubank como padrão', 'nubank'],
    ['definir como padrao o cartao nubank', 'nubank'],
  ])('"%s" vira set_default_card com corpo "%s"', (text, body) => {
    expect(matchIntent(text)).toEqual({ intent: 'set_default_card', body });
  });

  it('"cartao nubank" sozinho continua sendo a leitura do 9b-2', () => {
    expect(matchIntent('cartao nubank')).toEqual({ intent: 'credit_card', cardTerm: 'nubank' });
  });

  it.each([
    ['qual meu cartao padrao'],
    ['quais cartoes'],
    ['quero ver meu cartao padrao'],
  ])('"%s" não vira escrita de padrão', (text) => {
    const match = matchIntent(text);
    expect(match === null || match.intent !== 'set_default_card').toBe(true);
  });

  it.each([
    ['arquivar nubank', 'nubank'],
    ['arquivar o cartao nubank', 'nubank'],
    ['arquiva o nubank', 'nubank'],
    ['arquive o cartao roxo', 'roxo'],
  ])('"%s" vira archive_card com corpo "%s"', (text, body) => {
    expect(matchIntent(text)).toEqual({ intent: 'archive_card', body });
  });

  it('"arquivar" não conflita com apagar lançamento', () => {
    expect(matchIntent('apagar lancamento mercado')).toEqual({ intent: 'delete_transaction', body: 'mercado' });
  });
});
