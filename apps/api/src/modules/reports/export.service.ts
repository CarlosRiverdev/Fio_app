import { Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { computeDebtStatus, formatMoney, toCents, fromCents, type DebtStatus } from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { dbDateToIso, isoToDbDate, loadLedgerContext } from '../ledger/ledger-context.js';

export const STATUS_LABEL: Record<DebtStatus, string> = { OVERDUE: 'Vencido', PENDING: 'Pendiente', UP_TO_DATE: 'Al corriente' };

export interface LedgerRow {
  name: string;
  phone: string;
  balance: string;
  totalFios: string;
  totalPayments: string;
  status: DebtStatus;
  oldestDueDate: string | null;
  /** null = sin límite */
  creditLimit: string | null;
}

export interface LedgerSnapshot {
  businessName: string;
  currency: string;
  timezone: string;
  today: string;
  issuedAt: Date;
  rows: LedgerRow[];
  summary: { totalReceivable: string; overdueAmount: string; clientsWithDebt: number };
}

/** Separador `;` + decimal con coma para Bs. (Excel en español lo abre como columnas numéricas). */
const CSV_SEP = ';';

/** Escapa un campo CSV y neutraliza fórmulas (CSV injection: =, +, -, @). */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r,]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** "1450.00" -> "1450,00" (Bs.) | "1450.00" (MXN/USD): número plano, sin separador de miles. */
export function csvAmount(amount: string, currency: string): string {
  return currency === 'Bs.' ? amount.replace('.', ',') : amount;
}

/** "2026-11-28" -> "28/11/2026" */
export const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** Exportación de la libreta (RF-07.2): siempre filtrada por el negocio del JWT. */
@Injectable()
export class ExportService {
  constructor(private readonly prisma: PrismaService) {}

  async snapshot(businessId: string, now = new Date()): Promise<LedgerSnapshot> {
    const ctx = await loadLedgerContext(this.prisma, businessId, now);
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { name: true, currency: true } });
    if (!business) throw new NotFoundException('Negocio no encontrado');
    const currency = business.currency.trim();

    const [clients, fioSums, paySums, overdue] = await Promise.all([
      this.prisma.client.findMany({
        where: { businessId, isActive: true },
        select: { id: true, name: true, phoneCountryCode: true, phoneNumber: true, balance: true, oldestDueDate: true, creditLimit: true },
        orderBy: { nameNormalized: 'asc' },
      }),
      this.prisma.fio.groupBy({ by: ['clientId'], where: { businessId, voidedAt: null, client: { isActive: true } }, _sum: { amount: true } }),
      this.prisma.payment.groupBy({ by: ['clientId'], where: { businessId, voidedAt: null, client: { isActive: true } }, _sum: { amount: true } }),
      this.prisma.$queryRaw<{ overdue: string }[]>`
        SELECT COALESCE(SUM(f.balance), 0)::text AS overdue
        FROM "Fio" f JOIN "Client" c ON c.id = f."clientId" AND c."businessId" = f."businessId"
        WHERE f."businessId" = ${businessId}::uuid AND f.status = 'OPEN' AND f."voidedAt" IS NULL AND f.balance > 0
          AND f."dueDate" < ${isoToDbDate(ctx.today)}::date AND c."isActive" = true`,
    ]);
    const fiosBy = new Map(fioSums.map((r) => [r.clientId, r._sum.amount ?? new Prisma.Decimal(0)]));
    const paysBy = new Map(paySums.map((r) => [r.clientId, r._sum.amount ?? new Prisma.Decimal(0)]));

    let receivable = 0n;
    let withDebt = 0;
    const rows: LedgerRow[] = clients.map((c) => {
      const balance = c.balance.toFixed(2);
      const oldestDueDate = dbDateToIso(c.oldestDueDate);
      if (toCents(balance) > 0n) {
        receivable += toCents(balance);
        withDebt++;
      }
      const limit = c.creditLimit ?? ctx.defaultCreditLimit;
      return {
        name: c.name,
        phone: c.phoneNumber ? `${c.phoneCountryCode ?? ''} ${c.phoneNumber}`.trim() : '',
        balance,
        totalFios: (fiosBy.get(c.id) ?? new Prisma.Decimal(0)).toFixed(2),
        totalPayments: (paysBy.get(c.id) ?? new Prisma.Decimal(0)).toFixed(2),
        status: computeDebtStatus({ balance, oldestDueDate }, ctx.today, ctx.alertDaysBeforeDue),
        oldestDueDate,
        creditLimit: limit ? limit.toFixed(2) : null,
      };
    });

    return {
      businessName: business.name,
      currency,
      timezone: ctx.timezone,
      today: ctx.today,
      issuedAt: now,
      rows,
      summary: {
        totalReceivable: fromCents(receivable),
        overdueAmount: new Prisma.Decimal(overdue[0]?.overdue ?? 0).toFixed(2),
        clientsWithDebt: withDebt,
      },
    };
  }

  /** CSV con BOM UTF-8 (Excel muestra bien tildes y ñ). */
  buildCsv(s: LedgerSnapshot): string {
    const cur = s.currency;
    const header = [
      'Nombre',
      'Teléfono',
      `Saldo actual (${cur})`,
      `Total fiado (${cur})`,
      `Total abonado (${cur})`,
      'Estado',
      'Vencimiento más antiguo',
      `Límite de crédito (${cur})`,
    ];
    const lines = s.rows.map((r) =>
      [
        csvField(r.name),
        csvField(r.phone),
        csvAmount(r.balance, cur),
        csvAmount(r.totalFios, cur),
        csvAmount(r.totalPayments, cur),
        r.balance.startsWith('-') ? 'Saldo a favor' : STATUS_LABEL[r.status],
        dmy(r.oldestDueDate),
        r.creditLimit ? csvAmount(r.creditLimit, cur) : 'Sin límite',
      ].join(CSV_SEP),
    );
    return `\uFEFF${[header.map(csvField).join(CSV_SEP), ...lines].join('\r\n')}\r\n`;
  }

  /** PDF A4: encabezado, resumen y tabla de clientes con deuda (saldo DESC). */
  buildPdf(s: LedgerSnapshot): Promise<Buffer> {
    const money = (a: string) => formatMoney(a, s.currency);
    const debtors = s.rows
      .filter((r) => toCents(r.balance) > 0n)
      .sort((a, b) => Number(toCents(b.balance) - toCents(a.balance)) || a.name.localeCompare(b.name, 'es'));

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Libreta de fíos — ${s.businessName}`, Author: 'Fío App' } });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const GREEN = '#047857';
      const left = doc.page.margins.left;
      const width = doc.page.width - left - doc.page.margins.right;
      const issued = new Intl.DateTimeFormat('es', { timeZone: s.timezone, dateStyle: 'long', timeStyle: 'short' }).format(s.issuedAt);

      // Encabezado
      doc.rect(0, 0, doc.page.width, 92).fill(GREEN);
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(s.businessName, left, 26, { width });
      doc.font('Helvetica').fontSize(10).text(`Libreta de fíos · Emitida el ${issued} · Moneda: ${s.currency}`, left, 56, { width });

      // Resumen
      const cards: [string, string][] = [
        ['Total por cobrar', money(s.summary.totalReceivable)],
        ['Monto vencido', money(s.summary.overdueAmount)],
        ['Clientes con saldo', String(s.summary.clientsWithDebt)],
      ];
      const gap = 10;
      const cw = (width - gap * 2) / 3;
      cards.forEach(([label, value], i) => {
        const x = left + i * (cw + gap);
        doc.roundedRect(x, 112, cw, 58, 8).fill('#ecfdf5');
        doc.fillColor('#475569').font('Helvetica').fontSize(9).text(label, x + 10, 122, { width: cw - 20 });
        doc.fillColor(i === 1 ? '#dc2626' : '#0f172a').font('Helvetica-Bold').fontSize(14).text(value, x + 10, 140, { width: cw - 20 });
      });

      // Tabla
      const cols = [
        { title: 'Cliente', w: 0.32, align: 'left' as const },
        { title: 'Teléfono', w: 0.2, align: 'left' as const },
        { title: 'Estado', w: 0.14, align: 'left' as const },
        { title: 'Vence', w: 0.13, align: 'left' as const },
        { title: 'Saldo', w: 0.21, align: 'right' as const },
      ];
      let y = 194;
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text('Clientes con deuda', left, y);
      y += 22;
      const drawHeader = () => {
        doc.rect(left, y, width, 22).fill('#f1f5f9');
        let x = left;
        doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
        for (const c of cols) {
          doc.text(c.title, x + 6, y + 7, { width: c.w * width - 12, align: c.align });
          x += c.w * width;
        }
        y += 22;
      };
      drawHeader();

      if (debtors.length === 0) {
        doc.fillColor('#64748b').font('Helvetica').fontSize(10).text('No hay clientes con saldo pendiente.', left + 6, y + 10);
      }
      const bottom = doc.page.height - doc.page.margins.bottom - 20;
      debtors.forEach((r, i) => {
        if (y + 22 > bottom) {
          doc.addPage();
          y = doc.page.margins.top;
          drawHeader();
        }
        if (i % 2 === 1) doc.rect(left, y, width, 22).fill('#f8fafc');
        const cells = [r.name, r.phone || '—', STATUS_LABEL[r.status], dmy(r.oldestDueDate) || '—', money(r.balance)];
        let x = left;
        cells.forEach((text, ci) => {
          const c = cols[ci]!;
          const color = ci === 2 ? (r.status === 'OVERDUE' ? '#dc2626' : r.status === 'PENDING' ? '#d97706' : '#475569') : '#0f172a';
          doc.fillColor(color).font(ci === 4 ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
          doc.text(text, x + 6, y + 7, { width: c.w * width - 12, align: c.align, lineBreak: false, ellipsis: true });
          x += c.w * width;
        });
        y += 22;
      });

      doc.fillColor('#94a3b8').font('Helvetica').fontSize(8).text('Generado con Fío App', left, doc.page.height - doc.page.margins.bottom - 16, { width, align: 'center', lineBreak: false });
      doc.end();
    });
  }

  /** "libreta-fio-2026-11-28.csv" */
  fileName(s: LedgerSnapshot, ext: 'csv' | 'pdf'): string {
    return `libreta-fio-${s.today}.${ext}`;
  }
}
