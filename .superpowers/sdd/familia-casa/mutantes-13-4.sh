#!/usr/bin/env python3
"""Mutantes da fatia 4 (Visao Casa): um por vez, so a suite do arquivo afetado; restaura e confere."""
import subprocess, sys, os

BACKEND = '/home/caminhao/coding/codeStage/Lumen/backend'
HOUSE = 'src/house/house.service.ts'
SPEC = 'src/house/house.service.spec.ts'
MUTS = [
  (HOUSE, "if (familyView.groupOwnerId === null) {", "if (false) {", SPEC, 'qualquer plano abre a Casa (sem gate Familia)'),
  (HOUSE, "by: ['type'], _sum: { amount: true }, where: shared }", "by: ['type'], _sum: { amount: true }, where: {} }", SPEC, 'saldo ignora o filtro de compartilhado (ve privado)'),
  (HOUSE, "const spentRows = monthRows.filter((row) => row.type === TransactionType.EXPENSE);", "const spentRows = monthRows.filter((row) => row.type === TransactionType.INCOME);", SPEC, 'divisao por pessoa conta receita em vez de gasto'),
  (HOUSE, "b.spent - a.spent || (a.firstName ?? '').localeCompare(b.firstName ?? '')", "b.spent - a.spent", SPEC, 'empate de gasto nao ordena por nome'),
  (HOUSE, "mine: row.userId === userId,", "mine: false,", SPEC, 'ninguem e "voce" na divisao'),
  (HOUSE, "const end = utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);", "const end = utcDate(today.getUTCFullYear(), today.getUTCMonth() + 2, 1);", SPEC, 'janela do mes vai ate o proximo+1 (mes errado)'),
  (HOUSE, "${String(start.getUTCMonth() + 1).padStart(2, '0')}", "${String(start.getUTCMonth()).padStart(2, '0')}", SPEC, 'rotulo do mes sai deslocado (zero-based)'),
  (HOUSE, "const shared = { sharedGroupOwnerId: familyView.groupOwnerId, userId: { in: familyView.memberIds } };", "const shared = { sharedGroupOwnerId: familyView.groupOwnerId, userId: { in: familyView.memberIds.filter((id) => id !== userId) } };", SPEC, 'leitor fica fora da Casa (bug do "shared" da 11b)'),
  (HOUSE, "const FALLBACK_TIMEZONE = 'America/Sao_Paulo';", "const FALLBACK_TIMEZONE = 'Asia/Tokyo';", SPEC, 'sem timezone cai em fuso errado (era SP)'),
]

def run(spec):
  env = {**os.environ, 'NODE_OPTIONS': '--max-old-space-size=1536'}
  r = subprocess.run(['nice','-n','19','ionice','-c3','npx','jest',spec,'--maxWorkers=1','--silent'],
                     cwd=BACKEND, env=env, capture_output=True, text=True, timeout=600)
  return r.returncode

killed = alive = broken = 0
for path, old, new, spec, desc in MUTS:
  full = os.path.join(BACKEND, path)
  original = open(full, 'rb').read()
  src = original.decode()
  if src.count(old) != 1:
    print(f'SKIP  {desc} (ocorrencias={src.count(old)})'); broken += 1; continue
  open(full, 'w').write(src.replace(old, new, 1))
  rc = run(spec)
  open(full, 'wb').write(original)
  assert open(full, 'rb').read() == original
  if rc != 0:
    print(f'MORTO {desc}'); killed += 1
  else:
    print(f'VIVO  {desc}'); alive += 1
print(f'\nkilled={killed} alive={alive} skipped={broken}')
sys.exit(1 if alive or broken else 0)
