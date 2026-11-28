import { z } from 'zod';

/**
 * Monto monetario transportado como string decimal con máx. 2 decimales
 * (evita errores de coma flotante; el backend lo persiste como Decimal(12,2)).
 * Acepta number en la entrada y lo normaliza a string "123.45".
 */
export const MAX_AMOUNT = 9_999_999_999.99;

export const moneySchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? v.toFixed(2) : v.trim()))
  .refine((v) => /^\d{1,10}(\.\d{1,2})?$/.test(v), {
    message: 'Monto inválido: máximo 10 enteros y 2 decimales',
  })
  .refine((v) => Number(v) > 0, { message: 'El monto debe ser mayor a 0' })
  .refine((v) => Number(v) <= MAX_AMOUNT, { message: 'Monto excede el máximo permitido' });

export type Money = z.output<typeof moneySchema>;
