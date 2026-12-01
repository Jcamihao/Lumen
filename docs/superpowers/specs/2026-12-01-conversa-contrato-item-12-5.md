# Contrato 12.5 — Preferências por usuário (contador usuario+intenção ordena os botões)

Data: 2026-12-01. Sessão autônoma (Qwen) sob o item 12 aprovado (`docs/superpowers/specs/2026-11-25-item-12-bot-v2-fases.md`, linha 12.5; contrato-mãe `2026-11-25-conversa-contrato-menu-hibrido.md`, decisão 5). **Decisão de sessão — dono veta ao voltar.** Máquina leve: tudo `nice -n 19 ionice -c3`, jest `--maxWorkers=2`.

## Entrega
Quem mais usa uma opção do menu vê aquela opção mais em cima. Contagem por usuário+intencao, SEM texto (só a etiqueta da intenção, que já é dado sem PII), sem tabela nova.

## Decisões
- **D1 — Fonte da contagem é o `ConversationEvent` que JÁ existe** (`menu_nav:<nodeId>` grava em toda abertura de seção/instrução; a folha por botão e por texto grava a intenção resolvida). Nenhum dado novo é armazenado — "contador" é agregado, não coluna. Sem migration, sem `prisma generate` novo.
- **D2 — Chave de uso por opção (função pura, módulo novo `menu.usage.ts`):** seção (tem filhos) e folha de instrução = o proprio evento de abrir (`menu_nav:<id>`; instrução grava esse mesmo evento); folha de frase = a intenção que `matchIntent` tira da frase da folha (ex.: `ultimos_lancamentos`) — assim o uso POR TEXTO conta igual ao uso por botão. Frase de folha que não casa nenhuma intenção ganha chave `unused:<id>` (inexistente em evento → fica sempre na ordem da árvore). Duas folhas que resolvem a mesma intenção compartilham o sinal (aceito; são ações irmãs).
- **D3 — Ordenação na renderização** (`menu.view`): `menuText` e `menuViewOf` ganham um 3o argumento opcional `counts?: ReadonlyMap<string, number>`; filhos são ordenados por contagem descendente, empate mantém a ordem da árvore (estável). Sem o argumento (ou mapa vazio) o menu é exatamente o de hoje — o padrão nunca muda.
- **D4 — Onde busca:** o motor faz UM `groupBy({ by: ['intent'], where: { userId, intent: { in: chaves dos filhos do nó aberto } }, _count })` por render de menu (raiz, seção, folha-instrução não precisa — não lista filhos, mas o caminho atual chama igual; chaves = só os filhos do nó aberto, conjunto limitado pela árvore). Erro na consulta → menu na ordem da árvore (nunca pior que hoje).
- **D5 — Janela: tudo que existe** (sem decaimento). Simplicidade; decaimento/janela fica para o dono pedir.
- **D6 — Isolamento:** a contagem filtra por userId e as chaves só vêm da árvore estática; nenhum dado de outra conta entra na ordem (spec de isolamento: uso de A não reordena o menu de B).
- **D7 — Quem reordena é só o MENU** (raiz e seções). Listas numeradas de escolha (metas, cartões, "qual meta?") NÃO reordenam — são sobre dado do usuário, não sobre opção de menu.
- **D8 — App e Telegram recebem a mesma ordem** (o `reply.menu.options` já é o que o canal desenha; o `menuText` numera igual). Nada no front.

## Fora
- Nenhum botão novo, nenhum texto novo, nenhuma mudança de árvore.
- Persistência de preferência editável ("fixar") — não pedida.
- Curadoria/texto/aprendizado (12.6/12.7/12.8).

## Verificação planejada
- Spec puro do `menu.usage` (chaves por tipo de nó) e da ordenação estável no `menu.view`.
- Spec do motor: uso repetido por texto reordena a próxima abertura; uso por botão conta; erro no groupBy mantém ordem; menu vazio/sem eventos identico ao de hoje.
- Isolamento `describe 15`: A usa, B continua na ordem da árvore; groupBy com filtro de dono.
- Fake `conversationEvent.groupBy` no fixture respeitando `where` (operador que não conhece lança erro, como o resto).
- Mutantes próprios (~8); integração real descartável: usa "ultimos lancamentos" 3×, abre Finanças, confere primeira linha; B abre e vê a ordem da árvore; ambiente derrubado no fim.
- Baseline a bater: backend 186 suítes/4248; conversa 2207×3 fusos; karma 627/628 (falha conhecida da Familia).
