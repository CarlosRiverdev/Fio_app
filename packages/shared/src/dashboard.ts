import { z } from 'zod';
import { debtStatusSchema } from './clients';

/* -------------------------------------------------------------------------- */
/* Panel principal / Dashboard (RF-02)                                         */
/* -------------------------------------------------------------------------- */

export const DASHBOARD_STATUS_FILTERS = ['ALL', 'OVERDUE', 'PENDING', 'UP_TO_DATE'] as const;
export type DashboardStatusFilter = (typeof DASHBOARD_STATUS_FILTERS)[number];
export const DASHBOARD_DEFAULT_LIMIT = 10;
export const DASHBOARD_MAX_LIMIT = 50;

/** GET /api/dashboard?search=&status=&limit= */
export const DashboardQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(80)
    .transform((v) => (v ? v : undefined))
    .optional(),
  status: z.enum(DASHBOARD_STATUS_FILTERS).default('ALL'),
  limit: z.coerce.number().int().min(1).max(DASHBOARD_MAX_LIMIT).default(DASHBOARD_DEFAULT_LIMIT),
});
export type DashboardQueryInput = z.input<typeof DashboardQuerySchema>;
export type DashboardQuery = z.output<typeof DashboardQuerySchema>;

export const DashboardKpisSchema = z.object({
  /** SUM(balance) de clientes activos con saldo > 0 (el saldo a favor NO resta). */
  totalReceivable: z.string(),
  /** SUM del pendiente de fíos abiertos, no anulados, con dueDate < hoy. */
  overdueAmount: z.string(),
  clientsWithDebtCount: z.number().int().min(0),
  /** Clientes con saldo > 0 en estado OVERDUE o PENDING (badge de la campana). */
  alertsCount: z.number().int().min(0),
});
export type DashboardKpis = z.infer<typeof DashboardKpisSchema>;

export const LastMovementSchema = z.object({
  type: z.enum(['FIO', 'PAYMENT']),
  amount: z.string(),
  createdAt: z.string(),
});
export type LastMovement = z.infer<typeof LastMovementSchema>;

export const RecentAccountItemSchema = z.object({
  clientId: z.uuid(),
  name: z.string(),
  phoneCountryCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  balance: z.string(),
  status: debtStatusSchema,
  oldestDueDate: z.iso.date().nullable(),
  /** lastMovementAt ?? createdAt (ISO). */
  lastActivityAt: z.string().nullable(),
  /** Último fío/abono NO anulado; null si no tiene movimientos activos. */
  lastMovement: LastMovementSchema.nullable(),
});
export type RecentAccountItem = z.infer<typeof RecentAccountItemSchema>;

export const DashboardResponseSchema = z.object({
  kpis: DashboardKpisSchema,
  recentAccounts: z.array(RecentAccountItemSchema),
});
export type DashboardResponse = z.infer<typeof DashboardResponseSchema>;
