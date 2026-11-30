# Revisao: refactor email-verification-backfill (lote1)

Data: 2026-11-30. Conferido por: Claude Sonnet 5.5 (revisor), worktree wt-refactor-lote1.
Commits revisados: 25d84ee (caracterizacao), d172a35 (refactor).

## Veredito
Comportamento preservado. Nenhum defeito real. Nenhuma mudanca no codigo de producao.

## Conferencia linha a linha (original x novo)
- Candidatos: where emailVerifiedAt null, email trim+lowercase, orderBy createdAt asc, take so com limit. Identico.
- Links validos: userId in, EMAIL_VERIFICATION, completedAt null, expiresAt gt now; pulado com lista vazia; --force ignora. Identico.
- assertSafeToSend: so com send; mail desligado barra; localhost|127.0.0.1 barra sem allowLocalhost; frontendUrl ausente vira "". Identico.
- mailSettings(): le config antes da checagem, mas so quando send=true e get() sem efeito colateral. Resultado igual (confirmado; mutante "mailEnabled fixo true" morto).
- Falha (erro ou skipped do provedor): conta failed, log com userId e motivo (sem e-mail), apaga desafios EMAIL_VERIFICATION nao concluidos do usuario, segue o lote. Erro ao apagar propaga (como no original).
- alreadyVerified: linha no relatorio, nao conta enviado nem falha.
- Pausa depois de cada tentativa (inclusive falha) so com delayMs > 0; nao ocorre em ensaio nem em pulado.
- Mascaramento: relatorio so usa maskEmail; log usa userId. Nenhum e-mail completo em log.
- Rerun: quem tem link valido e pulado; falha limpa o link, entao proxima rodada reenvia.
- DI: unico consumidor src/scripts/send-verification-emails.ts e auth.module.ts; export de tipos e maskEmail mantido no service.
- Tamanhos: maior arquivo 111 linhas (service); funcoes <=20 linhas; sem duplicacao relevante. Nomes claros.

## Mutantes (47; npx jest src/auth, revertido a cada um)
| Mutante | Resultado |
|---|---|
| selecao: remove filtro nao verificados | morto |
| sem trim | morto |
| sem toLowerCase | morto |
| ordem desc | morto |
| take+1 | morto |
| sem take | morto |
| ignora filtro email | morto |
| link: sem completedAt no find | morto |
| link: expiresAt lt | morto |
| link: sem type no find | morto |
| link: sem guarda lista vazia | SOBREVIVEU -> morto apos teste novo |
| delete: sem completedAt | morto |
| delete: sem type | morto |
| delete: sem userId | morto |
| guarda: mail invertido | morto |
| guarda: mail ignorado | morto |
| guarda: sem 127.0.0.1 | SOBREVIVEU -> morto apos teste novo |
| guarda: sem localhost | morto |
| guarda: allowLocalhost invertido | morto |
| guarda: && vira || | morto |
| guarda: sempre | morto |
| guarda: nunca | morto |
| frontendUrl fallback localhost | SOBREVIVEU -> morto apos teste novo |
| force invertido | morto |
| nao pula link valido | morto |
| dry-run envia | morto |
| sem pausa | morto |
| pausa sem await | SOBREVIVEU -> morto apos teste novo |
| pause >=0 | morto |
| alreadyVerified conta enviado | morto |
| skipped conta enviado | morto |
| falha nao conta | morto |
| enviado nao conta | morto |
| skippedLink nao conta | morto |
| falha nao limpa link | morto |
| falha limpa sem await | SOBREVIVEU -> morto apos teste novo |
| falha engolida limpeza | morto |
| email sem mascara | morto |
| mask sem max | morto |
| mask expoe 2 chars | morto |
| log com email | morto |
| failureReason String | morto |
| candidates 0 | morto |
| dryRun invertido | morto |
| mailEnabled nunca lido (true) | morto |
| relatorio enviado sem rotulo | morto |
| falha propaga no lote | morto |

Sobreviventes (5) tratados em src/auth/email-verification-backfill.survivors.spec.ts (commit 2c3447d), todos mortos:
- sem guarda de lista vazia: sem candidatos nao consulta links (teste; com DB real era equivalente em resultado, so evita query).
- sem 127.0.0.1 no regex: teste com http://127.0.0.1.
- fallback frontendUrl "" trocado: teste com URL ausente (mutante derruba o processo de teste; morto).
- pausa sem await e limpeza do link sem await: testes com timers/promessas pendentes.
Equivalentes: nenhum alem do contexto da guarda de lista vazia acima.

## Resultados verdes (2026-11-30, Claude Sonnet 5.5)
- npx jest src/auth: 136 testes verdes em TZ=UTC, America/Sao_Paulo, Asia/Tokyo.
- 15 execucoes seguidas em UTC: 15 verdes.
- npx tsc --noEmit | head -5: vazio.

## NAO verificado
- Geracao do link/desafio (expiresAt, hash, invalidacao do anterior) vive em AuthService.dispatchEmailVerification, fora deste refactor; mutantes la nao foram feitos aqui.
- Sem integracao real com banco/Resend (so mocks).
- Observacao herdada do original: com --force e falha de envio, o link antigo valido tambem e apagado (deleteMany pega todos os nao concluidos). Mantido.
