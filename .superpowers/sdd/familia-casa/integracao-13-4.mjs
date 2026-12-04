// Integracao real da fatia 4 (Visao Casa): PG real, rota HTTP real. Grupo Familia montado por
// GRANT na Subscription + GroupMembership via psql (a venda da Familia so existe na fatia 9);
// lancamentos e marcas de compartilhamento pelas rotas autenticadas de cada membro.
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

const RODADA = Date.now().toString(36);
const email = (n) => `${n}-13-4-${RODADA}@lumen.test`;
const idDe = (n) => sql(`SELECT "id" FROM "User" WHERE email='${email(n)}'`);

const tokenAna = await registrar(email('ana'), 'Ana Souza');
const tokenBruno = await registrar(email('bruno'), 'Bruno Lima');
const tokenCarla = await registrar(email('carla'), 'Carla Dias');
const tokenDiego = await registrar(email('diego'), 'Diego Rei');
const tokenEva = await registrar(email('eva'), 'Eva Cruz');
const tokenFrank = await registrar(email('frank'), 'Frank Melo');
const [ana, bruno, carla, eva, frank] = ['ana', 'bruno', 'carla', 'eva', 'frank'].map(idDe);

// Grupo Familia de Ana (psql: venda vem so na fatia 9) e dois grupos que NAO podem abrir a Casa:
// o FREE do Diego e o SHARED (2 pessoas) do Frank.
sql(`INSERT INTO "Subscription" ("id", "ownerUserId", plan, status, source, "currentPeriodEnd", "updatedAt")
     VALUES (gen_random_uuid()::text, '${ana}', 'FAMILY', 'ACTIVE', 'GRANT', now() + interval '30 days', now()),
            (gen_random_uuid()::text, '${eva}', 'FAMILY', 'ACTIVE', 'GRANT', now() + interval '30 days', now()),
            (gen_random_uuid()::text, '${frank}', 'SHARED', 'ACTIVE', 'GRANT', now() + interval '30 days', now())`);
sql(`INSERT INTO "GroupMembership" ("id", "ownerUserId", "memberUserId", "joinedAt")
     VALUES (gen_random_uuid()::text, '${ana}', '${bruno}', now()),
            (gen_random_uuid()::text, '${ana}', '${carla}', now())`);

// Meses dinamicos no fuso de Sao Paulo (o mesmo do servico para usuarios sem timezone).
const hojeSp = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const [ano, mes, dia] = hojeSp.split('-').map(Number);
const MES = `${ano}-${mes}`;
const DIA_MES = `${ano}-${mes}-01`;
const DIA_MES_ANTERIOR = mes === '1' ? `${ano - 1}-12-01` : `${ano}-${String(mes - 1).padStart(2, '0')}-01`;
console.log(`mes do teste: ${MES} (hoje SP ${dia}/${mes}/${ano})`);

const lancar = async (token, corpo) => {
  const r = await req('POST', '/transactions', corpo, token);
  if (r.status !== 201 && r.status !== 200) throw new Error(`criar lancamento ${JSON.stringify(corpo)}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.id;
};
const marcar = async (token, id) => {
  const r = await req('PATCH', `/transactions/${id}/sharing`, { shared: true }, token);
  if (r.status !== 200) throw new Error(`compartilhar ${id}: ${r.status} ${JSON.stringify(r.json)}`);
};

// Grupo de Ana: tudo marcado, exceto o 500 privado do mes; uma transferencia entra no saldo, fora do gasto.
const rendaAna = await lancar(tokenAna, { type: 'INCOME', description: 'salario da casa', amount: 1000, date: DIA_MES });
const gastoAna = await lancar(tokenAna, { type: 'EXPENSE', description: 'mercado da casa', amount: 300, date: DIA_MES });
const gastoVelhoAna = await lancar(tokenAna, { type: 'EXPENSE', description: 'reforma do mes passado', amount: 200, date: DIA_MES_ANTERIOR });
const privadoAna = await lancar(tokenAna, { type: 'EXPENSE', description: 'presente so meu', amount: 500, date: DIA_MES });
const transferAna = await lancar(tokenAna, { type: 'TRANSFER', description: 'guardado doado', amount: 50, date: DIA_MES });
const gastoBruno = await lancar(tokenBruno, { type: 'EXPENSE', description: 'farmacia da casa', amount: 200, date: DIA_MES });
const gastoCarla = await lancar(tokenCarla, { type: 'EXPENSE', description: 'assinatura da casa', amount: 100, date: DIA_MES });
const gastoEva = await lancar(tokenEva, { type: 'EXPENSE', description: 'aluguel da outra casa', amount: 400, date: DIA_MES });
for (const [token, id] of [[tokenAna, rendaAna], [tokenAna, gastoAna], [tokenAna, gastoVelhoAna], [tokenAna, transferAna], [tokenBruno, gastoBruno], [tokenCarla, gastoCarla], [tokenEva, gastoEva]]) {
  await marcar(token, id);
}
checa('sete itens marcados, um privado (conferencia no banco)', sql(`SELECT count(*) FROM "Transaction" WHERE "sharedGroupOwnerId" IS NOT NULL AND "userId" IN ('${ana}','${bruno}','${carla}','${eva}')`) === '7');

// Casa de Ana (pagadora).
let r = await req('GET', '/billing/group/house', undefined, tokenAna);
checa('pagadora abre a Casa do mes certo', r.status === 200 && r.json?.month === MES, `${r.status} ${JSON.stringify(r.json?.month)}`);
checa('mes: entradas 1000, saidas 600 (transferencia nao e gasto)', r.json?.monthIncome === 1000 && r.json?.monthExpense === 600, JSON.stringify([r.json?.monthIncome, r.json?.monthExpense]));
checa('saldo historico: 1000 - (300+200+200+100+50) = 150, sem o privado de 500', r.json?.balance === 150, JSON.stringify(r.json?.balance));
const pessoas = (r.json?.spentByPerson ?? []).map((p) => [p.firstName, p.spent, p.mine]);
checa('divisao por pessoa maior primeiro: Ana 300 (voce), Bruno 200, Carla 100', JSON.stringify(pessoas) === JSON.stringify([['Ana', 300, true], ['Bruno', 200, false], ['Carla', 100, false]]), JSON.stringify(pessoas));
checa('nenhum id interno na resposta', !JSON.stringify(r.json).includes(ana) && !JSON.stringify(r.json).includes('sharedGroupOwnerId'));

// O gasto compartilhado do mes anterior esta no saldo mas NAO no mes: troca o mes velho por um de outro
// grupo provaria o mesmo, mas aqui basta o numero — 200 velho ja esta no 150 acima e fora do 600.

// Casa vista por membro: mesmos numeros, "voce" muda de dono.
r = await req('GET', '/billing/group/house', undefined, tokenBruno);
checa('membro abre a mesma Casa com "voce" na propria linha', r.status === 200 && r.json?.monthExpense === 600 && JSON.stringify((r.json?.spentByPerson ?? []).map((p) => [p.firstName, p.mine])) === JSON.stringify([['Ana', false], ['Bruno', true], ['Carla', false]]), JSON.stringify(r.json?.spentByPerson));

// Portas que NAO abrem a Casa: FREE e SHARED recebem 403 FAMILY_ONLY.
r = await req('GET', '/billing/group/house', undefined, tokenDiego);
checa('FREE recebe 403 FAMILY_ONLY', r.status === 403 && r.json?.code === 'FAMILY_ONLY', `${r.status} ${JSON.stringify(r.json?.code)}`);
r = await req('GET', '/billing/group/house', undefined, tokenFrank);
checa('SHARED (grupo de 2) recebe 403 FAMILY_ONLY', r.status === 403 && r.json?.code === 'FAMILY_ONLY', `${r.status} ${JSON.stringify(r.json?.code)}`);

// Isolamento entre grupos Familia: a casa de Eva so ve a Eva, e a de Ana nao viu nada de Eva.
r = await req('GET', '/billing/group/house', undefined, tokenEva);
checa('outra Familia ve so o proprio grupo (Eva 400, sem Ana/Bruno/Carla)', r.status === 200 && r.json?.monthExpense === 400 && (r.json?.spentByPerson ?? []).length === 1 && r.json.spentByPerson[0].firstName === 'Eva', JSON.stringify(r.json?.spentByPerson));
r = await req('GET', '/billing/group/house', undefined, tokenAna);
checa('a casa de Ana nao incorporou nada da Eva (mesmos 600/150)', r.json?.monthExpense === 600 && r.json?.balance === 150);

console.log(`\nRESULTADO: ok=${ok} falhas=${falhas}`);
process.exit(falhas === 0 ? 0 : 1);
