-- Uploaded Meta media IDs belong to a user and a single official account.
CREATE TABLE "uploaded_media" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "providerMediaId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uploaded_media_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "uploaded_media_providerMediaId_key" ON "uploaded_media"("providerMediaId");
CREATE INDEX "uploaded_media_accountId_userId_expiresAt_usedAt_idx" ON "uploaded_media"("accountId", "userId", "expiresAt", "usedAt");
ALTER TABLE "uploaded_media" ADD CONSTRAINT "uploaded_media_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "uploaded_media" ADD CONSTRAINT "uploaded_media_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
