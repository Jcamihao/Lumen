# Contrato da fatia 12.3 — Avisos (lembretes e alertas) e Conta no bot

Contexto: item 12 do roadmap (bot v2) aprovado pelo dono; a área Avisos/Conta e "Plano só consulta, mudança fica no app" foram aprovadas no contrato do menu híbrido (`2026-11-25-conversa-contrato-menu-hibrido.md`) em 2026-11-25. Este documento decide o resto. É decisão da sessão registrada para o dono vetar ao voltar — quem implementa executa o que está aqui. Padrão técnico da 12.2 (rascunho + confirmação + módulos puros + isolamento por id+userId).

## Decisões

**D1 — Vocabulário (matcher).**
- Ler lembretes: `meus lembretes`, `listar lembretes`, `lembretes` (intents de leitura `reminders`).
- Ler alertas: `meus alertas`, `alertas`, `minhas notificacoes`, `notificacoes`, `meus avisos` (`alerts`). "Avisos" é o nome da ÁREA do menu; a frase que abre a central é "meus avisos" porque o usuário não sabe o nome interno.
- Escrever lembrete: `criar lembrete X`, `novo lembrete X` (`create_reminder`); editar/apagar exigem a palavra `lembrete` no corpo, como tarefa na 12.2 (`edit_reminder`, `delete_reminder`). Não existe "concluir lembrete" (envio é automático). "me lembre de X" fica fora (D10).
- Marcar alerta: EXIGEM a palavra `alerta`/`aviso`/`notificacao` como editar/apagar de tarefa na 12.2 (`mark_alert`): `marcar alerta X`, `li o alerta X`, `li o aviso X`. "já li X" sem a palavra fica fora — X ali pode ser livro, notícia, termo de uso, não um alerta do app (emenda da implementação ao rascunho desta sessão). marcar todos: `marcar todos os alertas`, `li todos os alertas`, `marcar todos os avisos`, `li todos os avisos` (`mark_all_alerts`). O "marcar todos" sozinho NÃO vale (colidiria com "concluir todas as tarefas").
- Conta: `meu plano`, `qual meu plano`, `meus limites`, `meu limite` (`my_plan`).
- Feedback: mensagem começando com `feedback` ou `comentario` → tipo FEEDBACK; começando com `reportar/relatar (um) bug` → BUG_REPORT (`send_feedback`, corpo na mesma mensagem; vazio pergunta uma vez).

**D2 — Hora do lembrete: 09:00 no fuso do usuário, sempre.** O modelo `Reminder.remindAt` é um instante; o bot não entende hora ("às 14h" fica fora, D10). Data no corpo só sai dos tokens que o parser global já aceita (hoje, dd/mm(/aaaa)) — "amanhã" segue fora do parser global (limitação conhecida da 12.2; quando o parser global ganhar "amanhã", isto propaga sozinho). Sem data no corpo = **amanhã**, calculado com `localToday(now, tz) + 1 dia` (o dia de quem fala, não o UTC). A data escolhida vira o instante UTC das 09:00 no `User.timezone` do usuário (offset lido por `Intl`; fuso do Brasil sem DFS desde 2019, ainda assim o cálculo é por offset, não por −3h fixo). Data **anterior a hoje** → erro (`A data do lembrete precisa ser hoje ou depois.`). Se as 09:00 de hoje já passaram, cria mesmo assim — o job dispara na sequência (aceito: lembrete de hoje vale pelo aviso).

**D3 — Editar lembrete: uma mudança por mensagem** (máquina da 12.2): `título/nome X`, `data/para/prazo <token>`. Sem `sem data` (o modelo exige `remindAt`) — resposta dedicada. Data nova = 09:00 do novo dia no fuso. Conflito de `updatedAt` entre escolha e confirmação recusa (padrão 8b). Editar um alerta `SENT` reativa para `SCHEDULED` porque o `RemindersService.update` faz isso (é o comportamento da tela, não do bot). Apagar é a palavra `apagar` (ou flag REST `delete:true`), sem cascata (lembrete não tem filhos). Editar/apagar veem todos os status; a busca é contém (sem acento/caixa), até 5 candidatos numerados.

**D4 — Leituras.**
- `meus lembretes`: só `SCHEDULED`, por `remindAt` asc, máx. 10 linhas + `+N outros`; linha `1) Título · hoje às 09:00` / `dd/mm às 09:00` (data atrasada aparece com a data). Vazio: `Nenhum lembrete agendado.` Sem filtros "de hoje/atrasadas" (fora desta fatia).
- `meus alertas`: os 20 mais novos do `NotificationsService.list`, sem número (ler não seleciona): `- Título · dd/mm · não lido|lido`, cabeçalho com contagem de não lidos (`Alertas (3 não lidos):`). Vazio: `Nenhum alerta.`

**D5 — Marcar alerta.** Rascunho `ALERT_MARK` com ação `ONE` (busca corpo nos **não lidos**, numerados) ou `ALL`. ONE: escolha o número → prévia `Marcar como lido: X` → `confirmar`. ALL: prévia com a contagem (`Marcar como lidos: 3 alertas.`) → `confirmar`; aplica em loop com `markAsRead(id)` do serviço (não há updateMany no serviço; alcance aceito = os não lidos **entre os 20 listados**). Nada para marcar → `Nenhum alerta para marcar.` e nada é gravado. O esboço antigo dizia "aplica direto sem confirmação"; os estados de `PendingAnswer` (só UPDATED/ASK/ERROR) não têm saída "aplicar e fechar" no meio de um rascunho, e o `confirmar` uniforme do motor venceu — registrado aqui como desvio do rascunho da sessão.

**D6 — Conta é só consulta (aprovado pelo dono).** `meu plano` usa `EntitlementsService.getUsage`: `Seu plano: <label do plans.catalog> (Grátis/Individual/Compartilhado/Família).` + uma linha por recurso `Metas: 2 de 5` (limite `null` = `sem limite`) e `Selah: 3 de 10 (renova em 01/12)`. Com `enforced` false (billing desligado no ambiente), mostra só o plano + `Limites não estão ativos no momento.` (conferir o espelho da tela na implementação). Pedir pra mudar plano/assinar/cancelar responde `Mudar de plano é pela tela: menu Conta > Assinatura.` e nada mais.

**D7 — Feedback.** Rascunho `FEEDBACK`: tipo pelo verbo (D1); `message` = texto completo (regras do DTO: 12–5000; menos que 12 = erro com a pergunta de novo); `subject` = primeiros 60 caracteres da mensagem (DTO exige 4–120); `canContact:false`, sem `rating`/`area`/`severity` (campos opcionais; a nota 1–5 é da página de testadores). Corpo vazio pergunta a mensagem uma vez. Prévia mostra tipo + texto truncado; confirmar chama `SupportRequestsService.create(userId, email, dto)` com o `User.email` (não-nulo no schema). Anti-spam: a limitação de taxa do canal basta (decisão; sem limite extra por sessão).

**D8 — Menu e ajuda.** Raiz passa a ter **8 áreas**: início, financas, cartao, metas, tarefas, **avisos**, **conta**, ajuda (espec do menu atualizado; Ajuda continua por último).
- `📣 Avisos` (guia `lembretes e alertas`): Meus lembretes, Criar/Editar/Apagar lembrete, Meus alertas, Marcar todos os alertas.
- `👤 Conta` (guia `plano, limites e feedback`): Meu plano, Enviar feedback, Reportar bug, Mudar de plano (instrução apontando a tela).
- Ajuda ganha as seções `📣 Avisos` e `👤 Conta`; toda frase citada tem que casar no matcher (spec dos textos didáticos).

**D9 — Sem gate de plano** em lembretes, alertas, consulta de conta e feedback (consistência com tarefas, D3 da 12.2). Os limites aparecem na consulta de Conta, não como bloqueio aqui.

**D10 — Fora desta fatia.** Hora customizada e "me lembre de X"; "amanhã"/dias da semana no parser global; vínculo lembrete↔tarefa/lançamento/meta pelo bot (fica null; a tela continua criando com vínculo); apagar/expirar notificação; mudar plano, pagamento e cobrança no bot; nota 1–5 e área no feedback do bot; filtros extras de lembrete; qualquer gate de plano.

## Máquinas novas no motor

- `REMINDER` (criar): título (pergunta única) + data do corpo (D2) → prévia `Criar lembrete: X · amanhã às 09:00.` → confirmar → `RemindersService.create` (que agenda no LifeEngine e invalida o dashboard de graça).
- `REMINDER_CHANGE` (EDIT/DELETE): máquina idêntica à `TASK_CHANGE` da 12.2 (busca → número OU nova busca → uma mudança por mensagem → prévia antes→depois → confirmar; apagar exige a palavra).
- `ALERT_MARK` (ONE/ALL): D5.
- `FEEDBACK`: D7.
- Leituras `reminders`, `alerts`, `my_plan`: INFO, sem rascunho.

Gravação sempre pelos serviços do domínio (nunca Prisma cru de escrita), leitura com id+userId, alvo relido antes de aplicar, confirmação forjada de outro usuário = 404, tom sem emoji (emoji só no menu, padrão menu guiado).
