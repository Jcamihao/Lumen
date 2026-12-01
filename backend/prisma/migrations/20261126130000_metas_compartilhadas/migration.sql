-- Item 13 (fatia 2): metas compartilhadas por pessoa (contrato 2026-11-26, secao Dados).
-- Linha = o membro recebe a meta. Escrita a mao: so CREATE TABLE, indices e FKs.

-- CreateTable
CREATE TABLE "GoalShare" (
    "id" TEXT NOT NULL,
    "goalId" TEXT NOT NULL,
    "memberUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoalShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoalShare_goalId_memberUserId_key" ON "GoalShare"("goalId", "memberUserId");

-- CreateIndex
CREATE INDEX "GoalShare_memberUserId_idx" ON "GoalShare"("memberUserId");

-- AddForeignKey
ALTER TABLE "GoalShare" ADD CONSTRAINT "GoalShare_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "Goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoalShare" ADD CONSTRAINT "GoalShare_memberUserId_fkey" FOREIGN KEY ("memberUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
