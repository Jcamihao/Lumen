// Integracao real 12.3 (avisos e conta no bot): criar/ler/editar/apagar lembrete com hora fixa
// 09:00 no fuso, central de alertas (ler/marcar um/todos), plano so consulta, feedback virando
// chamado, conflito de updatedAt, confirmacao forjada, 50 confirmacoes = 1 lembrete e isolamento A/B.
// Datas todas calculadas do dia real (hoje = 01/12 na escrita deste arquivo).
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

const API = 'http://127.0.0.1:3100/api/v1';
const SENHA = 'Senha-Forte-123';

async function registrar(email, nome) {
  let r = await req('POST', '/auth/register', { name: nome, email, password: SENHA, privacyNoticeAccepted: true, monthClosingDay: 15 });
  if (r.status === 429) { flushRedis(); await espera(200); r = await req('POST', '/auth/register', { name: nome, email, password: SENHA, privacyNoticeAccepted: true, monthClosingDay: 15 }); }
  await espera(150);
  const login = await req('POST', '/auth/login', { email, password: SENHA });
  const token = login.json?.accessToken ?? login.json?.token;
  if (!token) throw new Error(`login ${email}: ${login.status} ${JSON.stringify(login.json)}`);
  return token;
}
const idDe = (email) => sql(`SELECT "id" FROM "User" WHERE email='${email}'`);

const falar = (token, texto) => req('POST', '/conversation/message', { messageId: crypto.randomUUID(), text: texto }, token);
const confirmarDraft = (token, r, deleteFlag = false) =>
  req('POST', '/conversation/confirm', { draftId: r.json?.draft?.draftId, draftVersion: r.json?.draft?.draftVersion, ...(deleteFlag ? { delete: true } : {}) }, token);

// Responde ASK_FIELDs de lembrete/alerta: nome (2+ letras), escolha numerada.
async function ateConfirmar(token, texto, respostas = []) {
  let r = await falar(token, texto);
  const passos = [r];
  const fila = [...respostas];
  for (let i = 0; i < 8 && r.json?.kind === 'ASK_FIELD'; i++) {
    const resposta = fila.shift() ?? '1';
    r = await falar(token, resposta);
    passos.push(r);
  }
  return { ...r, passos };
}

// Datas dinamicas: o fuso padrao do usuario e America/Sao_Paulo (UTC-3 fixo), entao 09:00 local = 12:00 UTC.
const base = new Date(Date.now() - 3 * 3600_000);
const fmt = (d) => d.toISOString().slice(0, 10);
const HOJE = fmt(base);
const AMANHA = fmt(new Date(base.getTime() + 86_400_000));
const FUTURO = fmt(new Date(base.getTime() + 24 * 86_400_000));
const ddmm = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

const remRow = (userId, titulo) => sql(`SELECT id FROM "Reminder" WHERE "userId"='${userId}' AND title ILIKE '%${titulo}%' LIMIT 1`);
const countRem = (userId, titulo) => sql(`SELECT count(*) FROM "Reminder" WHERE "userId"='${userId}' AND title ILIKE '%${titulo}%'`);
// A coluna e TIMESTAMP(3) sem fuso: o Prisma grava a parede UTC — to_char simples devolve o valor UTC
// (com TZ=UTC no ambiente, ate renderizacao de timestamptz cairia em UTC; o erro da primeira rodada
// foi AT TIME ZONE 'UTC' + to_char, que saia pelo fuso da sessao do initdb, Sao Paulo).
const remAt = (userId, titulo) => sql(`SELECT to_char("remindAt", 'YYYY-MM-DD"T"HH24:MI:SS') FROM "Reminder" WHERE "userId"='${userId}' AND title ILIKE '%${titulo}%' LIMIT 1`);

const emailA = 'ana+123@exemplo.com';
const emailB = 'bia+123@exemplo.com';
const tokenA = await registrar(emailA, 'Ana Lima');
const tokenB = await registrar(emailB, 'Bia Souza');
const idA = idDe(emailA);
const idB = idDe(emailB);
checa('fuso gravado no registro de A', sql(`SELECT "timezone" FROM "User" WHERE email='${emailA}'`) === 'America/Sao_Paulo', sql(`SELECT "timezone" FROM "User" WHERE email='${emailA}'`));

// --- 1) Criar lembrete: sem data = amanha; hora 09:00 de SP = 12:00 UTC ---
const c1 = await ateConfirmar(tokenA, 'criar lembrete pagar agua');
checa('"criar lembrete pagar agua" chega a confirmacao com amanha 09:00', c1.json?.kind === 'CONFIRM_DRAFT' && /amanha\s+às 09:00|amanhã às 09:00/.test(String(c1.json?.text)), `${c1.status} ${String(c1.json?.text).slice(0, 160)}`);
const k1 = await confirmarDraft(tokenA, c1);
checa('confirmar cria o lembrete', k1.status === 200 || k1.status === 201, `${k1.status} ${JSON.stringify(k1.json).slice(0, 120)}`);
checa(`banco: "pagar agua" as 09:00 de SP de amanha (${AMANHA} 12:00 UTC)`, countRem(idA, 'pagar agua') === '1' && remAt(idA, 'pagar agua') === `${AMANHA}T12:00:00`, remAt(idA, 'pagar agua'));

const c2 = await ateConfirmar(tokenA, 'criar lembrete tomar remedio hoje');
checa('data "hoje" e aceita mesmo com 09:00 passado', c2.json?.kind === 'CONFIRM_DRAFT' && /hoje às 09:00/.test(String(c2.json?.text)), String(c2.json?.text).slice(0, 160));
await confirmarDraft(tokenA, c2);
checa(`banco: "tomar remedio" as 09:00 de hoje (${HOJE} 12:00 UTC)`, remAt(idA, 'tomar remedio') === `${HOJE}T12:00:00`, remAt(idA, 'tomar remedio'));

const c3 = await falar(tokenA, 'criar lembrete pagar internet ontem');
checa('data passada recusada sem abrir rascunho', c3.json?.kind === 'ERROR' && /hoje ou depois/.test(String(c3.json?.text)) && !c3.json?.draft, String(c3.json?.text).slice(0, 120));

const c4 = await ateConfirmar(tokenA, 'criar lembrete', ['pagar o boleto de luz']);
checa('"criar lembrete" pergunta o nome e monta a previa', c4.json?.kind === 'CONFIRM_DRAFT' && /pagar o boleto de luz/.test(String(c4.json?.text)), c4.passos.map((p) => p.json?.kind).join(','));
const c4c = await falar(tokenA, 'cancelar');
checa('cancelar nao grava nada', !/pagar o boleto/.test(String(c4c.json?.text)) && countRem(idA, 'boleto') === '0');

// --- 2) Editar: uma mudanca por mensagem; "sem data" nao existe; conflito de updatedAt ---
const e1 = await ateConfirmar(tokenA, 'editar lembrete pagar agua', ['1', `data ${ddmm(FUTURO)}`]);
checa(`editar data mostra previa antes -> depois (${ddmm(FUTURO)})`, e1.json?.kind === 'CONFIRM_DRAFT' && new RegExp(`${ddmm(FUTURO)} às 09:00`).test(String(e1.json?.text)), String(e1.json?.text).slice(0, 200));
await confirmarDraft(tokenA, e1);
checa(`banco: "pagar agua" reagendada para ${FUTURO} 12:00 UTC`, remAt(idA, 'pagar agua') === `${FUTURO}T12:00:00`, remAt(idA, 'pagar agua'));

const e2 = await ateConfirmar(tokenA, 'editar lembrete pagar agua', ['1', 'sem data']);
checa('"sem data" recusada na etapa de editar', /precisa de data|nao tem "sem data"|Lembrete precisa/i.test(String(e2.json?.text)), String(e2.json?.text).slice(0, 160));
checa('banco: data nao mudou na recusa', remAt(idA, 'pagar agua') === `${FUTURO}T12:00:00`, remAt(idA, 'pagar agua'));
await falar(tokenA, 'cancelar');

const alvoConflito = new Date(base.getTime() + 10 * 86_400_000);
const e3 = await ateConfirmar(tokenA, 'editar lembrete pagar agua', ['1', `data ${ddmm(fmt(alvoConflito))}`]);
checa('previsa montada antes do conflito', e3.json?.kind === 'CONFIRM_DRAFT', `${e3.status} ${String(e3.json?.text).slice(0, 140)}`);
sql(`UPDATE "Reminder" SET "updatedAt" = now() + interval '1 hour' WHERE id='${remRow(idA, 'pagar agua')}'`);
const e3k = await confirmarDraft(tokenA, e3);
checa('conflito de updatedAt recusa o confirmar', (e3k.status >= 400 || e3k.json?.kind === 'ERROR') && /mudou desde/i.test(String(e3k.json?.text ?? e3k.json?.message)), `${e3k.status} ${JSON.stringify(e3k.json).slice(0, 140)}`);
checa('banco: conflito nao gravou a nova data', remAt(idA, 'pagar agua') === `${FUTURO}T12:00:00`, remAt(idA, 'pagar agua'));
await falar(tokenA, 'cancelar');

// --- 3) Apagar: palavra obrigatoria no papo; botao delete do app via REST ---
const a1 = await ateConfirmar(tokenA, 'criar lembrete regar as plantas');
await confirmarDraft(tokenA, a1);
const a2 = await ateConfirmar(tokenA, 'apagar lembrete regar as plantas', ['1']);
checa('apagar mostra aviso de apagamento definitivo', a2.json?.kind === 'CONFIRM_DRAFT' && /apaga de vez/i.test(String(a2.json?.text)), String(a2.json?.text).slice(0, 180));
const a2no = await falar(tokenA, 'confirmar');
checa('"confirmar" nu nao apaga (pede a palavra)', /responda apagar/i.test(String(a2no.json?.text)) && countRem(idA, 'regar as plantas') === '1', String(a2no.json?.text).slice(0, 140));
const a2ok = await falar(tokenA, 'apagar');
checa('a palavra "apagar" apaga de vez', a2ok.json?.kind === 'DONE' && countRem(idA, 'regar as plantas') === '0', `${a2ok.status} ${String(a2ok.json?.text).slice(0, 120)}`);

const a3 = await ateConfirmar(tokenA, 'criar lembrete regar orquidea');
await confirmarDraft(tokenA, a3);
const a4 = await ateConfirmar(tokenA, 'apagar lembrete regar orquidea', ['1']);
const a4k = await confirmarDraft(tokenA, a4, true);
checa('botao apagar do app (delete: true no confirm) apaga', (a4k.status === 200 || a4k.status === 201) && countRem(idA, 'regar orquidea') === '0', `${a4k.status} ${JSON.stringify(a4k.json).slice(0, 120)}`);

// --- 4) Leituras: lembretes so agendados, tom sem emoji ---
const l1 = await falar(tokenA, 'meus lembretes');
checa('"meus lembretes" lista os dois agendados com hora', l1.json?.kind === 'INFO' && /pagar agua/.test(String(l1.json?.text)) && /tomar remedio/.test(String(l1.json?.text)) && /às 09:00/.test(String(l1.json?.text)), String(l1.json?.text).slice(0, 220));
checa('leitura sem emoji', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(String(l1.json?.text)), String(l1.json?.text).slice(0, 80));

// --- 5) Alertas: leitura, marcar um, marcar todos, nada para marcar ---
const seed = (userId, titulo, lido, horasAtras) =>
  sql(`INSERT INTO "Notification" (id, "userId", type, title, message, "isRead", "createdAt")
       VALUES ('n-${titulo.toLowerCase().replace(/[^a-z]/g, '')}-${Date.now()}', '${userId}', 'SYSTEM', '${titulo}', 'mensagem do teste', ${lido}, now() - interval '${horasAtras} hours')`);
seed(idA, 'Fatura de dezembro fechou', false, 1);
seed(idA, 'Backup semanal concluido', false, 2);
seed(idA, 'Boas-vindas ao Lumen', true, 3);
seed(idB, 'Assinatura Beta renovada', false, 1);

const m1 = await falar(tokenA, 'meus alertas');
checa('"meus alertas" conta nao lidos e marca o lido', m1.json?.kind === 'INFO' && /2 não lidos/.test(String(m1.json?.text)) && /não lido/.test(String(m1.json?.text)) && /lido/.test(String(m1.json?.text)), String(m1.json?.text).slice(0, 240));
checa('leitura de alertas nao cita alerta de B', !/Beta/.test(String(m1.json?.text)), String(m1.json?.text).slice(0, 160));

const m2 = await ateConfirmar(tokenA, 'marcar alerta fatura', ['1']);
checa('"marcar alerta fatura" lista e pede escolha', m2.json?.kind === 'CONFIRM_DRAFT' && /Marcar como lido/.test(String(m2.json?.text)), String(m2.json?.text).slice(0, 180));
const m2k = await confirmarDraft(tokenA, m2);
const isRead = (userId, titulo) => sql(`SELECT "isRead" FROM "Notification" WHERE "userId"='${userId}' AND title ILIKE '%${titulo}%' LIMIT 1`);
checa('confirmar marca a fatura como lida', (m2k.status === 200 || m2k.status === 201) && isRead(idA, 'Fatura') === 't', String(m2k.json?.text).slice(0, 120));

const m3 = await falar(tokenA, 'marcar alerta boas-vindas');
checa('buscar alerta ja lido: "nao achei alerta nao lido"', /Não achei alerta não lido/.test(String(m3.json?.text)) && !m3.json?.draft, String(m3.json?.text).slice(0, 120));

const m4 = await ateConfirmar(tokenA, 'marcar todos os alertas');
checa('"marcar todos" mostra contagem so dos nao lidos', m4.json?.kind === 'CONFIRM_DRAFT' && /1 alerta/.test(String(m4.json?.text)), String(m4.json?.text).slice(0, 160));
const m4k = await confirmarDraft(tokenA, m4);
checa('marcar todos marca o resto de A e nao toca em B', (m4k.status === 200 || m4k.status === 201) && isRead(idA, 'Backup') === 't' && isRead(idB, 'Assinatura') === 'f', `${m4k.status} ${String(m4k.json?.text).slice(0, 120)}`);

const m5 = await falar(tokenA, 'marcar todos os alertas');
checa('sem nada para marcar: INFO sem rascunho', m5.json?.kind === 'INFO' && /Nenhum alerta para marcar/.test(String(m5.json?.text)) && !m5.json?.draft, String(m5.json?.text).slice(0, 120));

// --- 6) Conta: plano so consulta; mudar plano devolvido para a tela ---
const p1 = await falar(tokenA, 'meu plano');
checa('"meu plano" mostra plano e recursos (billing ligado)', p1.json?.kind === 'INFO' && /Seu plano: Grátis\./.test(String(p1.json?.text)) && /Metas:/.test(String(p1.json?.text)), String(p1.json?.text).slice(0, 200));
const p2 = await falar(tokenA, 'mudar de plano');
checa('"mudar de plano" devolve a instrucao da tela', /pela tela: menu Conta > Assinatura/.test(String(p2.json?.text)), String(p2.json?.text).slice(0, 120));

// --- 7) Feedback e bug viram SupportRequest com e-mail snapshot ---
const f1 = await ateConfirmar(tokenA, 'feedback o app ficou bem mais rapido nesta semana');
checa('feedback mostra previa do texto', f1.json?.kind === 'CONFIRM_DRAFT' && /Enviar comentário/.test(String(f1.json?.text)), String(f1.json?.text).slice(0, 160));
const f1k = await confirmarDraft(tokenA, f1);
const reqRow = (userId, tipo) => sql(`SELECT type || '/' || "emailSnapshot" || '/' || subject FROM "SupportRequest" WHERE "userId"='${userId}' AND type='${tipo}' LIMIT 1`);
checa('confirmar grava FEEDBACK com e-mail de A', (f1k.status === 200 || f1k.status === 201) && reqRow(idA, 'FEEDBACK') === `FEEDBACK/${emailA}/o app ficou bem mais rapido nesta semana`, reqRow(idA, 'FEEDBACK'));

const f2 = await ateConfirmar(tokenA, 'reportar bug o botao salvar nao responde ao toque');
await confirmarDraft(tokenA, f2);
checa('verbo "reportar bug" grava BUG_REPORT', sql(`SELECT count(*) FROM "SupportRequest" WHERE "userId"='${idA}' AND type='BUG_REPORT'`) === '1', reqRow(idA, 'BUG_REPORT'));

const f3 = await falar(tokenA, 'feedback gostei');
checa('feedback curto recusado sem rascunho', f3.json?.kind === 'ERROR' && /12/.test(String(f3.json?.text)) && !f3.json?.draft, String(f3.json?.text).slice(0, 120));

// --- 8) 50 confirmacoes concorrentes = 1 lembrete (idempotencia da maquina) ---
const g1 = await ateConfirmar(tokenA, 'criar lembrete pagar internet fibra');
const alvo = { draftId: g1.json?.draft?.draftId, draftVersion: g1.json?.draft?.draftVersion };
const ondas = await Promise.all(Array.from({ length: 50 }, () => req('POST', '/conversation/confirm', alvo, tokenA)));
const gravadas = ondas.filter((o) => (o.status === 200 || o.status === 201) && o.json?.kind === 'DONE').length;
checa('50 confirmacoes concorrentes: exatamente 1 lembrete', countRem(idA, 'internet fibra') === '1' && gravadas >= 1, `DONEs=${gravadas} 200s=${ondas.filter((o) => o.status === 200 || o.status === 201).length} rows=${countRem(idA, 'internet fibra')}`);

// --- 9) Isolamento A/B ---
const b1 = await ateConfirmar(tokenB, 'criar lembrete renovar moto beta');
await confirmarDraft(tokenB, b1);
const bList = await falar(tokenA, 'meus lembretes');
checa('lista de A nao cita lembrete de B', !/beta/i.test(String(bList.json?.text)), String(bList.json?.text).slice(0, 200));
const bBusca = await falar(tokenA, 'apagar lembrete renovar moto beta');
checa('buscar pelo nome do lembrete de B: "nao achei" para A', /Não achei lembrete/.test(String(bBusca.json?.text)) && !bBusca.json?.draft, String(bBusca.json?.text).slice(0, 120));
const dB = await ateConfirmar(tokenB, 'apagar lembrete renovar moto beta', ['1']);
const forjado = await req('POST', '/conversation/confirm', { draftId: dB.json?.draft?.draftId, draftVersion: dB.json?.draft?.draftVersion, delete: true }, tokenA);
checa('A confirmar o apagar de B: recusa, lembrete de B intacto',
  (forjado.status === 404 || forjado.status >= 400 || forjado.json?.kind === undefined) && countRem(idB, 'renovar moto beta') === '1',
  `${forjado.status} ${JSON.stringify(forjado.json).slice(0, 120)} rows=${countRem(idB, 'renovar moto beta')}`);
const bFim = await falar(tokenB, 'apagar');
checa('B termina o proprio apagar', bFim.json?.kind === 'DONE' && countRem(idB, 'renovar moto beta') === '0', String(bFim.json?.text).slice(0, 120));

// --- 10) Menu com as oito areas ---
const menu = await falar(tokenA, 'menu');
checa('menu raiz cita Avisos e Conta', /📣 Avisos/.test(String(menu.json?.text)) && /👤 Conta/.test(String(menu.json?.text)), String(menu.json?.text).slice(0, 200));

console.log(`\nintegracao 12.3: ${ok} ok, ${falhas} falhas`);
process.exit(falhas > 0 ? 1 : 0);
