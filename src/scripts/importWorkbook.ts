import fs from 'node:fs';
import path from 'node:path';

import * as XLSX from 'xlsx';

import { connectDatabase } from '../config/database';
import { FinanceProfile } from '../models/FinanceProfile';
import { MonthlyRecord } from '../models/MonthlyRecord';
import { User } from '../models/User';

const MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};
const monthNames = Object.keys(MONTHS);

type Sheet = XLSX.WorkSheet;
type ImportedMonth = {
  year: number;
  month: number;
  slug: string;
  title: string;
  entries: Array<{ concepto: string; cantidad: number | null; fecha: string }>;
  sections: { total?: number; pendiente?: number; sobrante?: number };
};

function cellValue(sheet: Sheet, address: string, stack = new Set<string>()): unknown {
  const cell = sheet[address] as XLSX.CellObject | undefined;
  if (!cell) return undefined;
  if (!cell.f) return cell.v;
  if (cell.v !== undefined && typeof cell.v !== 'string') return cell.v;
  if (stack.has(address)) throw new Error(`Referencia circular en ${address}.`);
  stack.add(address);
  try {
    return evaluateFormula(cell.f, (reference) => cellValue(sheet, reference, stack));
  } finally {
    stack.delete(address);
  }
}

export function evaluateFormula(formula: string, reference: (cell: string) => unknown): number {
  const expression = formula.replace(/^=/, '').trim().toUpperCase();
  const sumExpanded = expression.replace(
    /SUM\(([A-Z]+\d+):([A-Z]+\d+)\)/g,
    (_match, start, end) => {
      const startCell = XLSX.utils.decode_cell(start);
      const endCell = XLSX.utils.decode_cell(end);
      if (startCell.c !== endCell.c && startCell.r !== endCell.r)
        throw new Error(`SUM bidimensional no soportado: ${formula}`);
      const values: string[] = [];
      const rowStep = startCell.r <= endCell.r ? 1 : -1;
      const colStep = startCell.c <= endCell.c ? 1 : -1;
      for (let row = startCell.r; row <= endCell.r; row += rowStep) {
        for (let col = startCell.c; col <= endCell.c; col += colStep) {
          const value = reference(XLSX.utils.encode_cell({ r: row, c: col }));
          if (value === undefined || value === null || value === '') continue;
          if (typeof value !== 'number')
            throw new Error(`SUM contiene un valor no numérico en ${formula}.`);
          values.push(String(value));
        }
      }
      return `(${values.join('+') || '0'})`;
    },
  );
  const replaced = sumExpanded.replace(/\b[A-Z]+\d+\b/g, (cell) => {
    const value = reference(cell);
    if (value === undefined || value === null || value === '') return '0';
    if (typeof value !== 'number')
      throw new Error(`La referencia ${cell} no es numérica en ${formula}.`);
    return String(value);
  });
  if (!/^[\d+\-*/().\s]+$/.test(replaced))
    throw new Error(`Fórmula no soportada sin resultado almacenado: ${formula}`);
  const result = Function(`"use strict"; return (${replaced});`)() as unknown;
  if (typeof result !== 'number' || !Number.isFinite(result))
    throw new Error(`Resultado inválido para fórmula: ${formula}`);
  return result;
}

function asNumber(value: unknown, context: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new Error(`${context} debe ser numérico.`);
}

function formatDate(value: unknown, context: string): string {
  if (value instanceof Date && !Number.isNaN(value.getTime()))
    return value.toISOString().slice(0, 10);
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed)
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
  }
  if (typeof value === 'string' && value.trim()) return value.trim();
  throw new Error(`${context} requiere una fecha.`);
}

function parseMonthSheet(name: string, sheet: Sheet): ImportedMonth | null {
  const normalized = name
    .toLowerCase()
    .replace('samuel ', '')
    .replace(/\s*-\s*/g, ' ')
    .trim();
  const foundMonth = monthNames.find((month) => normalized.startsWith(month));
  if (!foundMonth) return null;
  const firstDate = cellValue(sheet, 'C2');
  const yearMatch = normalized.match(/\b(\d{2,4})\b/);
  const year = yearMatch
    ? yearMatch[1].length === 2
      ? 2000 + Number(yearMatch[1])
      : Number(yearMatch[1])
    : new Date(formatDate(firstDate, `${name}!C2`)).getUTCFullYear();
  const entries: ImportedMonth['entries'] = [];
  for (let row = 2; ; row += 1) {
    const concepto = cellValue(sheet, `A${row}`);
    if (concepto === undefined || concepto === null || concepto === '') {
      if (row > 250) break;
      continue;
    }
    const fecha = cellValue(sheet, `C${row}`);
    if (fecha === undefined || fecha === null || fecha === '') continue;
    entries.push({
      concepto: String(concepto).trim(),
      cantidad: asNumber(cellValue(sheet, `B${row}`), `${name}!B${row}`),
      fecha: formatDate(fecha, `${name}!C${row}`),
    });
  }
  const sectionValues: Record<string, number[]> = { total: [], pendiente: [], sobrante: [] };
  for (let row = 1; row <= 20; row += 1) {
    for (let col = 0; col < 12; col += 1) {
      const label = cellValue(sheet, XLSX.utils.encode_cell({ r: row, c: col }));
      const key = typeof label === 'string' ? label.trim().toLowerCase() : '';
      if (!(key in sectionValues)) continue;
      for (let valueColumn = col + 1; valueColumn < 12; valueColumn += 1) {
        const value = cellValue(sheet, XLSX.utils.encode_cell({ r: row, c: valueColumn }));
        if (value === undefined || value === null || value === '') continue;
        if (typeof value !== 'number')
          throw new Error(`${name}: ${key} contiene un valor no numérico.`);
        sectionValues[key].push(value);
      }
    }
  }
  const sections = Object.fromEntries(
    Object.entries(sectionValues).flatMap(([key, values]) =>
      values.length ? [[key, values.reduce((total, value) => total + value, 0)]] : [],
    ),
  ) as ImportedMonth['sections'];
  const month = MONTHS[foundMonth];
  return {
    year,
    month,
    slug: `${foundMonth}-${year}`,
    title: `${foundMonth[0].toUpperCase()}${foundMonth.slice(1)} ${year}`,
    entries,
    sections,
  };
}

function rowsFromSheet(sheet: Sheet): Array<{ values: Record<string, unknown> }> {
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1:A1');
  const headers = Array.from({ length: range.e.c - range.s.c + 1 }, (_, index) => {
    const value = cellValue(sheet, XLSX.utils.encode_cell({ r: range.s.r, c: range.s.c + index }));
    return typeof value === 'string' && value.trim() ? value.trim() : `columna_${index + 1}`;
  });
  const rows = [];
  for (let row = range.s.r + 1; row <= range.e.r; row += 1) {
    const values: Record<string, unknown> = {};
    let populated = false;
    headers.forEach((header, index) => {
      const value = cellValue(sheet, XLSX.utils.encode_cell({ r: row, c: range.s.c + index }));
      if (value !== undefined && value !== null && value !== '') {
        values[header] = value instanceof Date ? formatDate(value, `${header}${row}`) : value;
        populated = true;
      }
    });
    if (populated) rows.push({ values });
  }
  return rows;
}

export function parseWorkbook(file: string): {
  months: ImportedMonth[];
  profile: Record<string, unknown>;
  sheetNames: string[];
} {
  const workbook = XLSX.readFile(file, { cellDates: true });
  const months: ImportedMonth[] = [];
  const extras: Record<string, Array<{ values: Record<string, unknown> }>> = {};
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const month = parseMonthSheet(sheetName, sheet);
    if (month) months.push(month);
    else if (sheetName === 'Utiles') extras.schoolSupplies = rowsFromSheet(sheet);
    else if (sheetName === 'Pagos anuales') extras.annualPayments = rowsFromSheet(sheet);
    else if (sheetName === 'Control de Tarjetas') extras.cardControl = rowsFromSheet(sheet);
    else if (sheetName === 'Pagos') extras.paymentPlans = rowsFromSheet(sheet);
    else if (sheetName === 'Template') extras.template = rowsFromSheet(sheet);
    else throw new Error(`Hoja sin mapeo: ${sheetName}`);
  }
  return { months, profile: extras, sheetNames: workbook.SheetNames };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const readArgument = (flag: string) => args[args.indexOf(flag) + 1];
  const file = readArgument('--file');
  const email = readArgument('--email')?.toLowerCase();
  const replace = args.includes('--replace');
  const validate = args.includes('--validate');
  if (!file)
    throw new Error(
      'Uso: npm run import:workbook -- --file <archivo.xlsx> --email <usuario> [--replace] [--validate]',
    );
  const parsed = parseWorkbook(path.resolve(file));
  console.log(`Hojas procesadas: ${parsed.sheetNames.join(', ')}`);
  console.log(`Meses detectados: ${parsed.months.map((month) => month.slug).join(', ')}`);
  if (validate) return;
  if (!email) throw new Error('Se requiere --email para importar.');
  if (!fs.existsSync(file)) throw new Error(`No existe el archivo: ${file}`);
  await connectDatabase();
  const user = await User.findOne({ email }).select('_id');
  if (!user) throw new Error(`No existe un usuario con email ${email}.`);
  const existing = await MonthlyRecord.countDocuments({ owner: user._id });
  if (existing && !replace)
    throw new Error(
      'El usuario ya tiene meses importados. Vuelva a ejecutar con --replace para reemplazarlos.',
    );
  if (replace) await MonthlyRecord.deleteMany({ owner: user._id });
  await MonthlyRecord.insertMany(parsed.months.map((month) => ({ ...month, owner: user._id })));
  await FinanceProfile.findOneAndUpdate(
    { owner: user._id },
    { $set: { owner: user._id, ...parsed.profile } },
    { upsert: true, runValidators: true },
  );
  console.log(
    `Importados ${parsed.months.length} meses y las secciones complementarias para ${email}.`,
  );
}

if (require.main === module)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
