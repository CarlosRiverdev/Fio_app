-- Etapa 2 (RF-04.2): ventana por defecto para el estado PENDING = 3 días.
ALTER TABLE "Business" ALTER COLUMN "alertDaysBeforeDue" SET DEFAULT 3;
