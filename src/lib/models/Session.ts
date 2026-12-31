import mongoose, { Schema, Document, Model } from 'mongoose';

export interface ISession extends Document {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
}

const SessionSchema = new Schema<ISession>({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  // MongoDB removes the record by itself once this time has passed.
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const SessionModel: Model<ISession> =
  mongoose.models.Session || mongoose.model<ISession>('Session', SessionSchema);
