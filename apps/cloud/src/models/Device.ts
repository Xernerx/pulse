import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { ConsolePlatform, DeviceCapabilities, DeviceKind, DeviceOs, DeviceType, PowerPolicy, RdpMode } from '@xernerx/pulse-shared';

export interface IDevice extends Document {
	_id: mongoose.Types.ObjectId;
	userId: mongoose.Types.ObjectId;
	siteId: mongoose.Types.ObjectId;
	name: string;
	hostname?: string;
	kind: DeviceKind;
	deviceType: DeviceType;
	os: DeviceOs;
	osVersion?: string;
	macAddress: string;
	lanIp?: string;
	broadcastIp?: string;
	tailscaleIp?: string;
	sshUser?: string;
	sshPort: number;
	rdpHost?: string;
	rdpPort: number;
	rdpMode?: RdpMode;
	consolePlatform?: ConsolePlatform;
	psnCredential?: string;
	capabilities: DeviceCapabilities;
	powerPolicy: PowerPolicy;
	deviceTokenHash?: string;
	autoSiteSwitch?: boolean;
	roaming?: boolean;
	notifyOnStatusChange?: boolean;
	wallpaperDataUrl?: string;
	lastSeenAt?: Date | null;
	createdAt: Date;
	updatedAt: Date;
}

const DeviceSchema = new Schema<IDevice>(
	{
		userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
		siteId: { type: Schema.Types.ObjectId, ref: 'NetworkSite', required: true, index: true },
		name: { type: String, required: true, trim: true },
		hostname: { type: String, trim: true },
		kind: { type: String, enum: ['managed', 'generic'], default: 'generic', required: true },
		deviceType: {
			type: String,
			enum: ['workstation', 'server', 'desktop', 'laptop', 'nas', 'console', 'router', 'phone', 'tablet', 'tv', 'media', 'smarthome', 'iot', 'printer', 'camera', 'audio', 'other'],
			default: 'other',
			required: true,
		},
		os: {
			type: String,
			enum: ['windows', 'linux', 'macos', 'playstation', 'unknown'],
			default: 'unknown',
			required: true,
		},
		osVersion: { type: String, trim: true },
		macAddress: { type: String, required: true, uppercase: true, trim: true },
		lanIp: { type: String, trim: true },
		broadcastIp: { type: String, trim: true },
		tailscaleIp: { type: String, trim: true },
		sshUser: { type: String, trim: true },
		sshPort: { type: Number, default: 22 },
		rdpHost: { type: String, trim: true },
		rdpPort: { type: Number, default: 3389 },
		rdpMode: { type: String, enum: ['direct', 'cloudflare'], default: 'direct' },
		consolePlatform: { type: String, enum: ['ps3', 'ps4', 'ps5'] },
		psnCredential: { type: String, trim: true },
		capabilities: {
			wolBridge: { type: Boolean, default: false },
			lanScanner: { type: Boolean, default: false },
			remotePower: { type: Boolean, default: false },
			remoteUpdate: { type: Boolean, default: false },
			autostart: { type: Boolean, default: false },
			wolConfigured: { type: Boolean, default: false },
		},
		powerPolicy: {
			allowSleep: { type: Boolean, default: true },
			allowRestart: { type: Boolean, default: true },
			allowShutdown: { type: Boolean, default: true },
		},
		deviceTokenHash: { type: String },
		autoSiteSwitch: { type: Boolean, default: false },
		roaming: { type: Boolean, default: false },
		notifyOnStatusChange: { type: Boolean, default: false },
		wallpaperDataUrl: { type: String },
		lastSeenAt: { type: Date, default: null },
	},
	{ timestamps: true }
);

DeviceSchema.index({ userId: 1, macAddress: 1 });

export const DeviceModel: Model<IDevice> = (mongoose.models.Device as Model<IDevice>) || mongoose.model<IDevice>('Device', DeviceSchema);
