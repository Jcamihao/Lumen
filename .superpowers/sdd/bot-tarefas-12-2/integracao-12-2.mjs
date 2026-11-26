// Integracao real 12.2 (tarefas no bot): criar/listar/concluir/editar/apagar ponta a ponta no
// Postgres real, com spawn de recorrencia, cascata de subtarefas, conflito de updatedAt,
// 100 confirmacoes = 1 registro e isolamento A/B.
import { execFileSync } from 'node:child_process';

const PSQL = '/home/caminhao/tmp-lumen/bins/usr/lib/postgresql/18/bin/psql';
function flushRedis() {
  execFileSync('/home/caminhao/tmp-lumen/bins/usr/bin/redis-cli', ['-p', '6392', 'flushall'], { encoding: 'utf8' });
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function sql(q) {
  return execFileSync(PSQL, ['-h', '127.0.0.1', '-p', '5546', '-U', 'lumen', '-d', 'lumen', '-tAc', q], {
    encoding: 'utf8',
    env: { ...process.env, LD_LIBRARY_PATH: '/home/caminhao/tmp-lumen/bins/usr/lib/x86_64-linux-gnu' },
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
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* vazio */ }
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

// Responde ASK_FIELDs de tarefa: nome (2+ letras), escolha numerada.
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

const HOJE = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // America/Sao_Paulo
const taskRow = (userId, titulo) => sql(`SELECT id FROM "Task" WHERE "userId"='${userId}' AND title ILIKE '%${titulo}%' LIMIT 1`);
const countTask = (userId, titulo) => sql(`SELECT count(*) FROM "Task" WHERE "userId"='${userId}' AND title ILIKE '%${titulo}%'`);

const emailAdm = 'adm+122@exemplo.com';
const emailA = 'ana+122@exemplo.com';
const emailB = 'bia+122@exemplo.com';
const tokenAdmReg = await registrar(emailAdm, 'Adm');
sql(`UPDATE "User" SET role='ADMIN' WHERE email='${emailAdm}'`);
const tokenAdm = (await req('POST', '/auth/login', { email: emailAdm, password: SENHA })).json.accessToken;
const tokenA = await registrar(emailA, 'Ana Lima');
const tokenB = await registrar(emailB, 'Bia Souza');
const idA = idDe(emailA);
const idB = idDe(emailB);

// --- 1) Criar tarefa sem data e com data "hoje" (sem gate de plano: A e free) ---
const c1 = await ateConfirmar(tokenA, 'criar tarefa pagar luz');
checa('"criar tarefa pagar luz" chega a confirmacao sem data', c1.json?.kind === 'CONFIRM_DRAFT' && /sem data/.test(String(c1.json?.text)), `${c1.status} ${String(c1.json?.text).slice(0, 160)}`);
const k1 = await confirmarDraft(tokenA, c1);
checa('confirmar cria a tarefa', k1.status === 200 || k1.status === 201, `${k1.status} ${JSON.stringify(k1.json).slice(0, 120)}`);
checa('banco: 1 tarefa "pagar luz" sem data', countTask(idA, 'pagar luz') === '1' && sql(`SELECT "dueDate" IS NULL FROM "Task" WHERE id='${taskRow(idA, 'pagar luz')}'`) === 't', countTask(idA, 'pagar luz'));

const c2 = await ateConfirmar(tokenA, 'criar tarefa comprar pão hoje');
checa('data "hoje" vira a data do dia no corpo', c2.json?.kind === 'CONFIRM_DRAFT' && /hoje/.test(String(c2.json?.text)), `${c2.status} ${String(c2.json?.text).slice(0, 160)}`);
await confirmarDraft(tokenA, c2);
checa('banco: "comprar pão" com dueDate = hoje meia-noite UTC', countTask(idA, 'comprar pão') === '1' && sql(`SELECT "dueDate"::date::text FROM "Task" WHERE id='${taskRow(idA, 'comprar pão')}'`) === HOJE, sql(`SELECT "dueDate" FROM "Task" WHERE "userId"='${idA}' AND title ILIKE '%comprar%'`));

// --- 2) "criar tarefa" solto pergunta o nome uma vez ---
const c3 = await ateConfirmar(tokenA, 'criar tarefa', ['lavar o carro']);
checa('"criar tarefa" pergunta o nome e confirma depois', c3.json?.kind === 'CONFIRM_DRAFT' && /lavar o carro/.test(String(c3.json?.text)), c3.passos.map((p) => p.json?.kind).join(','));
await confirmarDraft(tokenA, c3);
checa('banco: "lavar o carro" criada', countTask(idA, 'lavar o carro') === '1');

// --- 3) Leituras com filtros ---
sql(`INSERT INTO "Task" (id, "userId", title, status, "dueDate", "isRecurring", "hasFinancialImpact", "createdAt", "updatedAt")
     VALUES ('t-atrasada-${Date.now()}', '${idA}', 'Entregar relatorio atrasada', 'PENDING', '2026-01-05T00:00:00Z', false, false, now(), now())`);
const l1 = await falar(tokenA, 'minhas tarefas');
checa('"minhas tarefas" lista atrasada primeiro, sem data por ultimo',
  l1.json?.kind === 'INFO' && l1.json?.text.indexOf('Entregar relatorio') < l1.json?.text.indexOf('comprar pão') && /atrasada \(05\/01\)/.test(String(l1.json?.text)),
  String(l1.json?.text).slice(0, 260));
const l2 = await falar(tokenA, 'tarefas de hoje');
checa('"tarefas de hoje" so mostra a de hoje', /comprar pão/i.test(String(l2.json?.text)) && !/pagar luz/.test(String(l2.json?.text)), String(l2.json?.text).slice(0, 200));
const l3 = await falar(tokenA, 'tarefas atrasadas');
checa('"tarefas atrasadas" so mostra a vencida', /Entregar relatorio/.test(String(l3.json?.text)) && !/comprar pão/i.test(String(l3.json?.text)), String(l3.json?.text).slice(0, 200));
const l4 = await falar(tokenA, 'tarefas concluídas');
checa('"tarefas concluídas" começa vazia', /Nenhuma tarefa concluída/.test(String(l4.json?.text)), String(l4.json?.text));

// --- 4) Concluir: strict sem "tarefa", substring com "tarefa" ---
const s1 = await falar(tokenA, 'concluir luz');
checa('strict: "concluir luz" (titulo parcial, sem a palavra) não acha', /Não achei tarefa/.test(String(s1.json?.text)) && !s1.json?.draft, String(s1.json?.text).slice(0, 120));
const s2 = await ateConfirmar(tokenA, 'concluir tarefa pagar luz', ['1']);
checa('"concluir tarefa pagar luz" lista e pede escolha', s2.json?.kind === 'CONFIRM_DRAFT' && /Concluir tarefa:/.test(String(s2.json?.text)), c2.travou ?? String(s2.json?.text).slice(0, 200));
const k2 = await confirmarDraft(tokenA, s2);
checa('concluir grava DONE com completedAt', countTask(idA, 'pagar luz') === '1' && sql(`SELECT status || '/' || ("completedAt" IS NOT NULL) FROM "Task" WHERE id='${taskRow(idA, 'pagar luz')}'`) === 'DONE/true', sql(`SELECT status FROM "Task" WHERE id='${taskRow(idA, 'pagar luz')}'`));
const l5 = await falar(tokenA, 'tarefas concluídas');
checa('concluída aparece na lista de concluídas', /Pagar luz/i.test(String(l5.json?.text)), String(l5.json?.text).slice(0, 160));

// --- 5) Recorrência pela regra da tela: concluir gera a próxima ---
const recId = `t-rec-${Date.now()}`;
sql(`INSERT INTO "Task" (id, "userId", title, status, "dueDate", "isRecurring", "recurrenceRule", "hasFinancialImpact", "createdAt", "updatedAt")
     VALUES ('${recId}', '${idA}', 'Regar as plantas diária', 'PENDING', '${HOJE}T00:00:00Z', true, 'daily', false, now(), now())`);
const s3 = await ateConfirmar(tokenA, 'concluir tarefa regar as plantas diária', ['1']);
checa('prévia de recorrente avisa que a próxima é criada', /próxima é criada/.test(String(s3.json?.text)), String(s3.json?.text).slice(0, 220));
const k3 = await confirmarDraft(tokenA, s3);
checa('banco: original DONE e PENDING nova com dueDate +1 dia',
  sql(`SELECT status FROM "Task" WHERE id='${recId}'`) === 'DONE' &&
  sql(`SELECT count(*) FROM "Task" WHERE "userId"='${idA}' AND title='Regar as plantas diária' AND status='PENDING' AND "dueDate"::date::text = (DATE '${HOJE}' + 1)::text`) === '1',
  sql(`SELECT status, "dueDate" FROM "Task" WHERE title='Regar as plantas diária'`));

// --- 6) Editar: título, data e conflito de updatedAt ---
const e1 = await ateConfirmar(tokenA, 'editar tarefa comprar pão', ['1', 'data 25/12/2027']);
checa('edição de data mostra antes -> depois', e1.json?.kind === 'CONFIRM_DRAFT' && /Data: hoje → 25\/12/.test(String(e1.json?.text)), String(e1.json?.text).slice(0, 220));
await confirmarDraft(tokenA, e1);
checa('banco: dueDate da compra de pão é 2027-12-25', sql(`SELECT "dueDate"::date::text FROM "Task" WHERE id='${taskRow(idA, 'comprar pão')}'`) === '2027-12-25', sql(`SELECT "dueDate" FROM "Task" WHERE id='${taskRow(idA, 'comprar pão')}'`));

const e2 = await ateConfirmar(tokenA, 'editar tarefa lavar o carro', ['1', 'título lavar o carro no fim de semana', 'sem data']);
checa('prévia de edição de título mostra antes -> depois', /Título: lavar o carro → lavar o carro no fim de semana/.test(String(e2.passos.at(-1)?.json?.text ?? '') + String(e2.json?.text)), String(e2.json?.text).slice(0, 240));
await confirmarDraft(tokenA, e2);
checa('banco: título trocado', countTask(idA, 'no fim de semana') === '1' && countTask(idA, 'lavar o carro') === '1', `fim=${countTask(idA, 'no fim de semana')}`);

const e3 = await ateConfirmar(tokenA, 'editar tarefa entregar relatorio', ['1', 'data 10/10']);
sql(`UPDATE "Task" SET "updatedAt" = now() + interval '1 hour' WHERE "userId"='${idA}' AND title ILIKE '%entregar relatorio%'`);
const conflito = await confirmarDraft(tokenA, e3);
checa('conflito de updatedAt recusa e nada é gravado', /mudou desde/.test(String(conflito.json?.text ?? conflito.json?.message ?? '')), `${conflito.status} ${JSON.stringify(conflito.json).slice(0, 160)}`);
checa('banco: relatorio segue com a data velha', sql(`SELECT "dueDate"::date::text FROM "Task" WHERE "userId"='${idA}' AND title ILIKE '%entregar relatorio%'`) === '2026-01-05');

// --- 7) Apagar com subtarefas (cascata) ---
const velha = `t-velha-${Date.now()}`;
sql(`INSERT INTO "Task" (id, "userId", title, status, "isRecurring", "hasFinancialImpact", "createdAt", "updatedAt")
     VALUES ('${velha}', '${idA}', 'Obra antiga velha', 'PENDING', false, false, now(), now());
     INSERT INTO "TaskSubtask" (id, "taskId", title, "isCompleted", "sortOrder", "createdAt", "updatedAt")
     VALUES ('st-1-${Date.now()}', '${velha}', 'Comprar cimento', false, 0, now(), now()),
            ('st-2-${Date.now()}', '${velha}', 'Contratar pedreiro', false, 1, now(), now())`);
const d1 = await ateConfirmar(tokenA, 'apagar tarefa obra antiga', ['1']);
checa('prévia de apagar avisa das subtarefas', /subtarefas vão junto/.test(String(d1.json?.text)), String(d1.json?.text).slice(0, 220));
const semFlag = await req('POST', '/conversation/confirm', { draftId: d1.json?.draft?.draftId, draftVersion: d1.json?.draft?.draftVersion }, tokenA);
checa('apagar sem a palavra "apagar" não grava', sql(`SELECT count(*) FROM "Task" WHERE id='${velha}'`) === '1' && semFlag.json?.kind !== 'DONE', `${semFlag.status} ${JSON.stringify(semFlag.json).slice(0, 120)}`);
const d1b = await falar(tokenA, 'apagar');
checa('a palavra "apagar" conclui a remoção', d1b.json?.kind === 'DONE', JSON.stringify(d1b.json).slice(0, 140));
checa('banco: tarefa e subtarefas sumiram juntas', sql(`SELECT count(*) FROM "Task" WHERE id='${velha}'`) === '0' && sql(`SELECT count(*) FROM "TaskSubtask" WHERE "taskId"='${velha}'`) === '0');

// --- 8) 100 confirmacoes concorrentes = 1 tarefa ---
const emMassa = await ateConfirmar(tokenA, 'criar tarefa tarefa em massa');
const alvo = { draftId: emMassa.json?.draft?.draftId, draftVersion: emMassa.json?.draft?.draftVersion };
flushRedis(); // janela do guard: limpa antes da rajada (a carga do teste nao e o limite real)
const ondas = await Promise.all(Array.from({ length: 100 }, () => req('POST', '/conversation/confirm', alvo, tokenA)));
const gravadas = ondas.filter((o) => o.status === 200 || o.status === 201).length;
checa('100 confirmacoes concorrentes: exatamente 1 tarefa', gravadas === 1 && countTask(idA, 'tarefa em massa') === '1', `200s=${gravadas} rows=${countTask(idA, 'tarefa em massa')}`);

// --- 9) Isolamento A/B ---
const b1 = await ateConfirmar(tokenB, 'criar tarefa pagar luz beta');
await confirmarDraft(tokenB, b1);
const aList = await falar(tokenA, 'minhas tarefas');
checa('lista de A não cita tarefa de B', !/beta/.test(String(aList.json?.text)), String(aList.json?.text).slice(0, 200));
const aBusca = await falar(tokenA, 'concluir tarefa pagar luz beta');
checa('buscar pelo nome da tarefa de B: "não achei" para A', /Não achei tarefa/.test(String(aBusca.json?.text)) && !aBusca.json?.draft, String(aBusca.json?.text).slice(0, 120));
const dB = await ateConfirmar(tokenB, 'apagar tarefa pagar luz beta', ['1']);
const forjado = await req('POST', '/conversation/confirm', { draftId: dB.json?.draft?.draftId, draftVersion: dB.json?.draft?.draftVersion, delete: true }, tokenA);
checa('A confirmar o apagar de B: recusa, tarefa de B intacta',
  (forjado.status === 404 || forjado.json?.message === null || forjado.json?.kind === undefined || forjado.status >= 400) && countTask(idB, 'pagar luz beta') === '1',
  `${forjado.status} ${JSON.stringify(forjado.json).slice(0, 120)}`);

// --- 10) Tom neutro: nada de emoji nas respostas de tarefa ---
const neutro = await falar(tokenA, 'minhas tarefas');
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F2FF}]|[✅✔☀-➿]/u;
checa('respostas de tarefa sem emoji (tom neutro D8)', !EMOJI.test(String(neutro.json?.text)), String(neutro.json?.text).slice(0, 160));

console.log(`\ntotal: ${ok} ok, ${falhas} falhas`);
process.exit(falhas === 0 ? 0 : 1);
