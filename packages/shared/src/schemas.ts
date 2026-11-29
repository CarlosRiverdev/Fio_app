import { z } from 'zod';
import { MovementOrigin, PaymentMethod } from './enums';

export const idempotencyKeySchema = z.uuid({ message: 'idempotencyKey debe ser un UUID' });

export const movementOriginSchema = z.enum([MovementOrigin.MANUAL, MovementOrigin.AI_VOICE]);
export const paymentMethodSchema = z.enum([PaymentMethod.CASH, PaymentMethod.TRANSFER_QR, PaymentMethod.OTHER], {
  message: 'Método de pago inválido',
});
