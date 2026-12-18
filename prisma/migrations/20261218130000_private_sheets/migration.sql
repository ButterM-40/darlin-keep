-- A sheet uploaded inside a private session belongs to it.
-- AlterTable
ALTER TABLE "Template" ADD COLUMN     "campaignId" TEXT;

-- CreateIndex
CREATE INDEX "Template_campaignId_idx" ON "Template"("campaignId");

-- AddForeignKey
ALTER TABLE "Template" ADD CONSTRAINT "Template_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

