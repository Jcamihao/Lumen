// Integracao real 12.10 (tutorial do bot): convite e passos por TEXTO na rota HTTP real, com
// Postgres real gravando os ConversationEvent. Cliques de botao so existem no Telegram (sem
// endpoint HTTP de botao, como na 12.5), entao a leitura de menu_nav do tutorial entra injetada
// via psql no mesmo formato que o motor grava. Inclui a porta com rascunho aberto e isolamento A/B.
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

const RODADA = Date.now().toString(36); // usuarios novos por rodada: preferencia de outra rodada nao reordena a raiz
const tokenA = await registrar(`ana-12-10-${RODADA}@lumen.test`, 'Ana Tutorial');
const tokenB = await registrar(`bruno-12-10-${RODADA}@lumen.test`, 'Bruno Tutorial');
const idA = sql(`SELECT "id" FROM "User" WHERE email='ana-12-10-${RODADA}@lumen.test'`);
const idB = sql(`SELECT "id" FROM "User" WHERE email='bruno-12-10-${RODADA}@lumen.test'`);

// 1) Raiz: tutorial e a nona area, por ultimo.
let r = await falar(tokenA, 'menu');
const raiz = r.json?.menu?.options?.map((o) => o.id) ?? [];
checa('menu inicial trae tutorial como nona area', raiz.length === 9 && raiz[8] === 'tutorial', JSON.stringify(raiz));

// 2) Convite por texto real: MENU com comecar + 8 passos, e o evento tutorial no Postgres.
r = await falar(tokenA, 'tutorial');
checa('"tutorial" abre o convite', r.json?.kind === 'MENU' && r.json.menu?.nodeId === 'tutorial', JSON.stringify(r.json?.kind));
checa('convite traz comecar + os 8 passos', JSON.stringify(r.json?.menu?.options?.map((o) => o.id)) === JSON.stringify(['tutorial.start', 'tutorial.1', 'tutorial.2', 'tutorial.3', 'tutorial.4', 'tutorial.5', 'tutorial.6', 'tutorial.7', 'tutorial.8']), JSON.stringify(r.json?.menu?.options?.map((o) => o.id)));
checa('evento tutorial gravado no Postgres', sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idA}' AND intent='tutorial' AND outcome='RECOGNIZED'`) >= '1');

// 3) Sinonimos e passo direto.
for (const frase of ['tour', 'me ensina', 'como funciona']) {
  r = await falar(tokenA, frase);
  checa(`"${frase}" abre o convite`, r.json?.menu?.nodeId === 'tutorial', JSON.stringify(r.json?.kind));
}
r = await falar(tokenA, 'tutorial 3');
checa('"tutorial 3" abre o passo 3 direto', r.json?.kind === 'MENU' && r.json.menu?.nodeId === 'tutorial.3' && r.json?.text?.includes('3/8'), JSON.stringify(r.json?.menu?.nodeId));

// 4) O matcher nao engolir vizinhos.
r = await falar(tokenA, 'tutorial 9');
checa('"tutorial 9" nao e tutorial', r.json?.menu?.nodeId !== 'tutorial' && r.json?.menu?.nodeId !== 'tutorial.9', JSON.stringify(r.json?.kind));
r = await falar(tokenA, 'tutorial do nubank');
checa('"tutorial do nubank" nao abre o tour', r.json?.menu?.nodeId !== 'tutorial', JSON.stringify(r.json?.kind));

// 5) Porta com rascunho aberto: INFO, rascunho intacto, e o confirmar grava de verdade.
await falar(tokenA, '50 mercado');
r = await falar(tokenA, 'sem categoria'); // no motor real a categoria e pedida antes da previa
checa('rascunho chega na previa', r.json?.kind === 'CONFIRM_DRAFT', JSON.stringify(r.json?.kind));
r = await falar(tokenA, 'tutorial');
checa('tutorial no meio do lancamento responde INFO', r.json?.kind === 'INFO' && /cancelar/.test(r.json?.text ?? ''), JSON.stringify(r.json?.kind));
checa('rascunho segue vivo na mesa', sql(`SELECT count(*) FROM "ConversationSession" WHERE "userId"='${idA}'`) === '1');
const txAntes = Number(sql(`SELECT count(*) FROM "Transaction" WHERE "userId"='${idA}'`));
r = await falar(tokenA, 'confirmar');
checa('confirmar depois do tutorial grava o lancamento', r.json?.kind === 'DONE' && Number(sql(`SELECT count(*) FROM "Transaction" WHERE "userId"='${idA}'`)) === txAntes + 1, JSON.stringify(r.json?.kind));

// 6) Duplicata nao reabre nem regrava.
const msgId = crypto.randomUUID();
await req('POST', '/conversation/message', { messageId: msgId, text: 'tutorial' }, tokenA);
const antes = sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idA}' AND intent='tutorial'`);
const again = await req('POST', '/conversation/message', { messageId: msgId, text: 'tutorial' }, tokenA);
checa('messageId repetido devolve DUPLICATE', again.json?.kind === 'DUPLICATE', JSON.stringify(again.json?.kind));
checa('duplicata nao regrava o evento tutorial', sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idA}' AND intent='tutorial'`) === antes);

// 7) Preferencia (leitura 12.5 sobre a arvore do tutorial): passo 5 aberto 2x sobe no convite.
sql(`INSERT INTO "ConversationEvent" ("id", "userId", channel, "messageId", intent, outcome)
     VALUES (gen_random_uuid()::text, '${idA}', 'APP', NULL, 'menu_nav:tutorial.5', 'RECOGNIZED'),
            (gen_random_uuid()::text, '${idA}', 'APP', NULL, 'menu_nav:tutorial.5', 'RECOGNIZED')`);
r = await falar(tokenA, 'tutorial');
checa('passo mais aberto sobe no convite', r.json?.menu?.options?.[0]?.id === 'tutorial.5', JSON.stringify(r.json?.menu?.options?.map((o) => o.id)));

// 8) Ajuda apresenta o tutorial; isolamento: B nao ve nada de A.
r = await falar(tokenA, 'ajuda');
checa('ajuda apresenta o tutorial', r.json?.kind === 'HELP' && r.json?.text?.includes('🎓 Tutorial'), JSON.stringify(r.json?.kind));
r = await falar(tokenB, 'menu');
checa('B ve a nona area sem uso nenhum', (r.json?.menu?.options?.map((o) => o.id) ?? [])[8] === 'tutorial', JSON.stringify(r.json?.menu?.options?.map((o) => o.id)));
checa('B nao tem evento tutorial nenhum', sql(`SELECT count(*) FROM "ConversationEvent" WHERE "userId"='${idB}' AND (intent='tutorial' OR intent LIKE 'menu_nav:tutorial%')`) === '0');

console.log(`\nRESULTADO: ok=${ok} falhas=${falhas}`);
process.exit(falhas === 0 ? 0 : 1);
