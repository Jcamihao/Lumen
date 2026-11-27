-- Item 13 (fatia 3): reservas compartilhadas por pessoa (contrato 2026-11-26, secao Dados).
-- Linha = o membro recebe a reserva. Escrita a mao: so CREATE TABLE, indices e FKs.

-- CreateTable
CREATE TABLE "EnvelopeShare" (
    "id" TEXT NOT NULL,
    "envelopeId" TEXT NOT NULL,
    "memberUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnvelopeShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EnvelopeShare_envelopeId_memberUserId_key" ON "EnvelopeShare"("envelopeId", "memberUserId");

-- CreateIndex
CREATE INDEX "EnvelopeShare_memberUserId_idx" ON "EnvelopeShare"("memberUserId");

-- AddForeignKey
ALTER TABLE "EnvelopeShare" ADD CONSTRAINT "EnvelopeShare_envelopeId_fkey" FOREIGN KEY ("envelopeId") REFERENCES "Envelope"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvelopeShare" ADD CONSTRAINT "EnvelopeShare_memberUserId_fkey" FOREIGN KEY ("memberUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
