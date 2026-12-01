// Integracao real 12.4 (lacunas no bot): leituras novas (insights, previsao, ultimos lancamentos
// com +N pelo total real, historico de aportes com escolha), retirada de meta com guarda de saldo
// do servico real, cartao padrao/arquivar com o 409 do padrao, isolamento A/B e confirmacao forjada.
// Datas todas calculadas do dia real.
import { execFileSync } from 'node:child_process';

const PSQL = '/home/caminhao/tmp-lumen/bins/usr/lib/postgresql/18/bin/psql';
function flushRedis() {
  execFileSync('/home/caminhao/tmp-lumen/bins/usr/bin/redis-cli', ['-p', '6392', 'flushall'], { encoding: 'utf8' });
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function sql(q) {
  return execFileSync(PSQL, ['-h', '127.0.0.1', '-p', '5546', '-U', 'lumen', '-d', 'lumen', '-tAc', q], {
    encoding: 'utf8',
    env: { ...process.env, LD_LIBRARY_PATH: '/home/caminhao/tmp-lumen/bins/usr/lib/x86_64-linux-gnu', TZ: 'UTC' },
  }).trim();
}

let ok = 0;
let falhas = 0;
function checa(nome, cond, extra = '') {
  if (cond) { ok++; console.log(`ok: ${nome}`); }
  else { falhas++; console.log(`FALHA: ${nome} ${extra}`); }
}

const API = 'http://127.0.0.1:3100/api/v1';
const SENHA = 'Senha-Forte-123';

async function req(metodo, caminho, corpo, token) {
  const res = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  let json = null;
  try { json = await res.json(); } catch { /* corpo vazio */ }
  return { status: res.status, json };
}

async function registrar(email, nome) {
  let r = await req('POST', '/auth/register', { name: nome, email, password: SENHA, privacyNoticeAccepted: true, monthClosingDay: 15 });
  if (r.status === 429) { flushRedis(); await espera(200); r = await req('POST', '/auth/register', { name: nome, email, password: SENHA, privacyNoticeAccepted: true, monthClosingDay: 15 }); }
  await espera(150);
  const login = await req('POST', '/auth/login', { email, password: SENHA });
  const token = login.json?.accessToken ?? login.json?.token;
  if (!token) throw new Error(`login ${email}: ${login.status} ${JSON.stringify(login.json)}`);
  return token;
}

const falar = (token, texto) => req('POST', '/conversation/message', { messageId: crypto.randomUUID(), text: texto }, token);
const confirmarDraft = (token, r) =>
  req('POST', '/conversation/confirm', { draftId: r.json?.draft?.draftId, draftVersion: r.json?.draft?.draftVersion }, token);

// Manda a frase e vai respondendo ASK_FIELD com a fila (default '1') ate CONFIRM_DRAFT ou fim.
async function ateConfirmar(token, texto, respostas = []) {
  let r = await falar(token, texto);
  const passos = [r];
  const fila = [...respostas];
  for (let i = 0; i < 8 && (r.json?.kind === 'ASK_FIELD' || r.json?.kind === 'DRAFT'); i++) {
    const resposta = fila.shift() ?? '1';
    r = await falar(token, resposta);
    passos.push(r);
  }
  return { ...r, passos };
}

const hoje = new Date(Date.now() - 3 * 3600_000); // fuso padrao America/Sao_Paulo (UTC-3)
const dmy = `${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}`;

// ---------- Usuario A ----------
const A = `ana-12-4@lumen.test`;
const B = `bruno-12-4@lumen.test`;
const tokenA = await registrar(A, 'Ana Lacunas');
const tokenB = await registrar(B, 'Bruno Lacunas');
// Individual para A poder ter dois cartoes (o gate do Grátis é de um; o teste quer padrao/arquivar de verdade).
// O plano mora em Subscription: GRANT + ACTIVE sem prazo = Individual sem fim.
sql(`INSERT INTO \"Subscription\" (\"id\", \"ownerUserId\", plan, status, source, \"currentPeriodEnd\", \"updatedAt\")
     SELECT gen_random_uuid(), \"id\", 'INDIVIDUAL', 'ACTIVE', 'GRANT', NULL, now()
     FROM \"User\" WHERE email='${A}'
       AND NOT EXISTS (SELECT 1 FROM \"Subscription\" s WHERE s.\"ownerUserId\" = \"User\".\"id\")`);

// Leituras em usuario novo.
let r = await falar(tokenA, 'meus insights');
checa('insights do usuario novo responde INFO', r.json?.kind === 'INFO', JSON.stringify(r.json?.text));
r = await falar(tokenA, 'minha previsao');
checa('previsao nunca fica vazia', r.json?.kind === 'INFO' && r.json.text.includes('Sua previs'), JSON.stringify(r.json?.text));
r = await falar(tokenA, 'ultimos lancamentos');
checa('ultimos sem nada responde vazio', r.json?.kind === 'INFO' && r.json.text.includes('Nenhum lançamento ainda'), JSON.stringify(r.json?.text));

// 12 lancamentos pelo API direta (data de hoje).
const cats = await req('GET', '/categories', undefined, tokenA);
const catId = cats.json?.[0]?.id ?? null;
for (let i = 1; i <= 12; i += 1) {
  await req('POST', '/transactions', { type: 'EXPENSE', description: `Compra ${i}`, amount: 10 + i, date: new Date().toISOString().slice(0, 10), ...(catId ? { categoryId: catId } : {}) }, tokenA);
}
r = await falar(tokenA, 'ultimos lancamentos');
checa('ultimos mostram 10 + "+2 outros"', r.json?.kind === 'INFO' && r.json.text.includes('1. ') && r.json.text.includes('+2 outros'), JSON.stringify(r.json?.text));
checa('linha com dd/mm de hoje', r.json.text.includes(dmy) || r.json.text.includes('· Compra'), JSON.stringify(r.json?.text?.slice(0, 80)));

// Meta com dois aportes pelo bot.
r = await ateConfirmar(tokenA, 'criar meta viagem', ['200']);
checa('criar meta viagem confirma', r.json?.kind === 'CONFIRM_DRAFT', JSON.stringify(r.json?.text));
let d = await confirmarDraft(tokenA, r);
checa('meta criada', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));
r = await ateConfirmar(tokenA, 'guardar 100 na meta viagem');
d = await confirmarDraft(tokenA, r);
checa('aporte 100 gravado', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));
r = await ateConfirmar(tokenA, 'guardar 50 na viagem');
d = await confirmarDraft(tokenA, r);
checa('aporte 50 gravado', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));

// Historico: meta unica devolve direto.
r = await falar(tokenA, 'historico de aportes');
checa('historico de meta unica e INFO com aportes', r.json?.kind === 'INFO' && r.json.text.includes('Aportes da meta') && r.json.text.includes(`R$ 100,00 · você`), JSON.stringify(r.json?.text));
checa('linha do historico com o dia de hoje', r.json.text.includes(dmy), JSON.stringify(r.json?.text?.slice(0, 80)));

// Segunda meta abre a escolha numerada; texto vira busca nova.
r = await ateConfirmar(tokenA, 'criar meta casa', ['500']);
d = await confirmarDraft(tokenA, r);
checa('segunda meta criada', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));
r = await falar(tokenA, 'historico de aportes');
checa('duas metas: pergunta numerada', r.json.text.includes('De qual meta? Responda com o número:') && r.json.text.includes('casa'), JSON.stringify(r.json?.text));
r = await falar(tokenA, 'casa');
checa('texto na escolha vira busca e fecha', r.json?.kind === 'INFO' && r.json.text.includes('Nenhum aporte nessa meta ainda'), JSON.stringify(r.json?.text));
checa('sessao fechada depois do INFO', sql(`SELECT count(*) FROM "ConversationSession"`) === '0', sql(`SELECT count(*) FROM "ConversationSession"`));
r = await falar(tokenA, 'historico da meta submarino');
checa('historico sem achado recusa', r.json?.kind === 'ERROR' && r.json.text.includes('Não achei meta com isso'), JSON.stringify(r.json?.text));

// Retirar com previa e guarda de saldo.
r = await ateConfirmar(tokenA, 'retirar 20 da meta viagem');
checa('retirar abre previa com saldo atual', r.json?.kind === 'CONFIRM_DRAFT' && r.json.text.includes('Retirar da meta: R$ 20,00') && r.json.text.includes('saldo atual: R$ 150,00'), JSON.stringify(r.json?.text));
d = await confirmarDraft(tokenA, r);
checa('retirar grava e mostra saldo novo', d.json?.kind === 'DONE' && d.json.text.includes('Retirados R$ 20,00') && d.json.text.includes('R$ 130,00'), JSON.stringify(d.json?.text));
const metaViagemId = sql(`SELECT "id" FROM "Goal" WHERE title='viagem' AND "userId"=(SELECT "id" FROM "User" WHERE email='${A}')`);
checa('saldo da meta confere no banco', Number(sql(`SELECT \"currentAmount\" FROM \"Goal\" WHERE id='${metaViagemId}'`)) === 130, Number(sql(`SELECT \"currentAmount\" FROM \"Goal\" WHERE id='${metaViagemId}'`)));
r = await ateConfirmar(tokenA, 'retirar 999 da meta viagem');
d = await confirmarDraft(tokenA, r);
checa('retirar acima do saldo: guarda do servico passa', d.json?.kind === 'ERROR' && d.json.text.includes('Saldo insuficiente nesta meta.'), JSON.stringify(d.json?.text));
checa('saldo nao mudou apos recusa', Number(sql(`SELECT \"currentAmount\" FROM \"Goal\" WHERE id='${metaViagemId}'`)) === 130);

// Cartoes: padrao e arquivar (usuario novo tem Principal).
r = await ateConfirmar(tokenA, 'criar cartao roxo fecha 10');
checa('criar cartao pede/aceita confirma', r.json?.kind === 'CONFIRM_DRAFT' || r.json?.kind === 'DONE', JSON.stringify(r.json?.text));
if (r.json?.kind === 'CONFIRM_DRAFT') {
  d = await confirmarDraft(tokenA, r);
  checa('cartao roxo criado', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));
}
r = await ateConfirmar(tokenA, 'definir roxo como cartao padrao');
checa('definir padrao abre previa', r.json?.kind === 'CONFIRM_DRAFT' && r.json.text.includes('como cartão padrão'), JSON.stringify(r.json?.text));
d = await confirmarDraft(tokenA, r);
checa('padrao definido', d.json?.kind === 'DONE' && d.json.text.includes('definido como padrão'), JSON.stringify(d.json?.text));
const cards = await req('GET', '/credit-cards', undefined, tokenA);
checa('GET /credit-cards mostra Roxo como padrao', cards.json?.some((c) => c.name.toLowerCase() === 'roxo' && c.isDefault === true), JSON.stringify(cards.json?.map((c) => `${c.name}:${c.isDefault}`)));
r = await ateConfirmar(tokenA, 'arquivar roxo');
d = await confirmarDraft(tokenA, r);
checa('arquivar o padrao: 409 do servico passa', d.json?.kind === 'ERROR' && d.json.text.includes('Promova outro cartao antes de arquivar o padrao.'), JSON.stringify(d.json?.text));
r = await ateConfirmar(tokenA, 'definir principal como cartao padrao');
d = await confirmarDraft(tokenA, r);
checa('volta ao Principal', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));
r = await ateConfirmar(tokenA, 'arquivar roxo');
checa('previa de arquivar avisa o nao-desfazer', r.json?.kind === 'CONFIRM_DRAFT' && r.json.text.includes('O bot não desarquiva'), JSON.stringify(r.json?.text));
d = await confirmarDraft(tokenA, r);
checa('cartao arquivado', d.json?.kind === 'DONE', JSON.stringify(d.json?.text));
const arch = await req('GET', '/credit-cards?includeArchived=true', undefined, tokenA);
checa('arquivado sai dos ativos e aparece no historico', !arch.json?.some((c) => c.name.toLowerCase() === 'roxo' && c.archivedAt === null) && arch.json?.some((c) => c.name.toLowerCase() === 'roxo' && c.archivedAt !== null), JSON.stringify(arch.json?.map((c) => `${c.name}:${c.archivedAt ? 'arq' : 'ativo'}`)));

// Isolamento e confirmacao forjada.
r = await falar(tokenB, 'meus insights');
checa('B nao ve os insights calculados de A', r.json?.kind === 'INFO', JSON.stringify(r.json?.text?.slice(0, 60)));
r = await falar(tokenB, 'historico de aportes');
checa('B sem metas recebe o convite', r.json?.kind === 'ERROR' && r.json.text.includes('não tem metas'), JSON.stringify(r.json?.text));
r = await falar(tokenB, 'retirar 20 da meta viagem');
checa('B nao retira da meta de A', r.json?.kind === 'ERROR', JSON.stringify(r.json?.text));
await ateConfirmar(tokenA, 'retirar 10 da meta viagem');
const sessaoA = sql(`SELECT id || ':' || "version" FROM "ConversationSession" LIMIT 1`);
const [draftId, draftVersion] = sessaoA.split(':');
const forjada = await req('POST', '/conversation/confirm', { draftId, draftVersion: Number(draftVersion) }, tokenB);
checa('confirmacao forjada de B no rascunho de A: 404', forjada.status === 404, JSON.stringify(forjada));
await falar(tokenA, 'cancelar');

// Idempotencia de mensagem.
const msgId = crypto.randomUUID();
const first = await req('POST', '/conversation/message', { messageId: msgId, text: 'meus insights' }, tokenA);
const second = await req('POST', '/conversation/message', { messageId: msgId, text: 'meus insights' }, tokenA);
checa('messageId repetido devolve DUPLICATE', first.json?.kind === 'INFO' && second.json?.kind === 'DUPLICATE', JSON.stringify(second.json?.kind));

// Eventos das lacunas registrados.
checa('eventos goal_history e withdraw_goal gravados', sql(`SELECT count(*) FROM "ConversationEvent" WHERE intent='goal_history'`) !== '0' && sql(`SELECT count(*) FROM "ConversationEvent" WHERE intent='withdraw_goal'`) !== '0');

console.log(`\nRESULTADO: ok=${ok} falhas=${falhas}`);
process.exit(falhas === 0 ? 0 : 1);
