#!/usr/bin/env python3
"""Mutantes da 12.5: um por vez, so a suite do arquivo afetado; restaura e confere com cmp."""
import subprocess, sys, filecmp, os

BACKEND = '/home/caminhao/coding/codeStage/Lumen/backend'
USAGE = 'src/conversation/menu/menu.usage.ts'
VIEW = 'src/conversation/menu/menu.view.ts'
SERVICE = 'src/conversation/conversation.service.ts'
PURE = 'src/conversation/menu/menu.usage.spec.ts'
MOTOR = 'src/conversation/menu-preferences.spec.ts'
ISO = 'src/conversation/isolation.spec.ts'
MUTS = [
  (USAGE, "return matchIntent(node.action.phrase)?.intent ?? `unused:${node.id}`;",
          "return `unused:${node.id}`;", PURE, 'folha de frase nunca usa a intencao'),
  (USAGE, "if (node.children || node.action?.type === 'instruction') {",
          "if (node.action?.type === 'instruction') {", PURE, 'grupo conta a frase em vez da abertura'),
  (USAGE, "return [...new Set((node.children ?? []).map(usageKeyOf))];",
          "return (node.children ?? []).map(usageKeyOf);", PURE, 'usageKeysOf nao dedupe'),
  (USAGE, "if (!counts) return children;",
          "if (!counts) return [...children].reverse();", PURE, 'sem contagem inverte a arvore'),
  (USAGE, "(counts.get(usageKeyOf(b)) ?? 0) - (counts.get(usageKeyOf(a)) ?? 0)",
          "(counts.get(usageKeyOf(a)) ?? 0) - (counts.get(usageKeyOf(b)) ?? 0)", PURE, 'ordenacao ascendente'),
  (USAGE, "counts.get(usageKeyOf(b)) ?? 0",
          "counts.get(usageKeyOf(b)) ?? 100", PURE, 'quem nao tem conta sobe'),
  (VIEW, "options: orderForRender(node.children ?? [], counts).map",
         "options: (node.children ?? []).map", MOTOR, 'menuViewOf ignora a ordem (botoes)'),
  (VIEW, "const lines = orderForRender(node.children ?? [], counts).map",
         "const lines = (node.children ?? []).map", MOTOR, 'menuText ignora a ordem (numerada)'),
  (SERVICE, "return new Map(rows.filter((row) => row.intent !== null)",
            "return new Map(rows.filter(() => false)", MOTOR, 'contagem sempre vazia (ordem nunca muda)'),
  (SERVICE, "where: { userId, intent: { in: keys } },",
            "where: { userId: undefined, intent: { in: keys } },", ISO, 'contagem sem filtro de dono'),
  (SERVICE, "} catch {\n      return new Map();\n    }",
            "} catch {\n      throw new Error('mutante: engolir sumiu');\n    }", MOTOR, 'erro na contagem nao degrada (menu quebra)'),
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
