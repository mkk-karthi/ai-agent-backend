/*
  Warnings:

  - You are about to drop the column `thresholdTokens` on the `providers` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "providers" DROP COLUMN "thresholdTokens",
ADD COLUMN     "max5HoursTokens" INTEGER,
ADD COLUMN     "maxMonthlyTokens" INTEGER;
