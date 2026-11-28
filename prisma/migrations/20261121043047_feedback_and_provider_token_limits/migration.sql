-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('HELPFUL', 'UNHELPFUL');

-- AlterTable
ALTER TABLE "conversation_messages" ADD COLUMN     "feedback" "FeedbackType";

-- AlterTable
ALTER TABLE "providers" ADD COLUMN     "maxDailyTokens" INTEGER,
ADD COLUMN     "thresholdTokens" INTEGER;
