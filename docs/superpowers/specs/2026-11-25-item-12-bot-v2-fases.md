# Item 12: bot v2 (menu hibrido e aprendizado) — fases e tracking

Criado em 2026-11-25. Contrato: docs/superpowers/specs/2026-11-25-conversa-contrato-menu-hibrido.md. Canal inicial: Telegram (WhatsApp depois). Atualize a coluna Estado a cada merge.

| Fase | Entrega | Depende de | Estado |
|---|---|---|---|
| 12.0 | Perguntas naturais de leitura ("como esta o meu saldo?") | — | FEITA (v1.22.0, dc52a28) |
| 12.1 | Navegacao: menu em botoes no Telegram (Inicio, Tarefas, Financas, Cartao, Metas, Avisos, Conta, Ajuda), sair/voltar/menu/inicio universal, dica de atalho depois de cada operacao, ajuda com exemplos naturais | contrato da navegacao aprovado | FEITA (v1.23.0, b5d6307) |
| 12.1b | (parte da 12.1) adaptador Telegram dos botoes | 12.1a | FEITA (v1.23.0) |
| 12.0b | Escrita natural (passado, informal, "caixinha") + confirmacao com tom; contrato: 2026-11-25-conversa-contrato-item-12-0b.md | 12.1 mergeada | FEITA (v1.24.0, 565d6be) |
| 12.1c | Menu guiado: listas e perguntas em vez de "diga: ..." (lancamentos, categorias, metas, cartoes); saudacao e titulos com guia; contrato: 2026-11-26-bot-menu-guiado-contrato.md | 12.1 | FEITA (v1.26.0, a3e6a41) |
| 12.2 | Tarefas no bot: criar, listar, concluir, editar, apagar | 12.1 | FEITA (v1.27.0, 6e0673f) |
| 12.3 | Avisos (lembretes e alertas) e Conta (plano so consulta, feedback) | 12.1 | FEITA (v1.28.0, 7c62ad0) |
| 12.4 | Lacunas: Inicio (insights, previsao), Financas (categorias, lancamentos recentes), Cartao (padrao, arquivar), Metas (retirar, historico de aportes) | 12.1 | FEITA (v1.29.0; contrato 2026-12-01-conversa-contrato-item-12-4.md; parte Financas das categorias ja tinha vindo na 12.1c) |
| 12.5 | Preferencias por usuario: contador usuario+intencao (sem texto) ordena os botoes | 12.1 | FEITA (v1.30.0; contrato 2026-12-01-conversa-contrato-item-12-5.md; contagem agregada dos eventos existentes, sem tabela nova) |
| 12.6 | Curadoria manual: consentimento, texto mascarado, retencao, exclusao LGPD, tela admin | decisoes da fase 4 (texto, consentimento, 180 dias) | bloqueada pelo dono |
| 12.7 | Selah: provedor de embeddings, SQLite (catalogo + exemplos aprovados), POST /classify, /examples, /embeddings; atualizar handoff do Selah (excecao ao "stateless") | 12.6 (exemplos), contrato Selah | a fazer (repo SelahIA) |
| 12.8 | Lumen: cliente do Selah, faixas de similaridade (0,85 inicial), botoes "Voce quis dizer: X?", aprendizado com a resposta | 12.6, 12.7 | a fazer (ML fora do Lumen — decisao do dono 2026-12-01, HANDOFF §9; confirmar com o dono se sai do roadmap antes de investir) |
| 12.10 | Tutorial passo a passo (FECHAMENTO DA FASE 12): ensina o usuario a usar o bot e as funcionalidades novas dos ultimos ~300 commits (cartoes nomeados e ciclo, teto, bot no Telegram/WhatsApp, perguntas e escrita naturais, menu em botoes, planos e carteira compartilhada, importacao). Decisao do dono (2026-11-25): tutorial no app E no bot. No bot: /tutorial ou /ajuda (passo a passo com botoes). No app: planejar depois (nao detalhar agora); contrato proprio antes de implementar; so comeca quando as outras fases da 12 estiverem mergeadas | todas as fases 12.x | FEITA no bot (v1.31.0; contrato 2026-12-01-conversa-contrato-item-12-10.md; tutorial NO APP continua "planejar depois" pela decisao do dono) |
| 12.9 | Importar no bot | redesenho da logica/tela de Importar | fora desta rodada |

Regras do item: matcher por regras sempre primeiro; escrita nunca por similaridade; Selah/Configuracoes fora do menu; Plano so consulta; Selah guarda conhecimento (catalogo e exemplos aprovados mascarados), Lumen guarda dado pessoal; um subagente por vez (haiku implementa, sonnet revisa); conferencia independente e merge --no-ff na develop com handoff.
