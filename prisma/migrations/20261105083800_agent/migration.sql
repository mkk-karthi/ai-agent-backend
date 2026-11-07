-- CreateEnum
CREATE TYPE "AgentFieldType" AS ENUM ('SMALL_TEXT', 'LONG_TEXT', 'DOCUMENT', 'IMAGE', 'FILE', 'SELECT');

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "agentId" INTEGER,
ADD COLUMN     "agentSubmittedDetails" JSONB;

-- CreateTable
CREATE TABLE "agent_fields" (
    "id" SERIAL NOT NULL,
    "agentId" INTEGER NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "label" VARCHAR(255) NOT NULL,
    "type" "AgentFieldType" NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "maxFile" INTEGER NOT NULL DEFAULT 1,
    "selectOptions" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agents" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "thumbnailImage" VARCHAR(500),
    "description" TEXT,
    "systemPrompt" TEXT NOT NULL,
    "toolId" INTEGER NOT NULL,
    "status" "Status" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tools" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "status" "Status" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "tools_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_fields_agentId_idx" ON "agent_fields"("agentId");

-- CreateIndex
CREATE INDEX "agents_toolId_status_idx" ON "agents"("toolId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "tools_name_key" ON "tools"("name");

-- CreateIndex
CREATE INDEX "tools_status_idx" ON "tools"("status");

-- AddForeignKey
ALTER TABLE "agent_fields" ADD CONSTRAINT "agent_fields_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "tools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
