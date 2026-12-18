-- Sessions get an optional password and a party-wide default; houses arrive,
-- with each roster row optionally sworn to one.
-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "passwordHash" TEXT;

-- AlterTable
ALTER TABLE "CampaignMember" ADD COLUMN     "houseId" TEXT;

-- AlterTable
ALTER TABLE "PartySettings" ADD COLUMN     "defaultCampaignId" TEXT,
ADD COLUMN     "defaultSetAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "House" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "words" TEXT NOT NULL DEFAULT '',
    "ownerId" TEXT,
    "headId" TEXT,
    "keeperId" TEXT,
    "virtue" TEXT NOT NULL DEFAULT '',
    "taboo" TEXT NOT NULL DEFAULT '',
    "honor" INTEGER NOT NULL DEFAULT 0,
    "shame" INTEGER NOT NULL DEFAULT 0,
    "treasury" INTEGER NOT NULL DEFAULT 0,
    "boons" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "House_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "House_campaignId_name_key" ON "House"("campaignId", "name");

-- CreateIndex
CREATE INDEX "CampaignMember_houseId_idx" ON "CampaignMember"("houseId");

-- AddForeignKey
ALTER TABLE "CampaignMember" ADD CONSTRAINT "CampaignMember_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "House"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "House" ADD CONSTRAINT "House_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "House" ADD CONSTRAINT "House_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Owner"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "House" ADD CONSTRAINT "House_headId_fkey" FOREIGN KEY ("headId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "House" ADD CONSTRAINT "House_keeperId_fkey" FOREIGN KEY ("keeperId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;

