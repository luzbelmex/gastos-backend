import { Router } from 'express';
import { Types } from 'mongoose';

import { AuthenticatedRequest, authenticate } from '../middleware/authenticate';
import { FinanceProfile } from '../models/FinanceProfile';
import { MonthlyRecord } from '../models/MonthlyRecord';
import {
  calculatePayrollSummaries,
  isDateInMonth,
  isIsoCalendarDate,
  type PayrollRecord,
} from '../utils/payroll';

const router = Router();
const monthSlugs = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const supportingSections = ['paymentPlans', 'annualPayments', 'cardControl'] as const;
type SupportingSection = (typeof supportingSections)[number];

function parseYearMonth(
  yearText: string,
  monthText: string,
): { year: number; month: number } | null {
  const year = Number(yearText);
  const month = monthSlugs.indexOf(monthText.toLowerCase()) + 1;
  return Number.isInteger(year) && year >= 2000 && year <= 2100 && month ? { year, month } : null;
}

function validateRecord(body: unknown): { value?: Record<string, unknown>; message?: string } {
  if (!body || typeof body !== 'object') return { message: 'El cuerpo debe ser un objeto.' };
  const value = body as Record<string, unknown>;
  if (!Array.isArray(value.entries) || typeof value.title !== 'string' || !value.title.trim()) {
    return { message: 'title y entries son obligatorios.' };
  }
  for (const entry of value.entries) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof (entry as Record<string, unknown>).concepto !== 'string' ||
      typeof (entry as Record<string, unknown>).fecha !== 'string' ||
      ((entry as Record<string, unknown>).cantidad !== null &&
        (entry as Record<string, unknown>).cantidad !== undefined &&
        (typeof (entry as Record<string, unknown>).cantidad !== 'number' ||
          !Number.isFinite((entry as Record<string, unknown>).cantidad)))
    ) {
      return {
        message: 'Cada movimiento requiere concepto, fecha y una cantidad numérica o nula.',
      };
    }
    if (entry.pagado !== undefined && typeof entry.pagado !== 'boolean') {
      return { message: 'pagado debe ser un valor booleano.' };
    }
  }
  if (value.sections !== undefined) {
    if (!value.sections || typeof value.sections !== 'object') {
      return { message: 'sections debe ser un objeto.' };
    }
    for (const key of ['total', 'pendiente', 'sobrante']) {
      const sectionValue = (value.sections as Record<string, unknown>)[key];
      if (
        sectionValue !== undefined &&
        (typeof sectionValue !== 'number' || !Number.isFinite(sectionValue))
      ) {
        return { message: `sections.${key} debe ser numérico.` };
      }
    }
  }
  return { value };
}

function validateNewMonth(body: unknown): {
  value?: { year: number; month: number };
  message?: string;
} {
  if (!body || typeof body !== 'object') return { message: 'El cuerpo debe ser un objeto.' };
  const { year, month } = body as Record<string, unknown>;
  if (
    typeof year !== 'number' ||
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100 ||
    typeof month !== 'number' ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return { message: 'El año y el mes deben ser valores válidos.' };
  }
  return { value: { year, month } };
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validatePaycheck(
  body: unknown,
  year: number,
  month: number,
): { value?: { amount: number; payday: string }; message?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { message: 'El cuerpo debe ser un objeto.' };
  }
  const { amount, payday } = body as Record<string, unknown>;
  if (!isNonNegativeNumber(amount)) {
    return { message: 'amount debe ser un número finito igual o mayor a cero.' };
  }
  if (!isIsoCalendarDate(payday) || !isDateInMonth(payday, year, month)) {
    return { message: 'payday debe pertenecer a este mes y usar AAAA-MM-DD.' };
  }
  return { value: { amount, payday } };
}

function summarizeRecord(
  record: PayrollRecord &
    Record<string, unknown> & { entries: { fecha: string; pagado?: boolean }[] },
  records: PayrollRecord[],
) {
  const paychecks = calculatePayrollSummaries(record, records);
  return {
    ...record,
    entries: record.entries
      .map((entry) => ({ ...entry, pagado: entry.pagado === true }))
      .sort((a, b) => {
        const dateA = isIsoCalendarDate(a.fecha) ? a.fecha : '\uffff';
        const dateB = isIsoCalendarDate(b.fecha) ? b.fecha : '\uffff';
        return dateA < dateB ? -1 : dateA > dateB ? 1 : 0;
      }),
    paychecks,
  };
}

function validateSupportingRow(
  section: string,
  body: unknown,
): {
  value?: { section: SupportingSection; row: { values: Record<string, string | number> } };
  message?: string;
} {
  if (!supportingSections.includes(section as SupportingSection)) {
    return { message: 'Sección de apoyo inválida.' };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { message: 'El cuerpo debe ser un objeto.' };
  }
  if (
    Object.keys(body as Record<string, unknown>).some(
      (key) => !['concept', 'amount', 'date', 'details'].includes(key),
    )
  ) {
    return { message: 'El cuerpo contiene campos no permitidos.' };
  }
  const { concept, amount, date, details } = body as Record<string, unknown>;
  if (typeof concept !== 'string' || !concept.trim() || concept.trim().length > 300) {
    return { message: 'El concepto es obligatorio y debe tener hasta 300 caracteres.' };
  }
  if (amount !== undefined && (typeof amount !== 'number' || !Number.isFinite(amount))) {
    return { message: 'El importe debe ser un número finito.' };
  }
  const parsedDate =
    typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? new Date(`${date}T00:00:00.000Z`)
      : undefined;
  const isValidDate =
    parsedDate !== undefined &&
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === date;
  if (date !== undefined && !isValidDate) {
    return { message: 'La fecha debe tener el formato AAAA-MM-DD.' };
  }
  if (details !== undefined && (typeof details !== 'string' || details.trim().length > 2000)) {
    return { message: 'Los detalles deben tener hasta 2000 caracteres.' };
  }

  const values: Record<string, string | number> = { Concepto: concept.trim() };
  if (amount !== undefined) values.Importe = amount;
  if (date) values.Fecha = date;
  if (details?.trim()) values.Detalles = details.trim();
  return { value: { section: section as SupportingSection, row: { values } } };
}

router.use(authenticate);

router.post('/', async (req: AuthenticatedRequest, res, next) => {
  const validated = validateNewMonth(req.body);
  if (!validated.value) return res.status(400).json({ message: validated.message });
  const { year, month } = validated.value;
  const monthSlug = monthSlugs[month - 1];
  try {
    const record = await MonthlyRecord.create({
      owner: req.userId,
      year,
      month,
      slug: `${monthSlug}-${year}`,
      title: `${monthSlug[0].toUpperCase()}${monthSlug.slice(1)} ${year}`,
      entries: [],
      sections: {},
      paychecks: [],
    });
    const records = await MonthlyRecord.find({ owner: req.userId })
      .sort({ year: 1, month: 1 })
      .lean();
    const created = records.find((item) => item.year === year && item.month === month);
    return res.status(201).json(created ? summarizeRecord(created, records) : record);
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 11000) {
      return res.status(409).json({ message: 'Ese mes ya existe.' });
    }
    return next(error);
  }
});

router.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const months = await MonthlyRecord.find({ owner: req.userId })
      .select('year month slug title entries')
      .sort({ year: 1, month: 1 })
      .lean();
    res.json(
      months.map(({ year, month, slug, title, entries }) => ({
        year,
        month,
        slug,
        title,
        entryCount: entries.length,
      })),
    );
  } catch (error) {
    next(error);
  }
});

router.get('/supporting', async (req: AuthenticatedRequest, res, next) => {
  try {
    const profile = await FinanceProfile.findOne({ owner: req.userId }).lean();
    res.json(
      profile ?? {
        schoolSupplies: [],
        annualPayments: [],
        cardControl: [],
        paymentPlans: [],
        template: [],
      },
    );
  } catch (error) {
    next(error);
  }
});

router.post('/supporting/:section', async (req: AuthenticatedRequest, res, next) => {
  const section = Array.isArray(req.params.section) ? '' : req.params.section;
  const validated = validateSupportingRow(section, req.body);
  if (!validated.value) return res.status(400).json({ message: validated.message });
  try {
    const { section: field, row } = validated.value;
    const profile = await FinanceProfile.findOneAndUpdate(
      { owner: req.userId },
      {
        $setOnInsert: { owner: req.userId },
        $push: { [field]: row },
      },
      { new: true, upsert: true, runValidators: true },
    ).lean();
    return res.status(201).json(profile?.[field].at(-1) ?? row);
  } catch (error) {
    return next(error);
  }
});

router.get('/:year/:month', async (req: AuthenticatedRequest, res, next) => {
  const yearText = Array.isArray(req.params.year) ? '' : req.params.year;
  const monthText = Array.isArray(req.params.month) ? '' : req.params.month;
  const parsed = parseYearMonth(yearText, monthText);
  if (!parsed) return res.status(400).json({ message: 'Año o mes inválido.' });
  try {
    const records = await MonthlyRecord.find({ owner: req.userId })
      .sort({ year: 1, month: 1 })
      .lean();
    const record = records.find((item) => item.year === parsed.year && item.month === parsed.month);
    return record
      ? res.json(summarizeRecord(record, records))
      : res.status(404).json({ message: 'Mes no encontrado.' });
  } catch (error) {
    return next(error);
  }
});

router.post('/:year/:month/paychecks', async (req: AuthenticatedRequest, res, next) => {
  const yearText = Array.isArray(req.params.year) ? '' : req.params.year;
  const monthText = Array.isArray(req.params.month) ? '' : req.params.month;
  const parsed = parseYearMonth(yearText, monthText);
  if (!parsed) return res.status(400).json({ message: 'Año o mes inválido.' });
  const validated = validatePaycheck(req.body, parsed.year, parsed.month);
  if (!validated.value) return res.status(400).json({ message: validated.message });
  try {
    const record = await MonthlyRecord.findOne({ owner: req.userId, ...parsed });
    if (!record) return res.status(404).json({ message: 'Mes no encontrado.' });
    record.paychecks.push(validated.value);
    await record.save();
    const records = await MonthlyRecord.find({ owner: req.userId })
      .sort({ year: 1, month: 1 })
      .lean();
    const updated = records.find(
      (item) => item.year === parsed.year && item.month === parsed.month,
    );
    return res.status(201).json(updated ? summarizeRecord(updated, records) : record);
  } catch (error) {
    return next(error);
  }
});

router.put('/:year/:month/paychecks/:paycheckId', async (req: AuthenticatedRequest, res, next) => {
  const yearText = Array.isArray(req.params.year) ? '' : req.params.year;
  const monthText = Array.isArray(req.params.month) ? '' : req.params.month;
  const paycheckId = Array.isArray(req.params.paycheckId) ? '' : req.params.paycheckId;
  const parsed = parseYearMonth(yearText, monthText);
  if (!parsed) return res.status(400).json({ message: 'Año o mes inválido.' });
  const validated = validatePaycheck(req.body, parsed.year, parsed.month);
  if (!validated.value) return res.status(400).json({ message: validated.message });
  try {
    const record = await MonthlyRecord.findOne({ owner: req.userId, ...parsed });
    if (!record) return res.status(404).json({ message: 'Mes no encontrado.' });
    if (paycheckId === `legacy-${record._id}` && record.paychecks.length === 0) {
      record.paychecks.push(validated.value);
      await record.save();
      const records = await MonthlyRecord.find({ owner: req.userId })
        .sort({ year: 1, month: 1 })
        .lean();
      const updated = records.find(
        (item) => item.year === parsed.year && item.month === parsed.month,
      );
      return res.json(updated ? summarizeRecord(updated, records) : record);
    }
    if (!Types.ObjectId.isValid(paycheckId)) {
      return res.status(400).json({ message: 'Identificador de pago de nómina inválido.' });
    }
    const paycheck = record.paychecks.id(paycheckId);
    if (!paycheck) return res.status(404).json({ message: 'Pago de nómina no encontrado.' });
    paycheck.set(validated.value);
    await record.save();
    const records = await MonthlyRecord.find({ owner: req.userId })
      .sort({ year: 1, month: 1 })
      .lean();
    const updated = records.find(
      (item) => item.year === parsed.year && item.month === parsed.month,
    );
    return res.json(updated ? summarizeRecord(updated, records) : record);
  } catch (error) {
    return next(error);
  }
});

router.delete(
  '/:year/:month/paychecks/:paycheckId',
  async (req: AuthenticatedRequest, res, next) => {
    const yearText = Array.isArray(req.params.year) ? '' : req.params.year;
    const monthText = Array.isArray(req.params.month) ? '' : req.params.month;
    const paycheckId = Array.isArray(req.params.paycheckId) ? '' : req.params.paycheckId;
    const parsed = parseYearMonth(yearText, monthText);
    if (!parsed) return res.status(400).json({ message: 'Año o mes inválido.' });
    try {
      const record = await MonthlyRecord.findOne({ owner: req.userId, ...parsed });
      if (!record) return res.status(404).json({ message: 'Mes no encontrado.' });
      if (!Types.ObjectId.isValid(paycheckId)) {
        return res.status(400).json({ message: 'Identificador de pago de nómina inválido.' });
      }
      const paycheck = record.paychecks.id(paycheckId);
      if (!paycheck) return res.status(404).json({ message: 'Pago de nómina no encontrado.' });
      paycheck.deleteOne();
      await record.save();
      const records = await MonthlyRecord.find({ owner: req.userId })
        .sort({ year: 1, month: 1 })
        .lean();
      const updated = records.find(
        (item) => item.year === parsed.year && item.month === parsed.month,
      );
      return res.json(updated ? summarizeRecord(updated, records) : record);
    } catch (error) {
      return next(error);
    }
  },
);

router.put('/:year/:month', async (req: AuthenticatedRequest, res, next) => {
  const yearText = Array.isArray(req.params.year) ? '' : req.params.year;
  const monthText = Array.isArray(req.params.month) ? '' : req.params.month;
  const parsed = parseYearMonth(yearText, monthText);
  const validated = validateRecord(req.body);
  if (!parsed) return res.status(400).json({ message: 'Año o mes inválido.' });
  if (!validated.value) return res.status(400).json({ message: validated.message });
  try {
    const body = validated.value;
    const record = await MonthlyRecord.findOneAndUpdate(
      { owner: req.userId, ...parsed },
      {
        $set: {
          title: body.title,
          entries: body.entries,
          sections: body.sections ?? {},
          slug: `${monthText.toLowerCase()}-${parsed.year}`,
        },
        $setOnInsert: { owner: req.userId, ...parsed },
      },
      { new: true, upsert: true, runValidators: true },
    );
    const records = await MonthlyRecord.find({ owner: req.userId })
      .sort({ year: 1, month: 1 })
      .lean();
    const updated = records.find(
      (item) => item.year === parsed.year && item.month === parsed.month,
    );
    res.json(updated ? summarizeRecord(updated, records) : record);
  } catch (error) {
    next(error);
  }
});

export default router;
