# 12.5 — Preferências por usuário no menu (resultado)

Data: 2026-12-01. Branch `feat/bot-preferencias-12-5` (base develop `4e09f82` = fechamento 12.4). Contrato: `docs/superpowers/specs/2026-12-01-conversa-contrato-item-12-5.md` (D1–D8, decisão da sessão — dono veta ao voltar). Commits: contrato, `cd3def9` feat, `87b3130` refactor (simplificação vinda dos mutantes). Máquina leve o tempo todo (`nice -n 19 ionice -c3`, jest `--maxWorkers=2`).

## O que entrou
- **`menu.usage.ts` (puro):** chave de uso por opção — seção/folha-instrução = `menu_nav:<id>` (o evento que o motor JÁ grava ao abrir); folha de frase = a intenção que `matchIntent` tira da frase da folha (uso digitado e por botão valem igual); folha sem ação/frase sem match = `unused:<id>` (nunca conta, fica na ordem da árvore). `orderForRender` ordena por contagem descendente; empate = ordem da árvore (estabilidade garantida da ordenação ES2019); sem contagem, árvore pura.
- **`menu.view`:** `menuText` e `menuViewOf` ganharam `counts?` opcional — App (lista numerada) e Telegram (botões) recebem a mesma ordem. Assinatura antiga continua válida (padrão = árvore).
- **Motor:** `menuUsageCounts` faz UM `groupBy(by: ['intent'], where: { userId, intent: { in: chaves do nó aberto } }, _count)` por render de menu (raiz/seção/ saídas "menu"/"voltar"/"sair" com e sem rascunho). Erro na consulta → mapa vazio → ordem da árvore (a preferência nunca quebra o menu).
- **Nada no banco:** nenhum modelo novo, nenhuma migration — a contagem é agregado dos `ConversationEvent` existentes (só etiquetas de intenção, nunca texto = "sem texto" do roadmap). Nada no front (menu é data-driven).

## Decisões registradas além do contrato
- O guard de chaves vazias e o desempate por índice caíram na revisão por mutantes: ordenação JS é estável (empate já guarda a árvore) e `in: []` é inofensivo — menos código, mesmos mutantes mortos.
- Seção do root NÃO herda a contagem das folhas do subtree (D2): área sobe por abertura, folha por uso. Num app sem botões (HTTP/WhatsApp) nada gera `menu_nav` de área — lá a ordem fica na árvore; é o esperado (o roadmap fala dos BOTÕES, que são do Telegram).

## Verificações
- tsc limpo; backend **189 suítes / 4278 testes**; conversa **2237 × 3 fusos** (UTC/SP/Tóquio).
- Specs novas: `menu.usage.spec.ts` (9), `menu-preferences.spec.ts` (motor, 8: árvore pura sem uso; área 2× sobe na raiz; texto sobe folha; botão sobe folha; intenção do texto sobe a folha-irmã; instrução; erro no groupBy degrada; groupBy só com chaves do nó aberto), isolamento `describe 15` (3: A usa e B/C na árvore; toda contagem com userId no where; folha/instrução de A não mexem em B).
- **Mutantes 11/11 mortos** (`~/tmp-lumen/mutantes-12-5.sh`, cópia aqui) — a 1ª rodada teve 3 vivos, todos equivalentes/resolvidos por simplificação (não por spec nova).
- **Integração real descartável 9/9 rc=0** (`integrar-12-5.sh` + `integracao-12-5.mjs`, bins PG18/Redis8 5546/6392 + backend real 3100, derrubado no fim): groupBy real do Prisma sobre PG real; `menu_nav` injetado via psql (o app não tem endpoint de botão — os botões são do Telegram; o que se valida aqui é a LEITURA); Finanças 2×+Tarefas 1× sobem na raiz em A, B zero-uso na árvore com os eventos de A no mesmo banco; DUPLICATE não conta; "sair" mostra o menu preferido.
- karma **627/628** (única falha = EnvelopesCard conhecida da Familia, pré-existente) — front intocado, roda só por régua.

## NÃO verificado
- Telegram real (botões) — o adaptador só repassa `reply.menu.options`; a ordem vem do motor, coberta em spec.
- WhatsApp real (sem botões; ordem da árvore).
- Volume: `groupBy` usa o índice do FK (`userId` líder do unique composto) — sem medição em base grande.
- Decaimento/janela de contagem: conta tudo que existe (D5); se um dia pesar, é item novo.
