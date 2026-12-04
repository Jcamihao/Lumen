#!/usr/bin/env python3
"""Mutantes da 12.10: um por vez, so a suite do arquivo afetado; restaura e confere."""
import subprocess, sys, os

BACKEND = '/home/caminhao/coding/codeStage/Lumen/backend'
TREE = 'src/conversation/menu/tutorial.tree.ts'
MATCH = 'src/conversation/parsers/intent.matcher.ts'
SERVICE = 'src/conversation/conversation.service.ts'
TREE_SPEC = 'src/conversation/menu/tutorial.tree.spec.ts'
MATCH_SPEC = 'src/conversation/parsers/intent.matcher.tutorial.spec.ts'
MOTOR = 'src/conversation/tutorial.spec.ts'
MUTS = [
  (TREE, "if (index > 0) {", "if (index >= 0) {", TREE_SPEC, 'passo 1 ganha botao Voltar'),
  (TREE, "if (number < TUTORIAL_STEPS_TOTAL) {", "if (number <= TUTORIAL_STEPS_TOTAL) {", TREE_SPEC, 'passo 8 ganha Continuar e perde o Terminar'),
  (TREE, "if (leaf) return leaf;", "if (leaf) return step;", TREE_SPEC, 'getTutorialNode devolve o pai da folha (regressao .next)'),
  (MATCH, "const tutorialStep = /^tutorial ([1-8])$/.exec(phrase);", "const tutorialStep = /^tutorial ([0-9])$/.exec(phrase);", MATCH_SPEC, 'passo 0 e 9 viram tutorial'),
  (MATCH, "if (TUTORIAL_PHRASES.has(phrase)) return { intent: 'tutorial' };", "if (phrase === 'tutorial') return { intent: 'tutorial' };", MATCH_SPEC, 'so "tutorial" abre o convite (tour/me ensina morrem)'),
  (SERVICE, "const node = getMenuNode(input.nodeId) ?? getTutorialNode(input.nodeId) ?? MENU_ROOT;", "const node = getMenuNode(input.nodeId) ?? MENU_ROOT;", MOTOR, 'clique em no do tutorial cai no menu inicial'),
  (SERVICE, "return this.openMenuNode(input, session, getTutorialNode(gotoTarget) ?? MENU_ROOT);", "return this.openMenuNode(input, session, MENU_ROOT);", MOTOR, 'botao de navegacao sempre cai no menu inicial'),
  (SERVICE, "if (intent && intent.intent === 'tutorial') {", "if (intent && intent.intent === 'tutorial_desligado') {", MOTOR, 'tutorial com rascunho aberto nao responde INFO'),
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
