-- Etapa 1 (RF-01): acceso con Google OAuth 2.0 + onboarding en 2 pasos.
-- User.businessId pasa a NULL hasta completar "Tu negocio en 20 segundos".

-- -----------------------------------------------------------------------------
-- Business
-- -----------------------------------------------------------------------------
ALTER TABLE "Business"
ADD COLUMN     "logoUrl" TEXT,
ADD COLUMN     "phoneCountryCode" VARCHAR(5),
ADD COLUMN     "phoneNumber" VARCHAR(20);

-- Conserva el teléfono E.164 previo (si lo hubiera) como dígitos; el código de
-- país no se puede separar con certeza, por eso queda en phoneNumber completo.
UPDATE "Business"
SET "phoneNumber" = regexp_replace("phone", '\D', '', 'g')
WHERE "phone" IS NOT NULL AND regexp_replace("phone", '\D', '', 'g') <> '';

ALTER TABLE "Business" DROP COLUMN "phone";

ALTER TABLE "Business"
ALTER COLUMN "currency" SET DEFAULT 'Bs.',
ALTER COLUMN "timezone" SET DEFAULT 'America/La_Paz',
ALTER COLUMN "locale" SET DEFAULT 'es-BO',
ALTER COLUMN "defaultCreditLimit" DROP NOT NULL,
ALTER COLUMN "defaultCreditLimit" DROP DEFAULT,
ALTER COLUMN "defaultTermDays" SET DEFAULT 7;

-- Antes 0 significaba "sin límite"; ahora es NULL.
UPDATE "Business" SET "defaultCreditLimit" = NULL WHERE "defaultCreditLimit" = 0;

-- Defensa en profundidad (CA-03): límite NULL o estrictamente positivo.
ALTER TABLE "Business"
ADD CONSTRAINT "Business_defaultCreditLimit_positive"
CHECK ("defaultCreditLimit" IS NULL OR "defaultCreditLimit" > 0);

-- -----------------------------------------------------------------------------
-- User
-- -----------------------------------------------------------------------------
ALTER TABLE "User"
ADD COLUMN     "avatarUrl" VARCHAR(1024),
ADD COLUMN     "googleId" VARCHAR(255),
ALTER COLUMN "businessId" DROP NOT NULL,
ALTER COLUMN "passwordHash" DROP NOT NULL;

CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");
