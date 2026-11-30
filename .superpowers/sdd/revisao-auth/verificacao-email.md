# Revisao de seguranca: fluxos de link por e-mail (auth)

Data: 2026-11-30. Branch fix/revisao-auth-verificacao-email. Revisor: Claude Sonnet 5.5 (sem subagentes).
Escopo: link-challenge/*, email-verification, password-recovery, mfa-email-bypass, auth.service (dispatch), backfill + script, controllers/DTOs, RateLimitGuard (so as rotas relacionadas).

## Resultado por item
1. Aleatoriedade/hash/tempo constante: OK para links (randomBytes(32), sha256, safeEqual; link-challenge.service.ts:29,36,59). Codigo MFA: randomInt(100000,1000000) e bcrypt(10) (mfa-email-bypass.service.ts:43-44); bcrypt.compare do bcryptjs nao e timingSafeEqual explicito (info).
2. Expiracao e uso unico: links OK (link-challenge.service.ts:54 e updateMany condicional :62-66). Bypass NAO era atomico (ver ACHADO 1, corrigido).
3. Novo link invalida anteriores: OK (deleteMany pendentes, link-challenge.service.ts:31; bypass :55).
4. Limite de tentativas: RateLimitGuard (rate-limit.guard.ts:69-75, :289): 5 tentativas/10 min por bypassChallengeId, 3 pedidos/15 min por desafio de login. Nao ha contador no servico (ver ACHADO 3).
5. Enumeracao: mesma mensagem (password-recovery.service.ts:35-40, testado). Tempo diferente (ACHADO 2). Bypass exige challengeId do login, nao e-mail. resend exige token.
6. URL do link: so config app.frontendUrl (link-challenge.service.ts:72); nenhum header do cliente. Backfill e script usam a mesma via. OK.
7. Reset: revoga todas as sessoes (password-recovery.service.ts:68-71), nao emite tokens, DTO exige IsStrongPassword + tamanho (reset-password.dto.ts). verifyEmail marca so o userId do desafio. OK.
8. userId vem do desafio/token: OK (auth-email.controller.ts:48 usa user.sub; teste novo).
9. Logs: so userId/challengeId; backfill usa maskEmail. Nenhum token/otp em log. Info: errorMessage(error) do provedor de e-mail pode conter o e-mail (password-recovery.service.ts:57, mfa-email-bypass.service.ts:72).

## Achados
- ALTA: nenhum.
- MEDIA 1 (CORRIGIDO, commit fix(auth)): mfa-email-bypass.service.ts verify() fazia findUnique + update por id. Dois verify simultaneos com o mesmo codigo emitiam dois pares de tokens (uso unico quebrado). Correcao: updateMany com completedAt:null e count===0 vira 401. Teste: mfa-email-bypass.race.spec.ts (falhava antes: 2 fulfilled).
- MEDIA 2 (so registrado): forgotPassword tem tempo diferente para e-mail existente (deleteMany+create no banco antes de responder) e inexistente (retorno imediato) - enumeracao por tempo. Mitiga: rate limit 3/15min por ip+email. Correcao minima: fazer o trabalho em background (void) ou equalizar; muda comportamento/testes, deixado para decisao.
- MEDIA 3 (so registrado, decisao de produto): o limite de tentativas do codigo de 6 digitos vive so no RateLimitGuard (por bypassChallengeId, 5/10min). Cada novo pedido de codigo gera outro bypassChallengeId (3 pedidos/15min por desafio de login), logo ~15 palpites por desafio de login (chance ~1,7e-5). Se o Redis cair, o guard cai para memoria por processo (rate-limit.guard.ts:221). Correcao minima: contador de tentativas na linha do desafio (exige coluna no schema = migracao) ou chave do limite pelo userId.
- BAIXA 4: reset nao invalida codigo de bypass MFA pendente nem outros links (10 min). reset-password nao e transacional (senha trocada e falha ao revogar sessoes deixa link consumido).
- BAIXA 5: verify do bypass nao conclui o desafio MFA_LOGIN original (ele continua valido ate expirar, 5 min).
- INFO: ResetPassword/VerifyEmail limitados por IP (20/15min e 10/15min); segredo de 256 bits torna forca bruta inviavel. Codigo de 6 digitos com bcrypt: se o banco vazar, 900 mil combinacoes quebram em minutos (inerente ao 6 digitos; TTL 10 min).
- INFO: nao existe fluxo de troca de e-mail no escopo; se surgir, o link de confirmacao nao esta atrelado ao e-mail (marca o usuario, nao o endereco).

## Mutantes (58 no total; 2 rodadas, suite src/auth + src/common/guards)
Mortos de primeira (33): M01 M04 M05 M06 M08 M09 M10 M11 M13 M14 M16 M18 M20-M23 M25-M30 M33-M35 M51 M52 M54 M55 (M26 e M33 morrem por erro de compilacao/execucao do mutante, nao por assercao).
Sobreviveram e foram mortos com testes novos (23): M02 M03 M12 M15 M19 M24 M31 M32 M36-M38 M40-M50 M53 (link-challenge.service.spec, password-recovery.service.spec, email-verification.service.spec, auth-email.controller.spec, mfa-email-bypass.service.spec).
Mutantes sobre o codigo corrigido: M39 (anchor antigo) trocado por M56 morto, M57 morto, M58 morto.
Equivalentes (2): M07 (=== em vez de safeEqual: funcionalmente igual, so perde tempo constante; sem teste observavel) e M17 (sem encodeURIComponent: base64url nao tem caracteres a escapar).
Sobreviventes: 0 alem dos equivalentes. M03 (completedAt) so morre com teste que isola a checagem do updateMany.

## Verificacao (2026-11-30, Claude Sonnet 5.5)
- jest src/auth: 25 suites, 158 testes verdes em TZ=UTC, America/Sao_Paulo e Asia/Tokyo.
- 15 execucoes seguidas em UTC dos specs novos: 15/15 verdes (31 testes).
- npx tsc --noEmit: vazio. git status limpo apos os mutantes.

## NAO verificado
- Integracao real com Postgres/Redis em contêiner: corrida do updateMany foi testada com mock em memoria, nao com banco real.
- Tempo de resposta real (ACHADO 2) nao foi medido.
- Comportamento do RateLimitGuard com Redis fora do ar nao foi exercitado.
- src/scripts/send-verification-emails.ts (CLI) lido, nao executado; cobertura do backfill vem dos specs existentes.
- Templates de e-mail (conteudo do link/otp) nao revisados alem do uso da URL.
