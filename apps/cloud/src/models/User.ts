import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface IUser extends Document {
	_id: mongoose.Types.ObjectId;
	username: string;
	usernameLower: string;
	email?: string;
	displayName?: string;
	passwordHash: string;
	createdAt: Date;
	updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
	{
		username: { type: String, required: true, trim: true },
		usernameLower: { type: String, required: true, unique: true, lowercase: true, index: true },
		email: { type: String, trim: true, lowercase: true },
		displayName: { type: String, trim: true },
		passwordHash: { type: String, required: true },
	},
	{ timestamps: true }
);

export const UserModel: Model<IUser> = (mongoose.models.User as Model<IUser>) || mongoose.model<IUser>('User', UserSchema);
