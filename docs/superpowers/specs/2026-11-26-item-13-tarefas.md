# Item 13 — plano Família: tarefas

Data: 2026-11-26. Contrato: `2026-11-26-conversa-contrato-item-13.md` (suposições aprovadas). Método de cada fatia: branch `feat/familia-<nome>` a partir da develop, contrato curto, implementação (haiku), revisão (sonnet), conferência independente, mutantes, 3 fusos (UTC, America/Sao_Paulo, Asia/Tokyo), integração real em contêiner descartável, relatório, merge `--no-ff`, handoff. Nada de push, deploy ou flag de produção sem pedido.

## Achado que muda a fatia 1
O código trata "grupo" como `plan === 'SHARED'` em vários pontos. A Família precisa entrar nesses pontos, senão um grupo Família não tem lançamentos, cartões e contas compartilhados. Por isso a fatia 1 é maior que "só o catálogo".

Pontos: `access-scope.service.ts` (linhas 33 e 90), `entitlements.service.ts` (48), `billing.service.ts` (87, 129, 203), `group.service.ts` (106, 117, 148, 254, 263, 271), `billing-payments.service.ts` (101, 139), `access.util.ts` (9, 41), DTOs de checkout e grant, enum Prisma `BillingPlan` e os tipos do frontend (`domain.models.ts`, `billing.service.ts`, plan-page, landing, admin-support).

## Fatia 1 — Catálogo e "grupo" (base de tudo)
- **1.1** Migration: `ALTER TYPE "BillingPlan" ADD VALUE 'FAMILY'` em arquivo próprio (o valor novo não pode ser usado na mesma transação). Sem dado a migrar.
- **1.2** `plans.catalog.ts`: `PlanId` ganha `FAMILY`; `PLAN_RANK` FAMILY = 3; `isGroupPlan(id)` (SHARED ou FAMILY); Compartilhado passa a 4 vagas; Família: 4 vagas, 15 cartões, 600 perguntas, ilimitado no resto, R$ 34,90/mês e R$ 300/ano (envs `BILLING_PRICE_FAMILY_*`), `sellable: false`.
- **1.3** Trocar cada `=== 'SHARED'` e `plan: 'SHARED'` dos pontos acima por `isGroupPlan` / `in: [SHARED, FAMILY]`. Vagas do grupo vêm da assinatura do pagador (`getPlan(sub.plan).seats`), não de `getPlan('SHARED')`.
- **1.4** Entitlements: membro de grupo herda a linha de qualquer plano de grupo ativo do pagador; Individual do pagador continua não emprestando plano.
- **1.5** Checkout recusa plano não vendável (Família) com a mensagem padrão; concessão admin (`create-grant`) aceita FAMILY, para testar as fatias seguintes sem venda (ver decisão técnica T1).
- **1.6** Frontend: tipos aceitam `FAMILY`; telas de plano e landing não mostram plano não vendável; admin mostra o plano.
- **1.7** Testes (catálogo, grupo com 3 e 4 membros, vaga extra recusada, herança de plano, isolamento entre grupos), mutantes, 3 fusos, integração real com Postgres novo (migration + convite de 3º e 4º membro), relatório, handoff.
- Risco aceito a documentar: o Compartilhado vendido hoje passa de 2 para 4 vagas pelo mesmo preço (decisão do dono).

## Fatia 2 — Metas compartilhadas por pessoa
- **2.1** Migration: tabela `GoalShare` (goalId, memberUserId, createdAt; único por par; FK com cascade).
- **2.2** `GoalsService`: criador define a lista (D2: só membros ativos do grupo Família do criador); listar metas inclui as compartilhadas com o usuário, com o dono, os aportes por pessoa e o total.
- **2.3** `contribute` aceita dono ou membro com acesso (D1): lançamento TRANSFER com `linkedGoalId` e `userId` de quem aportou; lock `FOR NO KEY UPDATE` na meta do criador (D7).
- **2.4** Editar meta: dono e membros com acesso. Apagar e mudar a lista: só o criador (403 para os demais).
- **2.5** D3: sair do grupo, remoção do membro e queda do plano apagam as linhas de `GoalShare` (no mesmo caminho que já encerra a associação); meta e aportes ficam.
- **2.6** D5: Compartilhado recusa compartilhar com a mensagem padrão de plano.
- **2.7** Frontend (tela de Metas): escolher com quem compartilhar, ver quem colocou quanto.
- **2.8** Testes, mutantes, 3 fusos, integração real (aporte concorrente de dois membros, saída de membro), relatório, handoff.

## Fatia 3 — Reservas compartilhadas por pessoa
- **3.1** Migration `EnvelopeShare` (mesma forma). **3.2** `EnvelopesService`: acesso por dono ou membro; gasto soma lançamentos com `envelopeId` de todos com acesso; D4: detalhe só do que foi marcado como compartilhado. **3.3** Regras de D2, D3, D5. **3.4** Conferir o cálculo atual de "gasto" na `EnvelopesService` (pendência do contrato, seção 7). **3.5** Frontend e relatório.

## Fatia 4 — Visão "Casa"
- **4.1** Endpoint de leitura: saldo e gastos do grupo no mês, divisão por pessoa, só itens marcados como compartilhados. **4.2** Tela. **4.3** Testes de fuso (mês) e isolamento.

## Fatia 6 — Resumo mensal por e-mail e lembrete para todos (antes da 5, pela ordem do contrato)
- **6.1** Job do dia 1 para todos os membros que não desligaram o e-mail (preferências existentes). **6.2** Lembrete de conta compartilhada para todos os membros. **6.3** Testes de fuso e de preferência desligada.

## Fatia 5 — Responsável e dependentes
- **5.1** Migration: limite mensal do dependente. **5.2** D6: responsável = pagador; dependente ocupa vaga e só vê o compartilhado com ele. **5.3** Avisos aos 80% e 100% para dependente e responsável. **5.4** Tela. Versão 1 sem aprovação de gastos.

## Fatia 7 — Tarefas da casa
- **7.1** Modelo e API de tarefa compartilhada (responsável, prazo), só Família; muda a regra "tarefa nunca é compartilhada" do item 11. **7.2** Tela. **7.3** Conferir com a 12.2 (Tarefas do bot, outro agente) antes de começar: o modelo de tarefa deve ser o mesmo.

## Fatia 8 — Bot
- **8.1** Ver metas compartilhadas, aportar, ver reservas compartilhadas, nos fluxos do menu guiado (v1.26.0). Depende das fatias 2 e 3 e do fim da 12.2 para não colidir em `conversation.service.ts`.

## Fatia 9 — Venda da Família
- **9.1** `sellable: true`, checkout Asaas, landing e cotas. Precisa de preços finais e chaves do dono. Fora do escopo até o dono pedir.

## Decisão técnica proposta (aprovar ou vetar)
- **T1:** `create-grant` aceita FAMILY desde a fatia 1 (só admin), para testar as fatias 2 a 8 sem a venda aberta.

## Ordem
1, 2, 3, 4, 6, 5, 7, 8, 9. A fatia 1 é pré-requisito de todas. Fatias 7 e 8 esperam a 12.2.

## NÃO verificado
Nada de código ainda. Falta conferir: cálculo de gasto da reserva (3.4), fluxo de cobrança do Asaas por plano (9), telas atuais de Metas e Reservas, e o job de resumo mensal existente (6).
