#!/usr/bin/env python3
"""Mutantes da 12.4: um por vez, so a suito do arquivo afetado; restaura e confere com cmp."""
import subprocess, sys, filecmp, os

BACKEND = '/home/caminhao/coding/codeStage/Lumen/backend'
MUTS = [
  # (arquivo, de, para, spec, descricao)
  ('src/conversation/lacunas-texts.ts', "row.severity === 'WARNING' ? ` · ${LACUNAS_REPLIES.insightsAttention}`", "row.severity === 'WARNING' ? ''", 'src/conversation/lacunas-texts.spec.ts', 'insights: sufixo atencao morre'),
  ('src/conversation/lacunas-texts.ts', "rows.slice(0, LACUNAS_LIST_MAX);\n  const lines = shown.map((row) => {", "rows.slice(0, LACUNAS_LIST_MAX - 1);\n  const lines = shown.map((row) => {", 'src/conversation/lacunas-texts.spec.ts', 'insights: corta uma linha a menos'),
  ('src/conversation/lacunas-texts.ts', "if (riskLevel === 'MEDIUM') return LACUNAS_REPLIES.riskMedium;", "if (riskLevel === 'MEDIUM') return LACUNAS_REPLIES.riskLow;", 'src/conversation/lacunas-texts.spec.ts', 'risco MEDIUM vira LOW'),
  ('src/conversation/lacunas-texts.ts', "formatDayMonth(referenceYmd)", "referenceYmd", 'src/conversation/lacunas-texts.spec.ts', 'previsao sem dd/mm'),
  ('src/conversation/lacunas-texts.ts', "if (total > shown.length) {", "if (total >= shown.length) {", 'src/conversation/lacunas-texts.spec.ts', 'recent: +0 outros com lista cheia'),
  ('src/conversation/lacunas-texts.ts', "row.mine || row.firstName === null ? 'você' : row.firstName", "row.mine && row.firstName === null ? 'você' : row.firstName", 'src/conversation/lacunas-texts.spec.ts', 'historico: guarda sem nome vira null'),
  ('src/conversation/lacunas-texts.ts', ' (saldo atual: R$ ${formatCents(args.currentCents)})', '', 'src/conversation/lacunas-texts.spec.ts', 'previa de retirada sem saldo'),
  ('src/conversation/lacunas-texts.ts', 'O bot não desarquiva', 'O bot desarquiva', 'src/conversation/lacunas-texts.spec.ts', 'aviso de nao-desarquivar invertido'),
  ('src/conversation/parsers/intent.matcher.ts', "'tirar', 'tirei', 'tire', ", '', 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'withdraw perde o verbo tirar'),
  ('src/conversation/parsers/intent.matcher.ts', "['limite', 'teto'].includes(words[1])", "['limite', 'teto'].includes(words[0])", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'guarda de limite no token errado'),
  ('src/conversation/parsers/intent.matcher.ts', "words.includes('padrao')", "!words.includes('padrao')", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'padrao sem exigir padrao'),
  ('src/conversation/parsers/intent.matcher.ts', "&& !words.some((word) => DEFAULT_READ_WORDS.has(word))", "", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'leitura de padrao vira escrita'),
  ('src/conversation/parsers/intent.matcher.ts', "  'quem guardou',\n]", "]", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'historico perde o quem guardou'),
  ('src/conversation/parsers/intent.matcher.ts', "'na', 'no', 'o', 'a', 'para', 'pra', 'meta'", "'na', 'no', 'o', 'a', 'para', 'pra'", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'skip perde o meta do corpo'),
  ('src/conversation/parsers/intent.matcher.ts', "const CARD_BODY_SKIP = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'cartao'", "const CARD_BODY_SKIP = new Set(['o', 'a', 'os', 'as', 'um', 'uma'", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'skip de cartao morre'),
  ('src/conversation/parsers/intent.matcher.ts', "if (tokens.length > GOAL_COMMAND_MAX_WORDS) return null;\n    return { intent: 'withdraw_goal'", "if (tokens.length >= GOAL_COMMAND_MAX_WORDS) return null;\n    return { intent: 'withdraw_goal'", 'src/conversation/parsers/intent.matcher.lacunas.spec.ts', 'withdraw recusa comando de 6 palavras'),
  ('src/conversation/conversation.service.ts', "amount: draft.amountCents / 100,", "amount: draft.amountCents,", 'src/conversation/lacunas.service.spec.ts', 'retirada passa centavos como reais'),
  ('src/conversation/conversation.service.ts', "if (answer.status === 'CLOSE') {\n      // Escolha de leitura (12.4): nada a confirmar — a sessao morre e o texto sai como INFO.\n      await this.prisma.conversationSession.deleteMany({ where: { id: session.id, userId } });", "if (answer.status === 'CLOSE') {\n      // Escolha de leitura (12.4): nada a confirmar — a sessao morre e o texto sai como INFO.", 'src/conversation/lacunas.service.spec.ts', 'CLOSE nao apaga a sessao'),
  ('src/conversation/conversation.service.ts', "take: 10,\n      }),\n      this.prisma.transaction.count({ where: { userId } }),", "take: 9,\n      }),\n      this.prisma.transaction.count({ where: { userId } }),", 'src/conversation/lacunas.service.spec.ts', 'recentes mostra 9'),
  ('src/conversation/conversation.service.ts', "text: cardArchiveDoneText(draft.cardName),", "text: cardArchiveDoneText(String(draft.cardId)),", 'src/conversation/lacunas.service.spec.ts', 'recibo de arquivar mostra o id'),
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
