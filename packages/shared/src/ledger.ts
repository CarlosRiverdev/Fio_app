import { z } from 'zod';
import { ClientSummarySchema, QuickClientSchema } from './clients';
import { MovementOrigin, PaymentMethod } from './enums';
import { positiveAmountSchema } from './money';
import { idempotencyKeySchema, movementOriginSchema, paymentMethodSchema } from './schemas';

/* -------------------------------------------------------------------------- */
/* Fíos y abonos (RF-04.1, RF-04.3, RF-04.4). Mismo contrato para la UI manual */
/* y para el flujo de voz (origin = AI_VOICE).                                 */
/* -------------------------------------------------------------------------- */

export const FIO_NOTES_MAX = 200;
export const PAYMENT_NOTES_MAX = 200;

/** Código del 409 cuando el abono supera la deuda sin confirmar saldo a favor. */
export const OVERPAYMENT_CONFIRMATION_REQUIRED = 'OVERPAYMENT_CONFIRMATION_REQUIRED';

const notes = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: `Máximo ${max} caracteres` })
    .optional()
    .transform((v) => (v ? v : undefined));

const createFioObject = z
  .object({
    /** Cliente existente... */
    clientId: z.uuid({ message: 'Cliente inválido' }).optional(),
    /** ...o cliente nuevo creado en la misma transacción. */
    newClient: QuickClientSchema.optional(),
    amount: positiveAmountSchema,
    /** YYYY-MM-DD. Ausente = hoy + plazo del cliente/negocio. */
    dueDate: z.iso.date({ message: 'Fecha de vencimiento inválida (AAAA-MM-DD)' }).optional(),
    notes: notes(FIO_NOTES_MAX),
    idempotencyKey: idempotencyKeySchema,
    origin: movementOriginSchema.default(MovementOrigin.MANUAL),
    voiceTranscript: z.string().trim().max(1000).optional(),
  })
  .strict();

/** POST /api/fios */
export const CreateFioSchema = createFioObject.refine((v) => (v.clientId === undefined) !== (v.newClient === undefined), {
  message: 'Elige un cliente o crea uno nuevo',
  path: ['clientId'],
});
export type CreateFioInput = z.input<typeof createFioObject>;
export type CreateFioDto = z.output<typeof CreateFioSchema>;

/** POST /api/payments */
export const CreatePaymentSchema = z
  .object({
    clientId: z.uuid({ message: 'Cliente inválido' }),
    amount: positiveAmountSchema,
    method: paymentMethodSchema.default(PaymentMethod.CASH),
    notes: notes(PAYMENT_NOTES_MAX),
    /** true = el usuario confirmó explícitamente dejar saldo a favor. */
    allowCreditBalance: z.boolean().default(false),
    idempotencyKey: idempotencyKeySchema,
    origin: movementOriginSchema.default(MovementOrigin.MANUAL),
    voiceTranscript: z.string().trim().max(1000).optional(),
  })
  .strict();
export type CreatePaymentInput = z.input<typeof CreatePaymentSchema>;
export type CreatePaymentDto = z.output<typeof CreatePaymentSchema>;

/** POST /api/fios/:id/void y /api/payments/:id/void */
export const VoidMovementSchema = z
  .object({ reason: z.string().trim().max(255).optional() })
  .strict()
  .default({});
export type VoidMovementDto = z.output<typeof VoidMovementSchema>;

export const FioSchema = z.object({
  id: z.uuid(),
  clientId: z.uuid(),
  amount: z.string(),
  /** Pendiente de este fío tras asignaciones FIFO. */
  pendingAmount: z.string(),
  description: z.string().nullable(),
  dueDate: z.iso.date().nullable(),
  status: z.enum(['OPEN', 'PAID', 'VOIDED']),
  origin: movementOriginSchema,
  idempotencyKey: z.uuid(),
  voidedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Fio = z.infer<typeof FioSchema>;

export const PaymentSchema = z.object({
  id: z.uuid(),
  clientId: z.uuid(),
  amount: z.string(),
  method: paymentMethodSchema,
  note: z.string().nullable(),
  origin: movementOriginSchema,
  idempotencyKey: z.uuid(),
  voidedAt: z.string().nullable(),
  allocations: z.array(z.object({ fioId: z.uuid(), amount: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Payment = z.infer<typeof PaymentSchema>;

export const CreateFioResponseSchema = z.object({
  fio: FioSchema,
  client: ClientSummarySchema,
  /** El nuevo saldo supera el límite (cliente ?? negocio): se guardó, pero avisar. */
  creditLimitExceeded: z.boolean(),
  /** true = idempotencyKey repetido: se devolvió el registro original sin tocar saldos. */
  replayed: z.boolean(),
});
export type CreateFioResponse = z.infer<typeof CreateFioResponseSchema>;

export const PaymentResponseSchema = z.object({
  payment: PaymentSchema,
  client: ClientSummarySchema,
  replayed: z.boolean(),
});
export type PaymentResponse = z.infer<typeof PaymentResponseSchema>;

export const VoidFioResponseSchema = z.object({ fio: FioSchema, client: ClientSummarySchema });
export type VoidFioResponse = z.infer<typeof VoidFioResponseSchema>;

/** Cuerpo del 409 OVERPAYMENT_CONFIRMATION_REQUIRED. */
export interface OverpaymentErrorBody {
  statusCode: 409;
  code: typeof OVERPAYMENT_CONFIRMATION_REQUIRED;
  message: string;
  currentBalance: string;
  excess: string;
}
