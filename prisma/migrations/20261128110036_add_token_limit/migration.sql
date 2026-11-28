/*
  Warnings:

  - You are about to drop the `api_tokens` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('HELPFUL', 'UNHELPFUL');

-- DropForeignKey
ALTER TABLE "api_tokens" DROP CONSTRAINT "api_tokens_providerId_fkey";

-- DropForeignKey
ALTER TABLE "api_tokens" DROP CONSTRAINT "api_tokens_userId_fkey";

-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "maxTokens" INTEGER DEFAULT 4096,
ADD COLUMN     "temperature" DOUBLE PRECISION DEFAULT 0.7;

-- AlterTable
ALTER TABLE "conversation_messages" ADD COLUMN     "feedback" "FeedbackType";

-- AlterTable
ALTER TABLE "providers" ADD COLUMN     "maxDailyTokens" INTEGER,
ADD COLUMN     "maxHourlyTokens" INTEGER,
ADD COLUMN     "maxMonthlyTokens" INTEGER;

-- DropTable
DROP TABLE "api_tokens";
