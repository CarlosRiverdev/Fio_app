-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'MANAGER');

-- CreateEnum
CREATE TYPE "MovementOrigin" AS ENUM ('MANUAL', 'AI_VOICE');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'TRANSFER_QR', 'OTHER');

-- CreateEnum
CREATE TYPE "FioStatus" AS ENUM ('OPEN', 'PAID', 'VOIDED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('PUSH_LOCAL', 'WHATSAPP', 'IN_APP');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('DUE_SOON', 'OVERDUE', 'LIMIT_REACHED', 'PAYMENT_RECEIVED', 'BACKUP_OK', 'BACKUP_FAILED');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'READ');

-- CreateEnum
CREATE TYPE "TemplateKind" AS ENUM ('REMINDER', 'OVERDUE', 'PAYMENT_THANKS', 'CUSTOM');

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('SUCCESS', 'FAILED');

-- CreateTable
CREATE TABLE "Business" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "ownerName" VARCHAR(120),
    "phone" VARCHAR(20),
    "address" VARCHAR(255),
    "currency" CHAR(3) NOT NULL DEFAULT 'COP',
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'America/Bogota',
    "locale" VARCHAR(10) NOT NULL DEFAULT 'es-CO',
    "defaultCreditLimit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "defaultTermDays" INTEGER NOT NULL DEFAULT 15,
    "alertsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "alertDaysBeforeDue" INTEGER NOT NULL DEFAULT 2,
    "alertLimitPercent" INTEGER NOT NULL DEFAULT 80,
    "dailySummaryHour" INTEGER,
    "googleAccountEmail" VARCHAR(254),
    "googleRefreshTokenEnc" TEXT,
    "googleDriveFolderId" VARCHAR(128),
    "lastBackupAt" TIMESTAMPTZ(3),
    "lastBackupStatus" "BackupStatus",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Business_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'OWNER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMPTZ(3),
    "refreshTokenHash" VARCHAR(255),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "nameNormalized" VARCHAR(120) NOT NULL,
    "phoneCountryCode" VARCHAR(5),
    "phoneNumber" VARCHAR(20),
    "creditLimit" DECIMAL(12,2),
    "termDays" INTEGER,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "oldestDueDate" DATE,
    "lastMovementAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fio" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "createdById" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "description" VARCHAR(500),
    "dueDate" DATE,
    "status" "FioStatus" NOT NULL DEFAULT 'OPEN',
    "origin" "MovementOrigin" NOT NULL DEFAULT 'MANUAL',
    "idempotencyKey" UUID NOT NULL,
    "voiceTranscript" VARCHAR(1000),
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" VARCHAR(255),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Fio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "createdById" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "note" VARCHAR(500),
    "origin" "MovementOrigin" NOT NULL DEFAULT 'MANUAL',
    "idempotencyKey" UUID NOT NULL,
    "voiceTranscript" VARCHAR(1000),
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" VARCHAR(255),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "fioId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "clientId" UUID,
    "type" "NotificationType" NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "title" VARCHAR(150) NOT NULL,
    "body" TEXT NOT NULL,
    "dedupeKey" VARCHAR(200) NOT NULL,
    "scheduledFor" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "readAt" TIMESTAMPTZ(3),
    "error" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsappTemplate" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "kind" "TemplateKind" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "body" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WhatsappTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackupLog" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "status" "BackupStatus" NOT NULL,
    "driveFileId" VARCHAR(128),
    "sizeBytes" INTEGER,
    "error" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BackupLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "User_businessId_idx" ON "User"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_businessId_id_key" ON "User"("businessId", "id");

-- CreateIndex
CREATE INDEX "Client_businessId_isActive_nameNormalized_idx" ON "Client"("businessId", "isActive", "nameNormalized");

-- CreateIndex
CREATE INDEX "Client_businessId_isActive_balance_idx" ON "Client"("businessId", "isActive", "balance" DESC);

-- CreateIndex
CREATE INDEX "Client_businessId_oldestDueDate_idx" ON "Client"("businessId", "oldestDueDate");

-- CreateIndex
CREATE UNIQUE INDEX "Client_businessId_id_key" ON "Client"("businessId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Client_businessId_phoneCountryCode_phoneNumber_key" ON "Client"("businessId", "phoneCountryCode", "phoneNumber");

-- CreateIndex
CREATE INDEX "Fio_businessId_clientId_createdAt_idx" ON "Fio"("businessId", "clientId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Fio_businessId_status_dueDate_idx" ON "Fio"("businessId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "Fio_businessId_createdAt_idx" ON "Fio"("businessId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Fio_businessId_idempotencyKey_key" ON "Fio"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Fio_businessId_id_key" ON "Fio"("businessId", "id");

-- CreateIndex
CREATE INDEX "Payment_businessId_clientId_createdAt_idx" ON "Payment"("businessId", "clientId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Payment_businessId_createdAt_idx" ON "Payment"("businessId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Payment_businessId_method_createdAt_idx" ON "Payment"("businessId", "method", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_businessId_idempotencyKey_key" ON "Payment"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_businessId_id_key" ON "Payment"("businessId", "id");

-- CreateIndex
CREATE INDEX "PaymentAllocation_businessId_fioId_idx" ON "PaymentAllocation"("businessId", "fioId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAllocation_paymentId_fioId_key" ON "PaymentAllocation"("paymentId", "fioId");

-- CreateIndex
CREATE INDEX "Notification_businessId_status_scheduledFor_idx" ON "Notification"("businessId", "status", "scheduledFor");

-- CreateIndex
CREATE INDEX "Notification_businessId_createdAt_idx" ON "Notification"("businessId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Notification_businessId_clientId_idx" ON "Notification"("businessId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_businessId_dedupeKey_key" ON "Notification"("businessId", "dedupeKey");

-- CreateIndex
CREATE INDEX "WhatsappTemplate_businessId_kind_idx" ON "WhatsappTemplate"("businessId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappTemplate_businessId_name_key" ON "WhatsappTemplate"("businessId", "name");

-- CreateIndex
CREATE INDEX "BackupLog_businessId_createdAt_idx" ON "BackupLog"("businessId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fio" ADD CONSTRAINT "Fio_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fio" ADD CONSTRAINT "Fio_businessId_clientId_fkey" FOREIGN KEY ("businessId", "clientId") REFERENCES "Client"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fio" ADD CONSTRAINT "Fio_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_businessId_clientId_fkey" FOREIGN KEY ("businessId", "clientId") REFERENCES "Client"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_businessId_paymentId_fkey" FOREIGN KEY ("businessId", "paymentId") REFERENCES "Payment"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_businessId_fioId_fkey" FOREIGN KEY ("businessId", "fioId") REFERENCES "Fio"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_businessId_clientId_fkey" FOREIGN KEY ("businessId", "clientId") REFERENCES "Client"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsappTemplate" ADD CONSTRAINT "WhatsappTemplate_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BackupLog" ADD CONSTRAINT "BackupLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
