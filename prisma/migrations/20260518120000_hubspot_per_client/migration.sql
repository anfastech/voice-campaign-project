-- DropForeignKey
ALTER TABLE "HubspotIntegration" DROP CONSTRAINT IF EXISTS "HubspotIntegration_userId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "HubspotIntegration_userId_key";

-- AlterTable: replace userId with clientId. The table is empty (newly added),
-- so a destructive swap is safe.
ALTER TABLE "HubspotIntegration" DROP COLUMN IF EXISTS "userId";
ALTER TABLE "HubspotIntegration" ADD COLUMN "clientId" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "HubspotIntegration_clientId_key" ON "HubspotIntegration"("clientId");

-- AddForeignKey
ALTER TABLE "HubspotIntegration" ADD CONSTRAINT "HubspotIntegration_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: tag contacts with the client whose HubSpot they came from
ALTER TABLE "Contact" ADD COLUMN "hubspotClientId" TEXT;

-- CreateIndex
CREATE INDEX "Contact_hubspotClientId_idx" ON "Contact"("hubspotClientId");
