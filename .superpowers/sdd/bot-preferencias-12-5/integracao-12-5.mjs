// Integracao real 12.5 (preferencias do menu): a contagem sai dos ConversationEvent que ja
// existem, num groupBy real do Prisma sobre Postgres real. Reordem observada pela rota HTTP
// message('menu'): raiz sobe a area mais aberta (eventos menu_nav injetados via psql, pois o
// app nao tem endpoint de botao — botoes sao do Telegram) e conta NAO vaza entre contas.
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
const ORDEM_ARVORE = ['inicio', 'financas', 'cartao', 'metas', 'tarefas', 'avisos', 'conta', 'ajuda'];

const tokenA = await registrar('ana-12-5@lumen.test', 'Ana Preferencias');
const tokenB = await registrar('bruno-12-5@lumen.test', 'Bruno Preferencias');
const idA = sql(`SELECT "id" FROM "User" WHERE email='ana-12-5@lumen.test'`);
const idB = sql(`SELECT "id" FROM "User" WHERE email='bruno-12-5@lumen.test'`);

// 1) Uso por texto NUNCA muda a raiz (as areas contam por abertura; isso e o contrato D2).
await falar(tokenA, 'ultimos lancamentos');
await falar(tokenA, 'ultimos lancamentos');
let r = await falar(tokenA, 'menu');
checa('usuario novo: menu vem na ordem da arvore', r.json?.kind === 'MENU' && JSON.stringify(r.json.menu?.options?.map((o) => o.id)) === JSON.stringify(ORDEM_ARVORE), JSON.stringify(r.json?.menu?.options?.map((o) => o.id)));

// 2) Contagem real: dois acessos abertos (botoes so existem no Telegram) = eventos menu_nav.
//    Sem endpoint HTTP de botao, os dois acessos entram injetados via psql no mesmo formato
//    que o motor grava — o que se testa AQUI e a leitura (groupBy real do Prisma sobre PG real).
sql(`INSERT INTO "ConversationEvent" ("id", "userId", channel, "messageId", intent, outcome)
     VALUES (gen_random_uuid()::text, '${idA}', 'APP', NULL, 'menu_nav:financas', 'RECOGNIZED'),
            (gen_random_uuid()::text, '${idA}', 'APP', NULL, 'menu_nav:financas', 'RECOGNIZED'),
            (gen_random_uuid()::text, '${idA}', 'APP', NULL, 'menu_nav:tarefas', 'RECOGNIZED')`);
r = await falar(tokenA, 'menu');
const ordemA = r.json?.menu?.options?.map((o) => o.id);
checa('abrir Financas 2x e Tarefas 1x sobe na raiz', JSON.stringify(ordemA) === JSON.stringify(['financas', 'tarefas', 'inicio', 'cartao', 'metas', 'avisos', 'conta', 'ajuda']), JSON.stringify(ordemA));
checa('lista numerada do texto segue a mesma ordem', r.json?.text?.includes('1. 💰 Finanças') && r.json?.text?.includes('2. ✅ Tarefas'), JSON.stringify(r.json?.text?.slice(0, 80)));

// 3) Isolamento: B (zero uso) ve a arvore, com os eventos de A no mesmo banco.
r = await falar(tokenB, 'menu');
checa('B com zero uso ve a ordem da arvore', JSON.stringify(r.json?.menu?.options?.map((o) => o.id)) === JSON.stringify(ORDEM_ARVORE), JSON.stringify(r.json?.menu?.options?.map((o) => o.id)));
checa('groupBy nao puxa eventos alheios (B sem menu_nav nenhum)', sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idB}' AND intent LIKE 'menu_nav:%'`) === '0');

// 4) Duplicata de mensagem nao conta (a chave unica cobre e o ramo DUPLICATE grava nada).
const msgId = crypto.randomUUID();
await req('POST', '/conversation/message', { messageId: msgId, text: 'menu' }, tokenA);
const navAntes = sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idA}' AND intent='menu_open'`);
const again = await req('POST', '/conversation/message', { messageId: msgId, text: 'menu' }, tokenA);
checa('messageId repetido devolve DUPLICATE', again.json?.kind === 'DUPLICATE', JSON.stringify(again.json?.kind));
checa('duplicata nao grava menu_open de novo', sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idA}' AND intent='menu_open'`) === navAntes, sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idA}' AND intent='menu_open'`) + ' vs ' + navAntes);

// 5) Reabrir continua ordenado (nada se perde) e cancelar sem rascunho mostra a mesma ordem.
r = await falar(tokenA, 'menu');
checa('reabrir mantem a preferencia', r.json?.menu?.options?.[0]?.id === 'financas', JSON.stringify(r.json?.menu?.options?.[0]));
r = await falar(tokenA, 'sair');
checa('saida universal "sair" mostra o menu preferido', r.json?.kind === 'MENU' && r.json.menu?.options?.[0]?.id === 'financas', JSON.stringify(r.json?.kind));

console.log(`\nRESULTADO: ok=${ok} falhas=${falhas}`);
process.exit(falhas === 0 ? 0 : 1);
