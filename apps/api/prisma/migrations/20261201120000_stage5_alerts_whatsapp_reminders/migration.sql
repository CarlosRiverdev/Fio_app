-- Etapa 5 (RF-06): alertas de cobranza, plantillas de WhatsApp por tono,
-- bitácora de recordatorios y preferencias de alerta del negocio.


-- CreateEnum
CREATE TYPE "WhatsappTemplateTone" AS ENUM ('FRIENDLY', 'DUE_TODAY', 'URGENT');

-- CreateEnum
CREATE TYPE "CollectionAlertType" AS ENUM ('DUE_TODAY', 'OVERDUE', 'UPCOMING');

-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "dailyAlertTime" VARCHAR(5) NOT NULL DEFAULT '09:00',
ADD COLUMN     "dailyOverdueAlertEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyBeforeDue" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "WhatsappTemplate" ADD COLUMN     "tone" "WhatsappTemplateTone";

-- CreateTable
CREATE TABLE "CollectionAlert" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "type" "CollectionAlertType" NOT NULL,
    "referenceDate" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "overdueDays" INTEGER NOT NULL DEFAULT 0,
    "readAt" TIMESTAMPTZ(3),
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CollectionAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderLog" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "createdById" UUID,
    "tone" "WhatsappTemplateTone" NOT NULL,
    "messagePreview" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CollectionAlert_businessId_resolvedAt_readAt_idx" ON "CollectionAlert"("businessId", "resolvedAt", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionAlert_businessId_clientId_type_referenceDate_key" ON "CollectionAlert"("businessId", "clientId", "type", "referenceDate");

-- CreateIndex
CREATE INDEX "ReminderLog_businessId_clientId_createdAt_idx" ON "ReminderLog"("businessId", "clientId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ReminderLog_businessId_createdAt_idx" ON "ReminderLog"("businessId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappTemplate_businessId_tone_key" ON "WhatsappTemplate"("businessId", "tone");

-- AddForeignKey
ALTER TABLE "CollectionAlert" ADD CONSTRAINT "CollectionAlert_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionAlert" ADD CONSTRAINT "CollectionAlert_businessId_clientId_fkey" FOREIGN KEY ("businessId", "clientId") REFERENCES "Client"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_businessId_clientId_fkey" FOREIGN KEY ("businessId", "clientId") REFERENCES "Client"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Defensa en BD de los rangos que valida @fio/shared.
ALTER TABLE "Business" ADD CONSTRAINT "Business_dailyAlertTime_check" CHECK ("dailyAlertTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
