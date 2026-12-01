export type EmailVerificationBackfillOptions = {
  /** Sem isso e ensaio: lista quem receberia, nao envia nem grava nada. */
  send: boolean;
  /** Restringe a um unico email (bom para testar na propria caixa primeiro). */
  email?: string;
  limit?: number;
  /** Pausa entre envios, para respeitar o limite de requisicoes do provedor. */
  delayMs: number;
  /** Reenvia tambem para quem ja tem um link valido na caixa (invalida o antigo). */
  force: boolean;
  /** Permite links apontando para localhost (so faz sentido em teste local). */
  allowLocalhost: boolean;
};

export type EmailVerificationBackfillReport = {
  dryRun: boolean;
  candidates: number;
  skippedAlreadyHasLink: number;
  sent: number;
  failed: number;
  lines: string[];
};
