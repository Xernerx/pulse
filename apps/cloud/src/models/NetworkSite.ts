import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { NetworkFingerprint } from '@xernerx/pulse-shared';

export interface INetworkSite extends Document {
	_id: mongoose.Types.ObjectId;
	userId: mongoose.Types.ObjectId;
	name: string;
	slug: string;
	subnetCidr?: string;
	broadcastIp?: string;
	description?: string;
	fingerprints?: NetworkFingerprint[];
	createdAt: Date;
	updatedAt: Date;
}

const NetworkFingerprintSubSchema = new Schema<NetworkFingerprint>(
	{
		gatewayMac: { type: String, uppercase: true, trim: true },
		gatewayIp: { type: String, trim: true },
		ssid: { type: String, trim: true },
		subnetCidr: { type: String, trim: true },
	},
	{ _id: false }
);

const NetworkSiteSchema = new Schema<INetworkSite>(
	{
		userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
		name: { type: String, required: true, trim: true },
		slug: { type: String, required: true, trim: true, lowercase: true },
		subnetCidr: { type: String, trim: true },
		broadcastIp: { type: String, trim: true },
		description: { type: String, trim: true },
		fingerprints: { type: [NetworkFingerprintSubSchema], default: [] },
	},
	{ timestamps: true }
);

NetworkSiteSchema.index({ userId: 1, slug: 1 }, { unique: true });

export const NetworkSiteModel: Model<INetworkSite> = (mongoose.models.NetworkSite as Model<INetworkSite>) || mongoose.model<INetworkSite>('NetworkSite', NetworkSiteSchema);
