-- Etapa 3 (RF-02.4, RNF-02.3): "Cuentas Recientes" ordenadas por actividad sin escanear la tabla.
CREATE INDEX "Client_businessId_isActive_lastMovementAt_idx" ON "Client"("businessId", "isActive", "lastMovementAt" DESC);
