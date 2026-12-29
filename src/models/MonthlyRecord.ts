import { InferSchemaType, model, Schema, Types } from 'mongoose';

const expenseSchema = new Schema(
  {
    concepto: { type: String, required: true, trim: true, maxlength: 300 },
    cantidad: { type: Number, default: null },
    fecha: { type: String, required: true, trim: true },
    pagado: { type: Boolean, default: false },
  },
  { _id: false },
);

const sectionsSchema = new Schema(
  {
    total: { type: Number, default: undefined },
    pendiente: { type: Number, default: undefined },
    sobrante: { type: Number, default: undefined },
  },
  { _id: false },
);

const paycheckSchema = new Schema(
  {
    amount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (value: unknown) => typeof value === 'number' && Number.isFinite(value),
        message: 'amount debe ser un número finito.',
      },
    },
    payday: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value: unknown) =>
          typeof value === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime()) &&
          new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value,
        message: 'payday debe usar el formato AAAA-MM-DD.',
      },
    },
  },
  { _id: true },
);

const monthlyRecordSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    month: { type: Number, required: true, min: 1, max: 12 },
    slug: { type: String, required: true, trim: true, lowercase: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    entries: { type: [expenseSchema], default: [] },
    sections: { type: sectionsSchema, default: {} },
    salary: { type: Number, default: 0, min: 0 },
    payday: {
      type: String,
      default: null,
      validate: {
        validator: (value: unknown) =>
          value === null ||
          (typeof value === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(value) &&
            !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime()) &&
            new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value),
        message: 'payday debe usar el formato AAAA-MM-DD.',
      },
    },
    // Legacy fields remain readable. New payroll writes use paychecks exclusively.
    paychecks: { type: [paycheckSchema], default: [] },
  },
  { timestamps: true },
);

monthlyRecordSchema.index({ owner: 1, year: 1, month: 1 }, { unique: true });
monthlyRecordSchema.pre('validate', function validatePaycheckMonths(next) {
  const expectedPrefix = `${this.year}-${String(this.month).padStart(2, '0')}`;
  for (const paycheck of this.paychecks) {
    if (!paycheck.payday.startsWith(expectedPrefix)) {
      this.invalidate('paychecks', 'Cada payday debe pertenecer al mes del registro.');
      break;
    }
  }
  next();
});

export type MonthlyRecordDocument = InferSchemaType<typeof monthlyRecordSchema> & {
  _id: Types.ObjectId;
};
export const MonthlyRecord = model('MonthlyRecord', monthlyRecordSchema);
