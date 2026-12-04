# Contrato 12.10 (parte BOT) — Tutorial passo a passo (fechamento da fase 12)

Data: 2026-12-01. Sessão autônoma (Qwen) sob o item 12 aprovado (`docs/superpowers/specs/2026-11-25-item-12-bot-v2-fases.md`, linha 12.10). **Decisão de sessão — dono veta ao voltar.** Máquina leve: `nice -n 19 ionice -c3`, jest `--maxWorkers=2`.

## Guarda do portão
A linha 12.10 diz "só começa quando as outras fases da 12 estiverem mergeadas". Interpretação da sessão: as fases IMPLEMENTÁVEIS no Lumen estão mergeadas (12.0–12.5, v1.22–v1.30); as demais estão fora do caminho por decisão/escopo — 12.6 bloqueada pelo dono, 12.7 é o repo SelahIA, 12.8 depende de ML que o dono tirou do Lumen (2026-12-01, HANDOFF §9), 12.9 fora desta rodada. O dono mandou "continuar todas as fases"; tutorial é a única entrega restante no repo. **Se o dono discordar do portão, reverter é apagar um subtree — nada de outra fatia depende daqui.**

## Escopo
- **SÓ O BOT** (`/tutorial` com botões), como a linha da fase manda. A parte APP continua "planejar depois, contrato próprio" — nada aqui.
- Tutorial = **árvore estática no formato do menu** (mesma máquina: `handleMenuAction`, botões, Voltar/Menu, DUPLICATE, eventos). Nenhuma máquina de estado nova, nenhuma tabela, nenhuma migration.

## Decisões
- **D1 — Arvore nova `tutorial.tree.ts`** (não entra na numeração das areas do menu raiz como área): nó `tutorial` com intro convite + 9 botões (▶️ Começar e os 8 passos). Passos `tutorial.1..8`: tela única = título `N/8 · tema` + intro curta + botões ⏮️ Voltar (n>1) e ➡️ Continuar (`tutorial.N+1`); no 8, ✅ Terminar → folha de instrução `tutorial.done` (texto de despedida). Cada passo cabe numa tela (sem corte).
- **D2 — Entrada**: intenção nova `tutorial` (matcher: frases exatas `tutorial`, `/tutorial` se a normalização engolir a barra, `tour`, `me ensina`, `me ensina a usar o bot`, `como funciona`, `como uso o bot`) — SEM preposição solta que brigue; a frase `ajuda` continua devolvendo a ajuda de texto de sempre, que passa a citar o tutorial. Em `handleMessage`: rascunho aberto → tutorial **não** cancela nada — responde INFO curto ("termine ou digite cancelar; depois é só dizer tutorial") e o rascunho segue (mesma política de help/import). Sem rascunho: abre o nó do tutorial (kind MENU, botões; evento `tutorial` RECOGNIZED).
- **D3 — Raiz ganha a 9a opção** `🎓 Tutorial` (ultima, antes fica tudo como está), pra caber num toque sem saber a palavra; spec de 8 areas passa a 9. Preferências (12.5) valem: abrir passos conta `menu_nav:tutorial.N` e sobe "Tutorial" na raiz de quem usa.
- **D4 — Conteudo dos 8 passos** (o que as fases 12 entregaram + o essencial anterior): 1 falar do seu jeito; 2 lançar despesa/receita/parcelado/guardar (sempre com previa + confirmar); 3 os botoes e o "menu"/"voltar"/"cancelar"; 4 ler sem pedir (saldo/resumo/vencimentos/previsao/insights/ultimos); 5 metas (criar/guardar/retirar/historico); 6 cartoes (nomeados, limite/teto, padrao, arquivar); 7 tarefas + lembretes + alertas; 8 fechar (feedback, reportar bug, importar nota é no app, dica final). Cada tela mostra as frases entre aspas, sem botao "executar" — apertar botão de ação no meio do tour abandonaria o tour; o usuario digita quando quiser (a dica de atalho depois de cada operacao real jaensina o resto).
- **D5 — Sem estado de progresso**: "tutorial" sempre abre a tela-convite; continuar/voltar são botões que carregam o id do passo (como o menu). Retomar exatamente onde parou fica FORA (decisão de simplicidade; o convite lista os 8 passos para pular direto).
- **D6 — Texto sem emoji de excesso e sem "você" forçado**, tom do bot (emojis só nos títulos dos botões, como o menu).

## Fora
- Tutorial no app, progresso persistido, personalizar ordem, deep-link por feature, onboarding forçado na primeira mensagem.

## Verificação planejada
- Matcher: frases do tutorial casam; vizinhas ("meus insights", "como está o meu saldo?", "minha previsao", "menu") não são roubadas.
- Spec do motor: convite abre MENU com 9 botoes; nav 1→2→3 por botao com eventos `menu_nav:tutorial.N`; despedida HELP; "tutorial" com rascunho aberto = INFO curto e rascunho intacto; raiz com 9 opcoes; ajuda cita o tutorial.
- Atualizar specs que enumeram a raiz (8→9 areas) e contagens.
- Mutantes ~6; integracao real descartavel (convite por texto, nav por messageId de botao, eventos, isolamento A/B, rascunho intacto); karma por régua (front nao muda).
- Baselines: backend 189/4278 antes desta fatia; conversa 2237×3 fusos; karma 627/628.
