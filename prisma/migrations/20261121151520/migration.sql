/*
  Warnings:

  - You are about to drop the column `max5HoursTokens` on the `providers` table. All the data in the column will be lost.
  - You are about to drop the `api_tokens` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "api_tokens" DROP CONSTRAINT "api_tokens_providerId_fkey";

-- DropForeignKey
ALTER TABLE "api_tokens" DROP CONSTRAINT "api_tokens_userId_fkey";

-- AlterTable
ALTER TABLE "providers" DROP COLUMN "max5HoursTokens",
ADD COLUMN     "maxHourlyTokens" INTEGER;

-- DropTable
DROP TABLE "api_tokens";
