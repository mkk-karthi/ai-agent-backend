/*
  Warnings:

  - You are about to drop the column `toolCalls` on the `conversation_messages` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "conversation_messages" DROP COLUMN "toolCalls",
ADD COLUMN     "isError" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "providers" ADD COLUMN     "visionModel" VARCHAR(255);

-- CreateTable
CREATE TABLE "conversation_tool_calls" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "conversationMessageId" UUID NOT NULL,
    "toolType" VARCHAR(100) NOT NULL,
    "toolRequest" TEXT NOT NULL,
    "toolResponse" TEXT,
    "isError" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_attachments" (
    "id" UUID NOT NULL,
    "conversationMessageId" UUID NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "storedName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "path" VARCHAR(500) NOT NULL,
    "extractedText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversation_tool_calls_conversationMessageId_key" ON "conversation_tool_calls"("conversationMessageId");

-- CreateIndex
CREATE INDEX "conversation_tool_calls_conversationId_idx" ON "conversation_tool_calls"("conversationId");

-- CreateIndex
CREATE INDEX "conversation_tool_calls_conversationMessageId_idx" ON "conversation_tool_calls"("conversationMessageId");

-- CreateIndex
CREATE INDEX "message_attachments_conversationMessageId_idx" ON "message_attachments"("conversationMessageId");

-- AddForeignKey
ALTER TABLE "conversation_tool_calls" ADD CONSTRAINT "conversation_tool_calls_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_tool_calls" ADD CONSTRAINT "conversation_tool_calls_conversationMessageId_fkey" FOREIGN KEY ("conversationMessageId") REFERENCES "conversation_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_conversationMessageId_fkey" FOREIGN KEY ("conversationMessageId") REFERENCES "conversation_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
