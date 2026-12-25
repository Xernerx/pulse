import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { DeviceOs } from '@xernerx/pulse-shared';

export interface IPanelServer extends Document {
	_id: mongoose.Types.ObjectId;
	userId: mongoose.Types.ObjectId;
	siteId?: mongoose.Types.ObjectId | null;
	name: string;
	hostname?: string;
	hostIp?: string;
	lanIp?: string;
	publicIp?: string;
	panelPort: number;
	panelPublicUrl?: string;
	headlessPort: number;
	os: DeviceOs;
	osVersion?: string;
	sharedWithUsernames: string[];
	serverTokenHash?: string;
	lastSeenAt?: Date | null;
	createdAt: Date;
	updatedAt: Date;
}

const PanelServerSchema = new Schema<IPanelServer>(
	{
		userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
		siteId: { type: Schema.Types.ObjectId, ref: 'NetworkSite', default: null },
		name: { type: String, required: true, trim: true },
		hostname: { type: String, trim: true },
		hostIp: { type: String, trim: true },
		lanIp: { type: String, trim: true },
		publicIp: { type: String, trim: true },
		panelPort: { type: Number, default: 4060 },
		panelPublicUrl: { type: String, trim: true },
		headlessPort: { type: Number, default: 4050 },
		os: {
			type: String,
			enum: ['windows', 'linux', 'macos', 'playstation', 'unknown'],
			default: 'linux',
			required: true,
		},
		osVersion: { type: String, trim: true },
		sharedWithUsernames: { type: [String], default: [], index: true },
		serverTokenHash: { type: String },
		lastSeenAt: { type: Date, default: null },
	},
	{ timestamps: true }
);

PanelServerSchema.index({ userId: 1, hostname: 1 });

export const PanelServerModel: Model<IPanelServer> = (mongoose.models.PanelServer as Model<IPanelServer>) || mongoose.model<IPanelServer>('PanelServer', PanelServerSchema);
