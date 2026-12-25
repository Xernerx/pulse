import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface INetworkSite extends Document {
	_id: mongoose.Types.ObjectId;
	userId: mongoose.Types.ObjectId;
	name: string;
	slug: string;
	subnetCidr?: string;
	broadcastIp?: string;
	description?: string;
	createdAt: Date;
	updatedAt: Date;
}

const NetworkSiteSchema = new Schema<INetworkSite>(
	{
		userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
		name: { type: String, required: true, trim: true },
		slug: { type: String, required: true, trim: true, lowercase: true },
		subnetCidr: { type: String, trim: true },
		broadcastIp: { type: String, trim: true },
		description: { type: String, trim: true },
	},
	{ timestamps: true }
);

NetworkSiteSchema.index({ userId: 1, slug: 1 }, { unique: true });

export const NetworkSiteModel: Model<INetworkSite> = (mongoose.models.NetworkSite as Model<INetworkSite>) || mongoose.model<INetworkSite>('NetworkSite', NetworkSiteSchema);
