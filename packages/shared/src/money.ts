import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Montos: SIEMPRE strings decimales con máx. 2 decimales ("1450.50").         */
/* La aritmética del cliente (mitad, nuevo saldo) usa centavos BigInt: nunca  */
/* float. El backend persiste Decimal(12,2) con Prisma.Decimal.                */
/* -------------------------------------------------------------------------- */

export const MAX_AMOUNT = 9_999_999_999.99;
const POSITIVE_AMOUNT_RE = /^\d{1,10}(\.\d{1,2})?$/;

/**
 * Monto estrictamente positivo como string: rechaza "0", "0.00", negativos,
 * más de 2 decimales, notación científica y números (float).
 */
export const positiveAmountSchema = z
  .string({ message: 'Ingresa un monto' })
  .trim()
  .regex(POSITIVE_AMOUNT_RE, { message: 'Monto inválido: máximo 10 enteros y 2 decimales' })
  .refine((v) => /[1-9]/.test(v), { message: 'El monto debe ser mayor a 0' });

export type Money = z.output<typeof positiveAmountSchema>;

const SIGNED_AMOUNT_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/** "1450.5" -> 145050n ; "-0.01" -> -1n. Lanza si el formato es inválido. */
export function toCents(amount: string): bigint {
  const m = SIGNED_AMOUNT_RE.exec(amount.trim());
  if (!m) throw new Error(`Monto inválido: ${amount}`);
  const cents = BigInt(m[2]!) * 100n + BigInt((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}

/** 145050n -> "1450.50" */
export function fromCents(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const int = abs / 100n;
  const dec = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${int}.${dec}`;
}

export const normalizeAmount = (a: string) => fromCents(toCents(a));
export const addAmounts = (a: string, b: string) => fromCents(toCents(a) + toCents(b));
export const subtractAmounts = (a: string, b: string) => fromCents(toCents(a) - toCents(b));
export function compareAmounts(a: string, b: string): -1 | 0 | 1 {
  const d = toCents(a) - toCents(b);
  return d < 0n ? -1 : d > 0n ? 1 : 0;
}
/** Mitad redondeada al centavo superior (1450.01 -> 725.01): liquidar en 2 abonos nunca deja 0.01 colgando de más. */
export function halfAmount(a: string): string {
  const c = toCents(a);
  return fromCents(c / 2n + (c % 2n));
}

/* ----------------------------- Formato visual ----------------------------- */

interface CurrencyFormat {
  symbol: string;
  thousands: string;
  decimal: string;
  /** Código que se muestra en pequeño junto al monto ("MXN"); vacío si el símbolo ya lo identifica. */
  code: string;
  space: boolean;
}

const CURRENCY_FORMATS: Record<string, CurrencyFormat> = {
  'Bs.': { symbol: 'Bs.', thousands: '.', decimal: ',', code: '', space: true },
  MXN: { symbol: '$', thousands: ',', decimal: '.', code: 'MXN', space: false },
  USD: { symbol: '$', thousands: ',', decimal: '.', code: 'USD', space: false },
};
const FALLBACK_FORMAT: CurrencyFormat = { symbol: '', thousands: ',', decimal: '.', code: '', space: false };

export interface MoneyParts {
  /** '-' | '+' | '' */
  sign: string;
  symbol: string;
  /** Número formateado sin signo ni símbolo: "1,450.00" o "1.450,00". */
  value: string;
  code: string;
  space: boolean;
}

/** Descompone un monto string para renderizar símbolo, cifra y código por separado. */
export function formatMoneyParts(amount: string, currency: string, opts: { signed?: boolean } = {}): MoneyParts {
  const f = CURRENCY_FORMATS[currency] ?? { ...FALLBACK_FORMAT, code: currency };
  const normalized = normalizeAmount(amount);
  const neg = normalized.startsWith('-');
  const [int = '0', dec = '00'] = (neg ? normalized.slice(1) : normalized).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, f.thousands);
  const isZero = toCents(normalized) === 0n;
  const sign = neg ? '-' : opts.signed && !isZero ? '+' : '';
  return { sign, symbol: f.symbol, value: `${grouped}${f.decimal}${dec}`, code: f.code, space: f.space };
}

/**
 * Formatea sin aritmética float: "1450.5", "MXN" -> "$1,450.50";
 * "1450.5", "Bs." -> "Bs. 1.450,50". `withCode` agrega " MXN".
 */
export function formatMoney(amount: string, currency: string, opts: { signed?: boolean; withCode?: boolean } = {}): string {
  const p = formatMoneyParts(amount, currency, opts);
  const base = `${p.sign}${p.symbol}${p.space && p.symbol ? ' ' : ''}${p.value}`;
  return opts.withCode && p.code ? `${base} ${p.code}` : base;
}

/** Input de monto: sólo dígitos y un separador decimal (acepta coma), máx. 2 decimales. */
export function sanitizeAmountInput(raw: string): string {
  const cleaned = raw.replace(',', '.').replace(/[^\d.]/g, '');
  const [int = '', ...rest] = cleaned.split('.');
  const intPart = int.replace(/^0+(?=\d)/, '').slice(0, 10);
  if (rest.length === 0) return intPart;
  return `${intPart || '0'}.${rest.join('').slice(0, 2)}`;
}
