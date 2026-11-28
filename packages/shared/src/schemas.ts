import { z } from 'zod';
import { MovementOrigin, PaymentMethod } from './enums';
import { moneySchema } from './money';

export const idempotencyKeySchema = z.uuid();

export const movementOriginSchema = z.enum([MovementOrigin.MANUAL, MovementOrigin.AI_VOICE]);
export const paymentMethodSchema = z.enum([
  PaymentMethod.CASH,
  PaymentMethod.TRANSFER_QR,
  PaymentMethod.OTHER,
]);

/** Crear fío (crédito). */
export const createFioSchema = z.object({
  clientId: z.uuid(),
  amount: moneySchema,
  description: z.string().trim().max(500).optional(),
  dueDate: z.coerce.date().optional(),
  origin: movementOriginSchema.default(MovementOrigin.MANUAL),
  idempotencyKey: idempotencyKeySchema,
});
export type CreateFioInput = z.input<typeof createFioSchema>;
export type CreateFioDto = z.output<typeof createFioSchema>;

/** Registrar abono. */
export const registerPaymentSchema = z.object({
  clientId: z.uuid(),
  amount: moneySchema,
  method: paymentMethodSchema.default(PaymentMethod.CASH),
  note: z.string().trim().max(500).optional(),
  origin: movementOriginSchema.default(MovementOrigin.MANUAL),
  idempotencyKey: idempotencyKeySchema,
});
export type RegisterPaymentInput = z.input<typeof registerPaymentSchema>;
export type RegisterPaymentDto = z.output<typeof registerPaymentSchema>;
