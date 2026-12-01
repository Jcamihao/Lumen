#!/usr/bin/env python3
"""Mutantes da 12.4: um por vez, so a suito do arquivo afetado; restaura e confere com cmp."""
import subprocess, sys, filecmp, os

BACKEND = '/home/caminhao/coding/codeStage/Lumen/backend'
MUTS = [
  ('src/conversation/parsers/intent.matcher.ts', "['limite', 'teto'].includes(words[1])", "['limite', 'teto'].includes(words[0])", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'guarda de limite no token errado'),
  ('src/conversation/parsers/intent.matcher.ts', "if (tokens.length > GOAL_COMMAND_MAX_WORDS) return null;\n    return { intent: 'withdraw_goal'", "if (tokens.length >= GOAL_COMMAND_MAX_WORDS) return null;\n    return { intent: 'withdraw_goal'", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'withdraw recusa comando de 6 palavras'),
  ('src/conversation/conversation.service.ts', "await this.goals.withdraw(userId, draft.goalId, {\n      amount: draft.amountCents / 100,", "await this.goals.withdraw(userId, draft.goalId, {\n      amount: draft.amountCents,", 'src/conversation/lacunas.service.spec.ts', 'retirada passa centavos como reais'),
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
  assert filecmp.cmp(full, os.path.join(BACKEND, path), shallow=False)
  if rc != 0:
    print(f'MORTO {desc}'); killed += 1
  else:
    print(f'VIVO  {desc}'); alive += 1
print(f'\nkilled={killed} alive={alive} skipped={broken}')
sys.exit(1 if alive or broken else 0)
