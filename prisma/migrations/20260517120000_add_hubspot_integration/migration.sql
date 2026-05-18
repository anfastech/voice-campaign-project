-- AlterTable
ALTER TABLE "Contact" ADD COLUMN "hubspotContactId" TEXT;

-- CreateIndex
CREATE INDEX "Contact_hubspotContactId_idx" ON "Contact"("hubspotContactId");

-- CreateTable
CREATE TABLE "HubspotIntegration" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "portalId" TEXT,
    "hubDomain" TEXT,
    "scopes" TEXT[],
    "isConnected" BOOLEAN NOT NULL DEFAULT true,
    "lastSyncedAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HubspotIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HubspotIntegration_userId_key" ON "HubspotIntegration"("userId");

-- AddForeignKey
ALTER TABLE "HubspotIntegration" ADD CONSTRAINT "HubspotIntegration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
