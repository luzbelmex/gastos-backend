export type PayrollEntry = {
  cantidad?: unknown;
  fecha?: unknown;
  pagado?: unknown;
};

export type PayrollRecord = {
  year: number;
  month: number;
  _id?: unknown;
  salary?: unknown;
  payday?: unknown;
  paychecks?: unknown;
  entries?: unknown;
};

export type PaycheckSummary = {
  id: string;
  amount: number;
  payday: string;
  cycleStart: string;
  cycleEnd: string;
  hasNextPayday: boolean;
  totalDue: number;
  remaining: number;
};

export function isIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isDateInMonth(date: string, year: number, month: number): boolean {
  return date.slice(0, 7) === `${year}-${String(month).padStart(2, '0')}`;
}

function shiftCalendarDate(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

const estimatedPayIntervalDays = 14;

function normalizedAmount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function legacyPaycheck(
  record: PayrollRecord,
): { id: string; amount: number; payday: string } | null {
  return isIsoCalendarDate(record.payday) && isDateInMonth(record.payday, record.year, record.month)
    ? {
        id: `legacy-${String(record._id ?? `${record.year}-${record.month}`)}`,
        amount: normalizedAmount(record.salary),
        payday: record.payday,
      }
    : null;
}

export function recordPaychecks(
  record: PayrollRecord,
): Array<{ id: string; amount: number; payday: string }> {
  if (Array.isArray(record.paychecks) && record.paychecks.length > 0) {
    return record.paychecks.flatMap((paycheck) => {
      if (!paycheck || typeof paycheck !== 'object') return [];
      const value = paycheck as { _id?: unknown; amount?: unknown; payday?: unknown };
      return typeof value._id !== 'undefined' &&
        isIsoCalendarDate(value.payday) &&
        isDateInMonth(value.payday, record.year, record.month) &&
        typeof value.amount === 'number' &&
        Number.isFinite(value.amount) &&
        value.amount >= 0
        ? [{ id: String(value._id), amount: value.amount, payday: value.payday }]
        : [];
    });
  }
  const legacy = legacyPaycheck(record);
  return legacy ? [legacy] : [];
}

export function calculatePayrollSummaries(
  current: PayrollRecord,
  records: PayrollRecord[],
): PaycheckSummary[] {
  const allPaychecks = records
    .flatMap((record) => recordPaychecks(record).map((paycheck) => ({ ...paycheck, record })))
    .sort(
      (left, right) => left.payday.localeCompare(right.payday) || left.id.localeCompare(right.id),
    );
  const currentPaychecks = recordPaychecks(current);

  return currentPaychecks.map((paycheck) => {
    const currentIndex = allPaychecks.findIndex((item) => item.id === paycheck.id);
    const next = currentIndex >= 0 ? allPaychecks[currentIndex + 1] : undefined;
    const cycleEnd = next
      ? shiftCalendarDate(next.payday, -1)
      : shiftCalendarDate(paycheck.payday, estimatedPayIntervalDays - 1);
    let totalDue = 0;
    let totalExpenses = 0;
    for (const record of records) {
      if (!Array.isArray(record.entries)) continue;
      for (const entry of record.entries) {
        if (!entry || typeof entry !== 'object') continue;
        const { fecha, cantidad, pagado } = entry as PayrollEntry;
        if (
          !isIsoCalendarDate(fecha) ||
          typeof cantidad !== 'number' ||
          !Number.isFinite(cantidad) ||
          fecha < paycheck.payday ||
          fecha > cycleEnd
        ) {
          continue;
        }
        totalExpenses += cantidad;
        if (pagado !== true) totalDue += cantidad;
      }
    }
    return {
      id: paycheck.id,
      amount: paycheck.amount,
      payday: paycheck.payday,
      cycleStart: paycheck.payday,
      cycleEnd,
      hasNextPayday: Boolean(next),
      totalDue,
      remaining: paycheck.amount - totalExpenses,
    };
  });
}
