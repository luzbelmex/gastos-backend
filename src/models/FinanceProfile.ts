import { InferSchemaType, model, Schema } from 'mongoose';

const flexibleRowSchema = new Schema(
  {
    values: { type: Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const financeProfileSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    schoolSupplies: { type: [flexibleRowSchema], default: [] },
    annualPayments: { type: [flexibleRowSchema], default: [] },
    cardControl: { type: [flexibleRowSchema], default: [] },
    paymentPlans: { type: [flexibleRowSchema], default: [] },
    template: { type: [flexibleRowSchema], default: [] },
  },
  { timestamps: true },
);

export type FinanceProfileDocument = InferSchemaType<typeof financeProfileSchema>;
export const FinanceProfile = model('FinanceProfile', financeProfileSchema);
