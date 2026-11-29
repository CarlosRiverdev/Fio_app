-- Etapa 6 (RF-07): limpieza de columnas obsoletas y campos de respaldo en Google Drive.
-- Se RENOMBRAN (no se recrean) las columnas existentes de Google para conservar datos.

-- 1) Columnas obsoletas (sin referencias en código ni tests desde la Etapa 5).
ALTER TABLE "Business" DROP COLUMN "alertsEnabled";
ALTER TABLE "Business" DROP COLUMN "dailySummaryHour";

-- 2) Google Drive: nombres explícitos + fecha de conexión.
ALTER TABLE "Business" RENAME COLUMN "googleRefreshTokenEnc" TO "driveRefreshTokenEnc";
ALTER TABLE "Business" RENAME COLUMN "googleAccountEmail" TO "driveEmail";
ALTER TABLE "Business" RENAME COLUMN "googleDriveFolderId" TO "driveFolderId";
ALTER TABLE "Business" ADD COLUMN "driveConnectedAt" TIMESTAMPTZ(3);
UPDATE "Business" SET "driveConnectedAt" = "updatedAt" WHERE "driveRefreshTokenEnc" IS NOT NULL;

-- 3) Bitácora de respaldos.
ALTER TABLE "BackupLog" ADD COLUMN "fileName" VARCHAR(120);
ALTER TABLE "BackupLog" RENAME COLUMN "error" TO "errorMessage";
