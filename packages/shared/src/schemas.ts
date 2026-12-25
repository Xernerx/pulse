import { z } from 'zod';
import { isValidMacAddress, normalizeMacAddress } from './wol.js';

export const DeviceKindSchema = z.enum(['managed', 'generic']);
export type DeviceKind = z.infer<typeof DeviceKindSchema>;

export const DeviceTypeSchema = z.enum(['workstation', 'server', 'desktop', 'laptop', 'nas', 'other']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const DeviceOsSchema = z.enum(['windows', 'linux', 'macos', 'unknown']);
export type DeviceOs = z.infer<typeof DeviceOsSchema>;

export const PowerActionSchema = z.enum(['sleep', 'restart', 'shutdown']);
export type PowerAction = z.infer<typeof PowerActionSchema>;

export const MacAddressSchema = z
	.string()
	.trim()
	.refine((val) => isValidMacAddress(val), {
		message: 'Invalid MAC address format (expected XX:XX:XX:XX:XX:XX or XX-XX-XX-XX-XX-XX)',
	})
	.transform((val) => normalizeMacAddress(val));

export const PowerPolicySchema = z.object({
	allowSleep: z.boolean().default(true),
	allowRestart: z.boolean().default(true),
	allowShutdown: z.boolean().default(true),
});
export type PowerPolicy = z.infer<typeof PowerPolicySchema>;

/**
 * Smart safety preset based on deviceType.
 * Servers disable Sleep and Shutdown by default to prevent accidental downtime.
 */
export function getDefaultPowerPolicy(deviceType: DeviceType): PowerPolicy {
	if (deviceType === 'server' || deviceType === 'nas') {
		return {
			allowSleep: false,
			allowRestart: true,
			allowShutdown: false,
		};
	}
	return {
		allowSleep: true,
		allowRestart: true,
		allowShutdown: true,
	};
}

export const DeviceCapabilitiesSchema = z.object({
	wolBridge: z.boolean().default(false),
	lanScanner: z.boolean().default(false),
	remotePower: z.boolean().default(false),
	autostart: z.boolean().default(false),
	wolConfigured: z.boolean().default(false),
});
export type DeviceCapabilities = z.infer<typeof DeviceCapabilitiesSchema>;

export const DeviceTelemetrySchema = z.object({
	cpuPercent: z.number().min(0).max(100),
	ramPercent: z.number().min(0).max(100),
	ramUsedMb: z.number().nonnegative(),
	ramTotalMb: z.number().nonnegative(),
	storagePercent: z.number().min(0).max(100).optional(),
	storageUsedGb: z.number().nonnegative().optional(),
	storageTotalGb: z.number().nonnegative().optional(),
	uptimeSeconds: z.number().nonnegative(),
	lanIp: z.string().optional(),
	macAddress: z.string().optional(),
	broadcastIp: z.string().optional(),
	tailscaleIp: z.string().optional(),
	sshOpen: z.boolean().optional(),
	rdpOpen: z.boolean().optional(),
	os: DeviceOsSchema.default('unknown'),
	osVersion: z.string().optional(),
	timestamp: z.string(),
});
export type DeviceTelemetry = z.infer<typeof DeviceTelemetrySchema>;

export const UserProfileSchema = z.object({
	id: z.string(),
	username: z.string().min(2).max(64),
	email: z.string().email().optional(),
	displayName: z.string().max(100).optional(),
	createdAt: z.string(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const NetworkSiteSchema = z.object({
	id: z.string(),
	userId: z.string(),
	name: z.string().min(1).max(100),
	slug: z.string().min(1).max(100),
	subnetCidr: z.string().max(64).optional(),
	broadcastIp: z.string().max(64).optional(),
	description: z.string().max(255).optional(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type NetworkSite = z.infer<typeof NetworkSiteSchema>;

export const DeviceSchema = z.object({
	id: z.string(),
	userId: z.string(),
	siteId: z.string(),
	name: z.string().min(1).max(100),
	hostname: z.string().max(128).optional(),
	kind: DeviceKindSchema,
	deviceType: DeviceTypeSchema,
	os: DeviceOsSchema.default('unknown'),
	osVersion: z.string().max(128).optional(),
	macAddress: MacAddressSchema,
	lanIp: z.string().max(64).optional(),
	broadcastIp: z.string().max(64).optional(),
	tailscaleIp: z.string().max(64).optional(),
	sshUser: z.string().max(64).optional(),
	sshPort: z.number().int().min(1).max(65535).default(22),
	rdpPort: z.number().int().min(1).max(65535).default(3389),
	capabilities: DeviceCapabilitiesSchema.default({
		wolBridge: false,
		lanScanner: false,
		remotePower: false,
		autostart: false,
		wolConfigured: false,
	}),
	powerPolicy: PowerPolicySchema.default({
		allowSleep: true,
		allowRestart: true,
		allowShutdown: true,
	}),
	online: z.boolean().default(false),
	lastSeenAt: z.string().nullable().optional(),
	telemetry: DeviceTelemetrySchema.nullable().optional(),
	wallpaperDataUrl: z.string().max(160_000).optional(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type Device = z.infer<typeof DeviceSchema>;

// --- Password Policy Helpers ---

export interface PasswordChecks {
	minLength: boolean;
	uppercase: boolean;
	number: boolean;
	special: boolean;
	valid: boolean;
}

export function getPasswordChecks(password: string): PasswordChecks {
	const minLength = password.length >= 8;
	const uppercase = /[A-Z]/.test(password);
	const number = /\d/.test(password);
	const special = /[^A-Za-z0-9]/.test(password);
	return {
		minLength,
		uppercase,
		number,
		special,
		valid: minLength && uppercase && number && special,
	};
}

// --- API Request Schemas ---

export const RegisterInputSchema = z.object({
	username: z.string().trim().min(2, 'Username must be at least 2 characters').max(64, 'Username can be at most 64 characters'),
	password: z
		.string()
		.min(8, 'Password must be at least 8 characters')
		.max(128, 'Password can be at most 128 characters')
		.regex(/[A-Z]/, 'Password must contain at least 1 uppercase letter')
		.regex(/\d/, 'Password must contain at least 1 number')
		.regex(/[^A-Za-z0-9]/, 'Password must contain at least 1 special character'),
	email: z.string().email('Enter a valid email address').optional(),
	displayName: z.string().trim().max(100).optional(),
});
export type RegisterInput = z.infer<typeof RegisterInputSchema>;

export const LoginInputSchema = z.object({
	username: z.string().trim().min(2, 'Username must be at least 2 characters').max(64),
	password: z.string().min(1, 'Password is required').max(128),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const CreateSiteInputSchema = z.object({
	name: z.string().trim().min(1).max(100),
	subnetCidr: z.string().trim().max(64).optional(),
	broadcastIp: z.string().trim().max(64).optional(),
	description: z.string().trim().max(255).optional(),
});
export type CreateSiteInput = z.infer<typeof CreateSiteInputSchema>;

export const UpdateSiteInputSchema = z.object({
	name: z.string().trim().min(1).max(100).optional(),
	subnetCidr: z.string().trim().max(64).optional(),
	broadcastIp: z.string().trim().max(64).optional(),
	description: z.string().trim().max(255).optional(),
});
export type UpdateSiteInput = z.infer<typeof UpdateSiteInputSchema>;

export const CreateDeviceInputSchema = z.object({
	siteId: z.string().min(1),
	name: z.string().trim().min(1).max(100),
	hostname: z.string().trim().max(128).optional(),
	kind: DeviceKindSchema.default('generic'),
	deviceType: DeviceTypeSchema.default('other'),
	os: DeviceOsSchema.default('unknown'),
	osVersion: z.string().trim().max(128).optional(),
	macAddress: MacAddressSchema,
	lanIp: z.string().trim().max(64).optional(),
	broadcastIp: z.string().trim().max(64).optional(),
	tailscaleIp: z.string().trim().max(64).optional(),
	sshUser: z.string().trim().max(64).optional(),
	sshPort: z.number().int().min(1).max(65535).default(22),
	rdpPort: z.number().int().min(1).max(65535).default(3389),
	capabilities: DeviceCapabilitiesSchema.partial().optional(),
	powerPolicy: PowerPolicySchema.partial().optional(),
	wallpaperDataUrl: z.string().max(160_000).optional(),
});
export type CreateDeviceInput = z.infer<typeof CreateDeviceInputSchema>;

export const UpdateDeviceInputSchema = z.object({
	siteId: z.string().min(1).optional(),
	name: z.string().trim().min(1).max(100).optional(),
	hostname: z.string().trim().max(128).optional(),
	deviceType: DeviceTypeSchema.optional(),
	os: DeviceOsSchema.optional(),
	osVersion: z.string().trim().max(128).optional(),
	macAddress: MacAddressSchema.optional(),
	lanIp: z.string().trim().max(64).optional(),
	broadcastIp: z.string().trim().max(64).optional(),
	tailscaleIp: z.string().trim().max(64).optional(),
	sshUser: z.string().trim().max(64).optional(),
	sshPort: z.number().int().min(1).max(65535).optional(),
	rdpPort: z.number().int().min(1).max(65535).optional(),
	capabilities: DeviceCapabilitiesSchema.partial().optional(),
	powerPolicy: PowerPolicySchema.partial().optional(),
	wallpaperDataUrl: z.string().max(160_000).optional(),
});
export type UpdateDeviceInput = z.infer<typeof UpdateDeviceInputSchema>;

export const EnrollDeviceInputSchema = z.object({
	deviceId: z.string().optional(),
	siteId: z.string().min(1),
	name: z.string().trim().min(1).max(100),
	hostname: z.string().trim().max(128).optional(),
	deviceType: DeviceTypeSchema.default('workstation'),
	os: DeviceOsSchema.default('unknown'),
	osVersion: z.string().trim().max(128).optional(),
	macAddress: MacAddressSchema,
	lanIp: z.string().trim().max(64).optional(),
	broadcastIp: z.string().trim().max(64).optional(),
	tailscaleIp: z.string().trim().max(64).optional(),
	sshUser: z.string().trim().max(64).optional(),
	sshPort: z.number().int().min(1).max(65535).default(22),
	rdpPort: z.number().int().min(1).max(65535).default(3389),
	capabilities: DeviceCapabilitiesSchema.partial().optional(),
	powerPolicy: PowerPolicySchema.partial().optional(),
	wallpaperDataUrl: z.string().max(160_000).optional(),
});
export type EnrollDeviceInput = z.infer<typeof EnrollDeviceInputSchema>;

export const PowerCommandInputSchema = z.object({
	action: PowerActionSchema,
	force: z.boolean().optional(),
});
export type PowerCommandInput = z.infer<typeof PowerCommandInputSchema>;

// --- LAN Discovery ---

export const DiscoveredLanDeviceSchema = z.object({
	ip: z.string(),
	macAddress: MacAddressSchema,
	hostname: z.string().optional(),
	kind: DeviceKindSchema,
	deviceId: z.string().optional(),
	deviceTypeHint: DeviceTypeSchema.optional(),
	osHint: DeviceOsSchema.optional(),
	osVersionHint: z.string().optional(),
	latencyMs: z.number().nonnegative().optional(),
	source: z.enum(['beacon', 'arp', 'ping']),
	alreadySaved: z.boolean().optional(),
});
export type DiscoveredLanDevice = z.infer<typeof DiscoveredLanDeviceSchema>;

// --- Relay WebSocket Protocol ---

export const RelayDeviceHelloSchema = z.object({
	type: z.literal('device:hello'),
	userId: z.string(),
	deviceId: z.string(),
	siteId: z.string(),
	name: z.string(),
	deviceType: DeviceTypeSchema,
	os: DeviceOsSchema,
	osVersion: z.string().optional(),
	macAddress: MacAddressSchema,
	capabilities: DeviceCapabilitiesSchema,
	powerPolicy: PowerPolicySchema,
	deviceToken: z.string().optional(),
});
export type RelayDeviceHello = z.infer<typeof RelayDeviceHelloSchema>;

export const RelayDeviceTelemetryMessageSchema = z.object({
	type: z.literal('device:telemetry'),
	telemetry: DeviceTelemetrySchema,
});

export const RelayCommandResultMessageSchema = z.object({
	type: z.literal('command:result'),
	requestId: z.string(),
	ok: z.boolean(),
	error: z.string().optional(),
	statusCode: z.number().int().optional(),
	data: z.unknown().optional(),
});
export type RelayCommandResultMessage = z.infer<typeof RelayCommandResultMessageSchema>;

export const RelayDeviceToServerMessageSchema = z.discriminatedUnion('type', [RelayDeviceHelloSchema, RelayDeviceTelemetryMessageSchema, RelayCommandResultMessageSchema]);
export type RelayDeviceToServerMessage = z.infer<typeof RelayDeviceToServerMessageSchema>;

export const RelayServerToDeviceMessageSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('server:welcome'),
		connectedAt: z.string(),
	}),
	z.object({
		type: z.literal('command:wake'),
		requestId: z.string(),
		macAddress: MacAddressSchema,
		broadcastIp: z.string().optional(),
		port: z.number().int().default(9),
	}),
	z.object({
		type: z.literal('command:power'),
		requestId: z.string(),
		action: PowerActionSchema,
	}),
	z.object({
		type: z.literal('command:scan'),
		requestId: z.string(),
		timeoutMs: z.number().int().min(500).max(15000).default(3500),
	}),
	z.object({
		type: z.literal('command:ping'),
		requestId: z.string(),
		targets: z.array(
			z.object({
				deviceId: z.string(),
				ip: z.string(),
				ports: z.array(z.number().int()).optional(),
			})
		),
	}),
]);
export type RelayServerToDeviceMessage = z.infer<typeof RelayServerToDeviceMessageSchema>;

export const RelayDevicePresenceSchema = z.object({
	deviceId: z.string(),
	siteId: z.string(),
	online: z.boolean(),
	lastSeenAt: z.string(),
	capabilities: DeviceCapabilitiesSchema.optional(),
	powerPolicy: PowerPolicySchema.optional(),
	telemetry: DeviceTelemetrySchema.optional(),
});
export type RelayDevicePresence = z.infer<typeof RelayDevicePresenceSchema>;

export const RelayServerToClientMessageSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('presence:snapshot'),
		devices: z.array(RelayDevicePresenceSchema),
	}),
	z.object({
		type: z.literal('presence:update'),
		device: RelayDevicePresenceSchema,
	}),
]);
export type RelayServerToClientMessage = z.infer<typeof RelayServerToClientMessageSchema>;

export const RelayDispatchRequestSchema = z.discriminatedUnion('command', [
	z.object({
		command: z.literal('wake'),
		userId: z.string(),
		siteId: z.string(),
		targetDeviceId: z.string().optional(),
		macAddress: MacAddressSchema,
		broadcastIp: z.string().optional(),
		preferredBridgeDeviceId: z.string().optional(),
	}),
	z.object({
		command: z.literal('power'),
		userId: z.string(),
		targetDeviceId: z.string(),
		action: PowerActionSchema,
	}),
	z.object({
		command: z.literal('scan'),
		userId: z.string(),
		siteId: z.string(),
		preferredBridgeDeviceId: z.string().optional(),
		timeoutMs: z.number().int().min(500).max(15000).optional(),
	}),
	z.object({
		command: z.literal('ping'),
		userId: z.string(),
		siteId: z.string(),
		targets: z.array(
			z.object({
				deviceId: z.string(),
				ip: z.string(),
				ports: z.array(z.number().int()).optional(),
			})
		),
	}),
]);
export type RelayDispatchRequest = z.infer<typeof RelayDispatchRequestSchema>;

export const RelayDispatchResponseSchema = z.object({
	ok: z.boolean(),
	bridgeDeviceId: z.string().optional(),
	attempts: z.number().int().optional(),
	statusCode: z.number().int().optional(),
	error: z.string().optional(),
	data: z.unknown().optional(),
});
export type RelayDispatchResponse = z.infer<typeof RelayDispatchResponseSchema>;
