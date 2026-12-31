import { z } from 'zod';
import { isValidMacAddress, normalizeMacAddress } from './wol.js';

export const DeviceKindSchema = z.enum(['managed', 'generic']);
export type DeviceKind = z.infer<typeof DeviceKindSchema>;

export const DeviceTypeSchema = z.enum(['workstation', 'server', 'desktop', 'laptop', 'nas', 'console', 'router', 'phone', 'tablet', 'tv', 'media', 'smarthome', 'iot', 'printer', 'camera', 'audio', 'other']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const DeviceOsSchema = z.enum(['windows', 'linux', 'macos', 'playstation', 'unknown']);
export type DeviceOs = z.infer<typeof DeviceOsSchema>;

export const ConsolePlatformSchema = z.enum(['ps3', 'ps4', 'ps5']);
export type ConsolePlatform = z.infer<typeof ConsolePlatformSchema>;

export const ConsoleStateSchema = z.enum(['awake', 'standby', 'off']);
export type ConsoleState = z.infer<typeof ConsoleStateSchema>;

export const PowerActionSchema = z.enum(['sleep', 'restart', 'shutdown']);
export type PowerAction = z.infer<typeof PowerActionSchema>;

export const RdpModeSchema = z.enum(['direct', 'cloudflare']);
export type RdpMode = z.infer<typeof RdpModeSchema>;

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
	if (deviceType === 'server' || deviceType === 'nas' || deviceType === 'router') {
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

const NON_WOL_DEVICE_TYPES = new Set<DeviceType>(['router', 'phone', 'tablet', 'tv', 'media', 'smarthome', 'iot', 'printer', 'camera', 'audio']);
const COMPUTER_DEVICE_TYPES = new Set<DeviceType>(['workstation', 'server', 'desktop', 'laptop', 'nas', 'other']);

/**
 * Returns true only for device profiles that actually support Wake-on-LAN or console network wake.
 * Smart TVs, Chromecasts, routers, phones, tablets, IoT devices, printers, cameras, speakers, and PS3 return false.
 */
export function supportsWakeOnLan(device: { deviceType: DeviceType; consolePlatform?: ConsolePlatform }): boolean {
	if (device.consolePlatform === 'ps3') return false;
	if (device.consolePlatform === 'ps4' || device.consolePlatform === 'ps5') return true;
	return !NON_WOL_DEVICE_TYPES.has(device.deviceType);
}

/**
 * Returns true for computer/server profiles where SSH / VS Code / RDP / Explorer actions make sense.
 */
export function supportsComputerActions(device: { deviceType: DeviceType; consolePlatform?: ConsolePlatform }): boolean {
	if (device.consolePlatform) return false;
	return COMPUTER_DEVICE_TYPES.has(device.deviceType);
}

export const DeviceCapabilitiesSchema = z.object({
	wolBridge: z.boolean().default(false),
	lanScanner: z.boolean().default(false),
	remotePower: z.boolean().default(false),
	remoteUpdate: z.boolean().default(false).optional(),
	autostart: z.boolean().default(false),
	wolConfigured: z.boolean().default(false),
});
export type DeviceCapabilities = z.infer<typeof DeviceCapabilitiesSchema>;

export const NetworkConnectionTypeSchema = z.enum(['ethernet', 'wifi', 'unknown']);
export type NetworkConnectionType = z.infer<typeof NetworkConnectionTypeSchema>;

export const IpAssignmentModeSchema = z.enum(['dhcp', 'static', 'unknown']);
export type IpAssignmentMode = z.infer<typeof IpAssignmentModeSchema>;

export const DetectionConfidenceSchema = z.enum(['verified', 'inferred']);
export type DetectionConfidence = z.infer<typeof DetectionConfidenceSchema>;

export const NetworkFingerprintSchema = z.object({
	gatewayMac: MacAddressSchema.optional(),
	gatewayIp: z.string().trim().max(64).optional(),
	ssid: z.string().trim().max(128).optional(),
	subnetCidr: z.string().trim().max(64).optional(),
	connectionType: NetworkConnectionTypeSchema.optional(),
	ipAssignment: IpAssignmentModeSchema.optional(),
	dhcpServerIp: z.string().trim().max(64).optional(),
});
export type NetworkFingerprint = z.infer<typeof NetworkFingerprintSchema>;

export const StorageVolumeSchema = z.object({
	mount: z.string().max(128),
	label: z.string().max(128).optional(),
	usedGb: z.number().nonnegative(),
	totalGb: z.number().nonnegative(),
	percent: z.number().min(0).max(100),
});
export type StorageVolume = z.infer<typeof StorageVolumeSchema>;

export const DeviceTelemetrySchema = z.object({
	cpuPercent: z.number().min(0).max(100),
	ramPercent: z.number().min(0).max(100),
	ramUsedMb: z.number().nonnegative(),
	ramTotalMb: z.number().nonnegative(),
	storagePercent: z.number().min(0).max(100).optional(),
	storageUsedGb: z.number().nonnegative().optional(),
	storageTotalGb: z.number().nonnegative().optional(),
	storageVolumes: z.array(StorageVolumeSchema).max(16).optional(),
	uptimeSeconds: z.number().nonnegative(),
	lanIp: z.string().optional(),
	macAddress: z.string().optional(),
	broadcastIp: z.string().optional(),
	tailscaleIp: z.string().optional(),
	gatewayMac: z.string().optional(),
	ssid: z.string().optional(),
	subnetCidr: z.string().optional(),
	roaming: z.boolean().optional(),
	sshOpen: z.boolean().optional(),
	rdpOpen: z.boolean().optional(),
	consoleState: ConsoleStateSchema.optional(),
	nowPlaying: z.string().max(160).optional(),
	nowPlayingId: z.string().max(64).optional(),
	cpuTempC: z.number().min(0).max(150).optional(),
	gpuTempC: z.number().min(0).max(150).optional(),
	fanPercent: z.number().min(0).max(100).optional(),
	webmanActive: z.boolean().optional(),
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
	fingerprints: z.array(NetworkFingerprintSchema).default([]).optional(),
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
	rdpHost: z.string().max(255).optional(),
	rdpPort: z.number().int().min(1).max(65535).default(3389),
	rdpMode: RdpModeSchema.default('direct').optional(),
	consolePlatform: ConsolePlatformSchema.optional(),
	psnCredential: z.string().max(128).optional(),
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
	autoSiteSwitch: z.boolean().default(false).optional(),
	roaming: z.boolean().default(false).optional(),
	notifyOnStatusChange: z.boolean().default(false).optional(),
	lastSeenAt: z.string().nullable().optional(),
	appVersion: z.string().max(32).optional(),
	telemetry: DeviceTelemetrySchema.nullable().optional(),
	wallpaperDataUrl: z.string().max(160_000).optional(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type Device = z.infer<typeof DeviceSchema>;

export interface ResolvedRdpTarget {
	mode: 'lan' | 'direct' | 'cloudflare';
	host: string;
	port: number;
	viaRemote: boolean;
}

export function normalizeRdpHostInput(raw?: string | null): { host: string; port?: number } | null {
	if (!raw) return null;
	let cleaned = raw.trim();
	if (!cleaned) return null;
	cleaned = cleaned
		.replace(/^(https?|rdp):\/\//i, '')
		.replace(/\/.*$/, '')
		.trim();
	if (!cleaned) return null;

	// Support host:port (avoid splitting IPv6 literals without brackets)
	const colonCount = (cleaned.match(/:/g) || []).length;
	if (colonCount === 1) {
		const [h, p] = cleaned.split(':');
		const parsedPort = Number(p);
		if (h && Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
			return { host: h.trim(), port: parsedPort };
		}
	}
	return { host: cleaned };
}

export const MAX_SCAN_RANGE_HOSTS = 1024;

export interface ParsedIpRange {
	ok: true;
	label: string;
	ips: string[];
	broadcastIps: string[];
	isSingleSlash24: boolean;
	slash24Prefix?: string;
}

export type ParseIpRangeResult = ParsedIpRange | { ok: false; error: string };

function ipv4ToInt(ip: string): number | null {
	const parts = ip.trim().split('.');
	if (parts.length !== 4) return null;
	let out = 0;
	for (const p of parts) {
		if (!/^\d{1,3}$/.test(p)) return null;
		const n = Number(p);
		if (!Number.isInteger(n) || n < 0 || n > 255) return null;
		out = (out * 256) + n;
	}
	return out >>> 0;
}

function intToIpv4(num: number): string {
	const n = num >>> 0;
	return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function isDisallowedScanIp(num: number): boolean {
	const first = (num >>> 24) & 255;
	// Disallow 0.0.0.0/8 (unspecified) and 224.0.0.0/3 (multicast/reserved)
	return first === 0 || first >= 224;
}

/**
 * Checks whether a MAC address is a deterministic synthetic L3 placeholder (`02:00:xx:xx:xx:xx`)
 * generated for routed hosts whose Layer-2 MAC cannot be observed across a router.
 */
export function isSyntheticRoutedMac(mac?: string | null): boolean {
	if (!mac) return false;
	return normalizeMacAddress(mac).startsWith('02:00:');
}

/**
 * Parses a flexible IPv4 subnet or range input into an explicit list of host IPs (capped at MAX_SCAN_RANGE_HOSTS).
 * Supports:
 * - CIDR: `192.168.0.0/24`, `10.0.10.0/25`, `172.16.10.177/32`
 * - Prefix shorthand: `192.168.0`, `192.168.0.*`, `192.168.0.`
 * - Short range: `192.168.0.1-254`, `10.0.0.10-50`
 * - Full IP range: `192.168.0.10-192.168.1.50`
 * - Single IP: `172.16.10.177`
 * - Comma-separated combinations of any of the above
 */
export function parseIpRangeInput(raw?: string | null): ParseIpRangeResult {
	const cleaned = (raw || '').trim();
	if (!cleaned) {
		return { ok: false, error: 'Enter an IPv4 subnet or range (e.g. 192.168.0.0/24 or 10.0.0.1-254).' };
	}

	const tokens = cleaned
		.split(/[,;\n]+/)
		.map((s) => s.trim())
		.filter(Boolean);
	if (tokens.length === 0) {
		return { ok: false, error: 'Enter an IPv4 subnet or range (e.g. 192.168.0.0/24 or 10.0.0.1-254).' };
	}

	const ipSet = new Set<string>();
	const broadcastSet = new Set<string>();
	const labels: string[] = [];
	let singleSlash24Prefix: string | undefined;

	const addRange = (startInt: number, endInt: number): string | null => {
		if (startInt > endInt) {
			return 'Start IP must be less than or equal to end IP.';
		}
		const count = endInt - startInt + 1;
		if (count > MAX_SCAN_RANGE_HOSTS || ipSet.size + count > MAX_SCAN_RANGE_HOSTS) {
			return `Range is too large (max ${MAX_SCAN_RANGE_HOSTS} hosts per scan). Use /22 or smaller.`;
		}
		for (let cur = startInt; cur <= endInt; cur += 1) {
			const u = cur >>> 0;
			if (isDisallowedScanIp(u)) {
				return `IP ${intToIpv4(u)} is in a reserved/multicast range and cannot be scanned.`;
			}
			ipSet.add(intToIpv4(u));
		}
		return null;
	};

	for (const token of tokens) {
		// 1. CIDR: a.b.c.d/prefix
		const cidrMatch = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(token);
		if (cidrMatch) {
			const baseInt = ipv4ToInt(cidrMatch[1]!);
			const prefix = Number(cidrMatch[2]);
			if (baseInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
				return { ok: false, error: `Invalid CIDR subnet: "${token}".` };
			}
			if (prefix < 22) {
				return { ok: false, error: `Subnet /${prefix} is too large (max /22 = ${MAX_SCAN_RANGE_HOSTS} hosts).` };
			}
			const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
			const network = (baseInt & mask) >>> 0;
			const broadcast = (network | (~mask >>> 0)) >>> 0;
			const start = prefix >= 31 ? network : (network + 1) >>> 0;
			const end = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;
			const err = addRange(start, end);
			if (err) return { ok: false, error: err };
			if (prefix <= 30) broadcastSet.add(intToIpv4(broadcast));
			labels.push(`${intToIpv4(network)}/${prefix}`);
			if (tokens.length === 1 && prefix === 24) {
				const parts = intToIpv4(network).split('.');
				singleSlash24Prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
			}
			continue;
		}

		// 2. Prefix shorthand: 192.168.0 | 192.168.0. | 192.168.0.* | 192.168.0.x
		const prefixMatch = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\.(?:\*|x|0\/24)?)?$/i.exec(token);
		if (prefixMatch) {
			const a = Number(prefixMatch[1]);
			const b = Number(prefixMatch[2]);
			const c = Number(prefixMatch[3]);
			if (a > 255 || b > 255 || c > 255) {
				return { ok: false, error: `Invalid subnet prefix: "${token}".` };
			}
			const start = ipv4ToInt(`${a}.${b}.${c}.1`)!;
			const end = ipv4ToInt(`${a}.${b}.${c}.254`)!;
			const err = addRange(start, end);
			if (err) return { ok: false, error: err };
			broadcastSet.add(`${a}.${b}.${c}.255`);
			labels.push(`${a}.${b}.${c}.0/24`);
			if (tokens.length === 1) {
				singleSlash24Prefix = `${a}.${b}.${c}`;
			}
			continue;
		}

		// 3. Full IP hyphen range: a.b.c.d - e.f.g.h
		const fullRangeMatch = /^(\d{1,3}(?:\.\d{1,3}){3})\s*-\s*(\d{1,3}(?:\.\d{1,3}){3})$/.exec(token);
		if (fullRangeMatch) {
			const start = ipv4ToInt(fullRangeMatch[1]!);
			const end = ipv4ToInt(fullRangeMatch[2]!);
			if (start === null || end === null) {
				return { ok: false, error: `Invalid IP range: "${token}".` };
			}
			const err = addRange(start, end);
			if (err) return { ok: false, error: err };
			labels.push(`${fullRangeMatch[1]}-${fullRangeMatch[2]}`);
			continue;
		}

		// 4. Short last-octet hyphen range: a.b.c.start - end
		const shortRangeMatch = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*-\s*(\d{1,3})$/.exec(token);
		if (shortRangeMatch) {
			const a = Number(shortRangeMatch[1]);
			const b = Number(shortRangeMatch[2]);
			const c = Number(shortRangeMatch[3]);
			const s = Number(shortRangeMatch[4]);
			const e = Number(shortRangeMatch[5]);
			if (a > 255 || b > 255 || c > 255 || s > 255 || e > 255) {
				return { ok: false, error: `Invalid IP range: "${token}".` };
			}
			const start = ipv4ToInt(`${a}.${b}.${c}.${s}`)!;
			const end = ipv4ToInt(`${a}.${b}.${c}.${e}`)!;
			const err = addRange(start, end);
			if (err) return { ok: false, error: err };
			if (s <= 1 && e >= 254) {
				broadcastSet.add(`${a}.${b}.${c}.255`);
				if (tokens.length === 1) singleSlash24Prefix = `${a}.${b}.${c}`;
			}
			labels.push(`${a}.${b}.${c}.${s}-${e}`);
			continue;
		}

		// 5. Single IPv4
		const singleInt = ipv4ToInt(token);
		if (singleInt !== null) {
			const err = addRange(singleInt, singleInt);
			if (err) return { ok: false, error: err };
			labels.push(intToIpv4(singleInt));
			continue;
		}

		return { ok: false, error: `Unrecognized IPv4 subnet or range: "${token}".` };
	}

	const ips = Array.from(ipSet);
	if (ips.length === 0) {
		return { ok: false, error: 'No scannable host IPs found in the specified range.' };
	}

	return {
		ok: true,
		label: labels.join(', '),
		ips,
		broadcastIps: Array.from(broadcastSet),
		isSingleSlash24: Boolean(singleSlash24Prefix),
		...(singleSlash24Prefix ? { slash24Prefix: singleSlash24Prefix } : {}),
	};
}

function isSameIpv4Slash24(ipA?: string | null, ipB?: string | null): boolean {
	if (!ipA || !ipB) return true;
	const a = ipA.trim().split('.');
	const b = ipB.trim().split('.');
	if (a.length !== 4 || b.length !== 4) return true;
	return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/**
 * Extracts the `/24` subnet CIDR (e.g. `192.168.1.0/24`) from an IPv4 address string.
 */
export function extractIpv4Slash24(ip?: string | null): string | null {
	if (!ip) return null;
	const trimmed = ip.trim();
	const parts = trimmed.split('.');
	if (parts.length !== 4) return null;
	const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
	if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
	return `${nums[0]}.${nums[1]}.${nums[2]}.0/24`;
}

/**
 * Resolves the `/24` subnet label for a device using its LAN IP, telemetry IP, or fallback site subnet.
 */
export function getDeviceSubnetCidr(
	device: { lanIp?: string | null; telemetry?: { lanIp?: string; subnetCidr?: string } | null },
	fallbackSubnet?: string | null
): string | null {
	return (
		extractIpv4Slash24(device.lanIp) ||
		extractIpv4Slash24(device.telemetry?.lanIp) ||
		(device.telemetry?.subnetCidr?.trim() || null) ||
		(fallbackSubnet?.trim() || null)
	);
}

export interface SubnetDeviceGroup<T> {
	subnet: string;
	devices: T[];
}

/**
 * Groups devices belonging to a site by their `/24` subnet CIDR.
 * Sorted numerically by subnet IP, with unknown/unassigned devices placed under the fallback subnet (or `'Other'`).
 */
export function groupDevicesBySubnet<
	T extends { lanIp?: string | null; telemetry?: { lanIp?: string; subnetCidr?: string } | null },
>(devices: T[], fallbackSubnet?: string | null): Array<SubnetDeviceGroup<T>> {
	if (devices.length === 0) return [];
	const buckets = new Map<string, T[]>();
	const fallback = fallbackSubnet?.trim() || null;

	for (const dev of devices) {
		const detected = extractIpv4Slash24(dev.lanIp) || extractIpv4Slash24(dev.telemetry?.lanIp) || (dev.telemetry?.subnetCidr?.trim() || null);
		const key = detected || fallback || 'Other';
		const list = buckets.get(key) ?? [];
		list.push(dev);
		buckets.set(key, list);
	}

	const toSortKey = (cidr: string): number => {
		const base = cidr.split('/')[0] || '';
		const parsed = ipv4ToInt(base);
		return parsed === null ? Number.MAX_SAFE_INTEGER : parsed;
	};

	return Array.from(buckets.entries())
		.sort(([a], [b]) => toSortKey(a) - toSortKey(b) || a.localeCompare(b))
		.map(([subnet, list]) => ({ subnet, devices: list }));
}

export function isPrivateLanIp(ip?: string | null): boolean {
	if (!ip) return false;
	const v = ip.trim().toLowerCase();
	if (!v) return false;
	if (v === 'localhost' || v === '::1' || v.startsWith('fe80:') || v.startsWith('fc') || v.startsWith('fd')) {
		return true;
	}
	const parts = v.split('.');
	if (parts.length !== 4) return false;
	const nums = parts.map((p) => Number(p));
	if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
	const [a, b] = nums;
	if (a === 10 || a === 127 || a === 0) return true;
	if (a === 192 && b === 168) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 169 && b === 254) return true;
	return false;
}

export function isDeviceOnSameLan(device: Pick<Device, 'siteId' | 'lanIp' | 'roaming'>, options?: { viewerSiteId?: string | null; viewerRoaming?: boolean; viewerLanIp?: string | null }): boolean {
	return Boolean(!options?.viewerRoaming && !device.roaming && options?.viewerSiteId && options.viewerSiteId === device.siteId && isSameIpv4Slash24(options?.viewerLanIp, device.lanIp));
}

/**
 * Resolves a directly reachable host for LAN/direct actions (SSH, VS Code, local Web UI, webMAN).
 * Returns `null` when the viewer is remote and the device only has a private RFC1918 LAN IP.
 */
export function resolveReachableHost(
	device: Pick<Device, 'siteId' | 'lanIp' | 'tailscaleIp' | 'roaming'>,
	options?: { viewerSiteId?: string | null; viewerRoaming?: boolean; viewerLanIp?: string | null }
): string | null {
	if (isDeviceOnSameLan(device, options) && device.lanIp) {
		return device.lanIp;
	}
	if (device.tailscaleIp) {
		return device.tailscaleIp;
	}
	if (device.lanIp && !isPrivateLanIp(device.lanIp)) {
		return device.lanIp;
	}
	return null;
}

/**
 * Picks the smartest RDP target for a device:
 * - Same LAN (viewer & target are on the same site, neither is roaming, and their LAN IPs share the same /24 subnet) -> direct LAN RDP (1ms)
 * - Remote / Roaming / Different subnet / Cloud Web -> per-device `rdpHost` (Cloudflare Access or Direct), else `tailscaleIp`, else `lanIp`
 */
export function resolveRdpTarget(
	device: Pick<Device, 'siteId' | 'lanIp' | 'tailscaleIp' | 'rdpHost' | 'rdpPort' | 'rdpMode' | 'roaming'>,
	options?: { viewerSiteId?: string | null; viewerRoaming?: boolean; viewerLanIp?: string | null; preferRemote?: boolean }
): ResolvedRdpTarget | null {
	const defaultPort = device.rdpPort || 3389;
	const onSameLan = !options?.preferRemote && isDeviceOnSameLan(device, options);

	if (onSameLan && device.lanIp) {
		return {
			mode: 'lan',
			host: device.lanIp,
			port: defaultPort,
			viaRemote: false,
		};
	}

	const parsedRemote = normalizeRdpHostInput(device.rdpHost);
	if (parsedRemote) {
		const mode: 'direct' | 'cloudflare' = device.rdpMode === 'cloudflare' ? 'cloudflare' : 'direct';
		return {
			mode,
			host: parsedRemote.host,
			port: parsedRemote.port ?? defaultPort,
			viaRemote: true,
		};
	}

	if (device.tailscaleIp) {
		return {
			mode: 'direct',
			host: device.tailscaleIp,
			port: defaultPort,
			viaRemote: true,
		};
	}

	if (device.lanIp) {
		return {
			mode: 'lan',
			host: device.lanIp,
			port: defaultPort,
			viaRemote: false,
		};
	}

	return null;
}

export function mergeNetworkFingerprint(existing: NetworkFingerprint[] | undefined, incoming: NetworkFingerprint): NetworkFingerprint[] {
	const list = Array.isArray(existing) ? existing.map((f) => ({ ...f })) : [];
	const gwMac = incoming.gatewayMac?.trim().toUpperCase();
	const ssid = incoming.ssid?.trim();
	const subnet = incoming.subnetCidr?.trim();
	const gwIp = incoming.gatewayIp?.trim();

	if (!gwMac && !ssid && !subnet) return list;

	const idx = list.findIndex((item) => {
		if (gwMac && item.gatewayMac?.toUpperCase() === gwMac) return true;
		if (!gwMac && ssid && item.ssid?.toLowerCase() === ssid.toLowerCase()) return true;
		return false;
	});

	if (idx >= 0) {
		list[idx] = {
			gatewayMac: gwMac || list[idx]!.gatewayMac,
			gatewayIp: gwIp || list[idx]!.gatewayIp,
			ssid: ssid || list[idx]!.ssid,
			subnetCidr: subnet || list[idx]!.subnetCidr,
		};
		return list;
	}

	return [
		...list.slice(-11),
		{
			...(gwMac ? { gatewayMac: gwMac } : {}),
			...(gwIp ? { gatewayIp: gwIp } : {}),
			...(ssid ? { ssid } : {}),
			...(subnet ? { subnetCidr: subnet } : {}),
		},
	];
}

export function matchSiteByFingerprint(sites: NetworkSite[], current: NetworkFingerprint | null | undefined): NetworkSite | null {
	if (!current || sites.length === 0) return null;
	const gwMac = current.gatewayMac?.trim().toUpperCase();
	const ssid = current.ssid?.trim().toLowerCase();
	const subnet = current.subnetCidr?.trim();

	// 1. Highest confidence: exact Router / Default Gateway MAC match
	if (gwMac) {
		const byMac = sites.find((s) => (s.fingerprints || []).some((f) => f.gatewayMac?.toUpperCase() === gwMac));
		if (byMac) return byMac;
	}

	// 2. High confidence: Wi-Fi SSID match
	if (ssid) {
		const bySsid = sites.find((s) => (s.fingerprints || []).some((f) => f.ssid?.trim().toLowerCase() === ssid));
		if (bySsid) return bySsid;
	}

	// 3. Fallback: Subnet CIDR match ONLY when unique across all sites
	if (subnet) {
		const subnetMatches = sites.filter((s) => s.subnetCidr === subnet || (s.fingerprints || []).some((f) => f.subnetCidr === subnet));
		if (subnetMatches.length === 1) return subnetMatches[0]!;
	}

	return null;
}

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
	fingerprints: z.array(NetworkFingerprintSchema).optional(),
});
export type CreateSiteInput = z.infer<typeof CreateSiteInputSchema>;

export const UpdateSiteInputSchema = z.object({
	name: z.string().trim().min(1).max(100).optional(),
	subnetCidr: z.string().trim().max(64).optional(),
	broadcastIp: z.string().trim().max(64).optional(),
	description: z.string().trim().max(255).optional(),
	fingerprints: z.array(NetworkFingerprintSchema).optional(),
	addFingerprint: NetworkFingerprintSchema.optional(),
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
	rdpHost: z.string().trim().max(255).optional(),
	rdpPort: z.number().int().min(1).max(65535).default(3389),
	rdpMode: RdpModeSchema.optional(),
	consolePlatform: ConsolePlatformSchema.optional(),
	psnCredential: z.string().trim().max(128).optional(),
	capabilities: DeviceCapabilitiesSchema.partial().optional(),
	powerPolicy: PowerPolicySchema.partial().optional(),
	notifyOnStatusChange: z.boolean().optional(),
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
	rdpHost: z.string().trim().max(255).optional(),
	rdpPort: z.number().int().min(1).max(65535).optional(),
	rdpMode: RdpModeSchema.optional(),
	consolePlatform: ConsolePlatformSchema.optional(),
	psnCredential: z.string().trim().max(128).optional(),
	capabilities: DeviceCapabilitiesSchema.partial().optional(),
	powerPolicy: PowerPolicySchema.partial().optional(),
	autoSiteSwitch: z.boolean().optional(),
	roaming: z.boolean().optional(),
	notifyOnStatusChange: z.boolean().optional(),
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
	rdpHost: z.string().trim().max(255).optional(),
	rdpPort: z.number().int().min(1).max(65535).default(3389),
	rdpMode: RdpModeSchema.optional(),
	consolePlatform: ConsolePlatformSchema.optional(),
	psnCredential: z.string().trim().max(128).optional(),
	capabilities: DeviceCapabilitiesSchema.partial().optional(),
	powerPolicy: PowerPolicySchema.partial().optional(),
	autoSiteSwitch: z.boolean().optional(),
	roaming: z.boolean().optional(),
	notifyOnStatusChange: z.boolean().optional(),
	networkFingerprint: NetworkFingerprintSchema.optional(),
	wallpaperDataUrl: z.string().max(160_000).optional(),
});
export type EnrollDeviceInput = z.infer<typeof EnrollDeviceInputSchema>;

export const PowerCommandInputSchema = z.object({
	action: PowerActionSchema,
	force: z.boolean().optional(),
});
export type PowerCommandInput = z.infer<typeof PowerCommandInputSchema>;

// --- LAN Discovery ---

export const DiscoveredServiceSchema = z.object({
	protocol: z.enum(['http', 'https', 'ssh', 'rdp', 'smb', 'ftp', 'rtsp', 'vnc', 'ipp']),
	port: z.number().int().min(1).max(65535),
	label: z.string().max(64),
	url: z.string().max(256).optional(),
	title: z.string().max(128).optional(),
});
export type DiscoveredService = z.infer<typeof DiscoveredServiceSchema>;

export const DiscoveredLanDeviceSchema = z.object({
	ip: z.string(),
	macAddress: MacAddressSchema,
	hostname: z.string().optional(),
	kind: DeviceKindSchema,
	deviceId: z.string().optional(),
	deviceTypeHint: DeviceTypeSchema.optional(),
	osHint: DeviceOsSchema.optional(),
	osVersionHint: z.string().optional(),
	vendorHint: z.string().max(80).optional(),
	services: z.array(DiscoveredServiceSchema).max(12).optional(),
	consolePlatformHint: ConsolePlatformSchema.optional(),
	nowPlayingHint: z.string().optional(),
	connectionType: NetworkConnectionTypeSchema.optional(),
	connectionConfidence: DetectionConfidenceSchema.optional(),
	ipAssignment: IpAssignmentModeSchema.optional(),
	ipAssignmentConfidence: DetectionConfidenceSchema.optional(),
	dhcpServerIp: z.string().max(64).optional(),
	ssid: z.string().max(128).optional(),
	online: z.boolean().optional(),
	latencyMs: z.number().nonnegative().optional(),
	source: z.enum(['beacon', 'arp', 'ping', 'ps-ddp', 'webman', 'saved-offline']),
	alreadySaved: z.boolean().optional(),
});
export type DiscoveredLanDevice = z.infer<typeof DiscoveredLanDeviceSchema>;

/**
 * Merges known saved devices from a site that did not respond to the live LAN scan
 * into the scan result list as `online: false` (`source: 'saved-offline'`).
 */
export function mergeOfflineKnownDevices(
	liveResults: DiscoveredLanDevice[],
	siteDevices: Device[],
	options?: { allSavedMacs?: Set<string>; excludeMacs?: Set<string> }
): DiscoveredLanDevice[] {
	const savedMacs = options?.allSavedMacs ?? new Set(siteDevices.map((d) => d.macAddress.toUpperCase()));
	const excludeMacs = options?.excludeMacs ?? new Set<string>();
	const seenMacs = new Set<string>();

	const onlineEntries: DiscoveredLanDevice[] = liveResults.map((item) => {
		const upper = item.macAddress.toUpperCase();
		seenMacs.add(upper);
		return {
			...item,
			online: item.online ?? true,
			alreadySaved: item.alreadySaved || savedMacs.has(upper),
		};
	});

	const offlineEntries: DiscoveredLanDevice[] = [];
	for (const dev of siteDevices) {
		const upper = dev.macAddress.toUpperCase();
		if (seenMacs.has(upper) || excludeMacs.has(upper)) continue;
		// Managed devices that are actively online via Relay (e.g. the scanning bridge itself) are not offline
		if (dev.kind === 'managed' && dev.online) continue;
		seenMacs.add(upper);
		offlineEntries.push({
			ip: dev.lanIp || dev.tailscaleIp || '',
			macAddress: dev.macAddress,
			hostname: dev.name || dev.hostname,
			kind: dev.kind,
			deviceId: dev.id,
			deviceTypeHint: dev.deviceType,
			osHint: dev.os,
			osVersionHint: dev.osVersion,
			consolePlatformHint: dev.consolePlatform,
			online: false,
			source: 'saved-offline',
			alreadySaved: true,
		});
	}

	offlineEntries.sort((a, b) => (a.ip || '999').localeCompare(b.ip || '999', undefined, { numeric: true }));
	return [...onlineEntries, ...offlineEntries];
}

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
	roaming: z.boolean().optional(),
	appVersion: z.string().max(32).optional(),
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
		timeoutMs: z.number().int().min(500).max(30000).default(3500),
		subnet: z.string().trim().max(128).optional(),
	}),
	z.object({
		type: z.literal('command:ping'),
		requestId: z.string(),
		targets: z.array(
			z.object({
				deviceId: z.string(),
				ip: z.string().optional(),
				macAddress: z.string().optional(),
				ports: z.array(z.number().int()).optional(),
			})
		),
	}),
	z.object({
		type: z.literal('command:console-wake'),
		requestId: z.string(),
		ip: z.string(),
		consolePlatform: ConsolePlatformSchema,
		psnCredential: z.string().optional(),
	}),
	z.object({
		type: z.literal('command:console-power'),
		requestId: z.string(),
		ip: z.string(),
		consolePlatform: ConsolePlatformSchema,
		action: PowerActionSchema,
		psnCredential: z.string().optional(),
	}),
	z.object({
		type: z.literal('command:console-poll'),
		requestId: z.string(),
		targets: z.array(
			z.object({
				deviceId: z.string(),
				ip: z.string(),
				consolePlatform: ConsolePlatformSchema,
			})
		),
	}),
	z.object({
		type: z.literal('command:update'),
		requestId: z.string(),
	}),
]);
export type RelayServerToDeviceMessage = z.infer<typeof RelayServerToDeviceMessageSchema>;

export const RelayDevicePresenceSchema = z.object({
	deviceId: z.string(),
	siteId: z.string(),
	online: z.boolean(),
	roaming: z.boolean().optional(),
	appVersion: z.string().max(32).optional(),
	lastSeenAt: z.string(),
	capabilities: DeviceCapabilitiesSchema.optional(),
	powerPolicy: PowerPolicySchema.optional(),
	telemetry: DeviceTelemetrySchema.optional(),
});
export type RelayDevicePresence = z.infer<typeof RelayDevicePresenceSchema>;

// --- Xernerx Panel Server (Master/Slave) Schemas ---

export const PanelServerTelemetrySchema = z.object({
	cpuPercent: z.number().min(0).max(100),
	ramPercent: z.number().min(0).max(100),
	ramUsedMb: z.number().nonnegative(),
	ramTotalMb: z.number().nonnegative(),
	storagePercent: z.number().min(0).max(100).optional(),
	uptimeSeconds: z.number().nonnegative(),
	lanIp: z.string().optional(),
	publicIp: z.string().optional(),
	os: DeviceOsSchema.default('linux'),
	osVersion: z.string().optional(),
	dockerConnected: z.boolean().default(false),
	dockerVersion: z.string().optional(),
	containersTotal: z.number().int().nonnegative().default(0),
	containersRunning: z.number().int().nonnegative().default(0),
	projectsCount: z.number().int().nonnegative().default(0),
	imagesCount: z.number().int().nonnegative().optional(),
	timestamp: z.string(),
});
export type PanelServerTelemetry = z.infer<typeof PanelServerTelemetrySchema>;

export const PanelServerSchema = z.object({
	id: z.string(),
	userId: z.string(),
	siteId: z.string().nullable().optional(),
	name: z.string().min(1).max(100),
	hostname: z.string().max(128).optional(),
	hostIp: z.string().max(64).optional(),
	lanIp: z.string().max(64).optional(),
	publicIp: z.string().max(64).optional(),
	panelPort: z.number().int().min(1).max(65535).default(4060),
	panelPublicUrl: z.string().max(255).optional(),
	headlessPort: z.number().int().min(1).max(65535).default(4050),
	os: DeviceOsSchema.default('linux'),
	osVersion: z.string().max(128).optional(),
	sharedWithUsernames: z.array(z.string()).default([]),
	online: z.boolean().default(false),
	appVersion: z.string().max(32).optional(),
	lastSeenAt: z.string().nullable().optional(),
	telemetry: PanelServerTelemetrySchema.nullable().optional(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type PanelServer = z.infer<typeof PanelServerSchema>;

export const EnrollPanelServerInputSchema = z.object({
	serverId: z.string().optional(),
	siteId: z.string().optional(),
	name: z.string().trim().min(1).max(100),
	hostname: z.string().trim().max(128).optional(),
	hostIp: z.string().trim().max(64).optional(),
	lanIp: z.string().trim().max(64).optional(),
	publicIp: z.string().trim().max(64).optional(),
	panelPort: z.number().int().min(1).max(65535).default(4060),
	panelPublicUrl: z.string().trim().max(255).optional(),
	headlessPort: z.number().int().min(1).max(65535).default(4050),
	os: DeviceOsSchema.default('linux'),
	osVersion: z.string().trim().max(128).optional(),
});
export type EnrollPanelServerInput = z.infer<typeof EnrollPanelServerInputSchema>;

export const UpdatePanelServerInputSchema = z.object({
	name: z.string().trim().min(1).max(100).optional(),
	siteId: z.string().nullable().optional(),
	hostIp: z.string().trim().max(64).optional(),
	panelPort: z.number().int().min(1).max(65535).optional(),
	panelPublicUrl: z.string().trim().max(255).nullable().optional(),
	sharedWithUsernames: z.array(z.string().trim().min(1).max(64)).optional(),
});
export type UpdatePanelServerInput = z.infer<typeof UpdatePanelServerInputSchema>;

export const SyncPanelServerSharesInputSchema = z.object({
	serverId: z.string().optional(),
	name: z.string().trim().min(1).max(100),
	hostname: z.string().trim().max(128).optional(),
	hostIp: z.string().trim().max(64).optional(),
	lanIp: z.string().trim().max(64).optional(),
	publicIp: z.string().trim().max(64).optional(),
	panelPort: z.number().int().min(1).max(65535).default(4060),
	panelPublicUrl: z.string().trim().max(255).nullable().optional(),
	os: DeviceOsSchema.default('linux'),
	osVersion: z.string().trim().max(128).optional(),
	sharedWithUsernames: z.array(z.string().trim().min(1).max(64)).default([]),
});
export type SyncPanelServerSharesInput = z.infer<typeof SyncPanelServerSharesInputSchema>;

export interface ResolvedPanelTarget {
	mode: 'public' | 'lan' | 'relay';
	directUrl?: string;
}

export function normalizePanelUrl(raw: string): string {
	const trimmed = raw.trim().replace(/\/+$/, '');
	if (!trimmed) return '';
	if (/^https?:\/\//i.test(trimmed)) return trimmed;
	const slashIdx = trimmed.indexOf('/');
	const hostPort = slashIdx >= 0 ? trimmed.slice(0, slashIdx) : trimmed;
	const pathPart = slashIdx >= 0 ? trimmed.slice(slashIdx) : '';
	if (hostPort.startsWith('[') || hostPort.includes(':')) {
		const isHttpsPort = /:443$/i.test(hostPort);
		return `${isHttpsPort ? 'https' : 'http'}://${hostPort}${pathPart}`;
	}
	const lower = hostPort.toLowerCase();
	const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower);
	const isLocalHost = lower === 'localhost' || !lower.includes('.') || /\.(local|lan|home|internal)$/i.test(lower);
	if (isIpv4 || isLocalHost) {
		return `http://${hostPort}:4060${pathPart}`;
	}
	return `https://${hostPort}${pathPart}`;
}

export function resolvePanelTarget(
	server: Pick<PanelServer, 'siteId' | 'lanIp' | 'hostIp' | 'panelPort' | 'panelPublicUrl'>,
	options?: { viewerSiteId?: string | null; viewerLanIp?: string | null }
): ResolvedPanelTarget {
	if (server.panelPublicUrl?.trim()) {
		const clean = server.panelPublicUrl.trim().replace(/\/+$/, '');
		const directUrl = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
		return { mode: 'public', directUrl };
	}
	const port = server.panelPort || 4060;
	const targetIp = server.lanIp || server.hostIp;
	const sameSite = Boolean(options?.viewerSiteId && server.siteId && options.viewerSiteId === server.siteId);
	if (targetIp && sameSite && isSameIpv4Slash24(options?.viewerLanIp, targetIp)) {
		return { mode: 'lan', directUrl: `http://${targetIp}:${port}` };
	}
	return { mode: 'relay', directUrl: targetIp ? `http://${targetIp}:${port}` : undefined };
}

export const RelayPanelServerPresenceSchema = z.object({
	serverId: z.string(),
	siteId: z.string().nullable().optional(),
	online: z.boolean(),
	appVersion: z.string().max(32).optional(),
	panelPort: z.number().int().optional(),
	panelPublicUrl: z.string().optional(),
	hostIp: z.string().optional(),
	lanIp: z.string().optional(),
	lastSeenAt: z.string(),
	telemetry: PanelServerTelemetrySchema.optional(),
});
export type RelayPanelServerPresence = z.infer<typeof RelayPanelServerPresenceSchema>;

export const PanelStreamChannelSchema = z.enum(['container-logs', 'deploy-logs', 'container-stats']);
export type PanelStreamChannel = z.infer<typeof PanelStreamChannelSchema>;

export const RelayPanelHelloSchema = z.object({
	type: z.literal('panel:hello'),
	userId: z.string(),
	serverId: z.string(),
	siteId: z.string().nullable().optional(),
	name: z.string(),
	hostname: z.string().optional(),
	hostIp: z.string().optional(),
	lanIp: z.string().optional(),
	panelPort: z.number().int().default(4060),
	panelPublicUrl: z.string().optional(),
	headlessPort: z.number().int().default(4050).optional(),
	os: DeviceOsSchema.default('linux').optional(),
	osVersion: z.string().optional(),
	appVersion: z.string().max(32).optional(),
	serverToken: z.string().optional(),
});
export type RelayPanelHello = z.infer<typeof RelayPanelHelloSchema>;

export const RelayPanelTelemetryMessageSchema = z.object({
	type: z.literal('panel:telemetry'),
	telemetry: PanelServerTelemetrySchema,
});

export const RelayPanelStreamChunkSchema = z.object({
	type: z.literal('panel:stream-chunk'),
	streamId: z.string(),
	payload: z.unknown(),
});

export const RelayPanelStreamEndSchema = z.object({
	type: z.literal('panel:stream-end'),
	streamId: z.string(),
	error: z.string().optional(),
});

export const RelayPanelToServerMessageSchema = z.discriminatedUnion('type', [
	RelayPanelHelloSchema,
	RelayPanelTelemetryMessageSchema,
	RelayCommandResultMessageSchema,
	RelayPanelStreamChunkSchema,
	RelayPanelStreamEndSchema,
]);
export type RelayPanelToServerMessage = z.infer<typeof RelayPanelToServerMessageSchema>;

export const RelayServerToPanelMessageSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('server:welcome'),
		connectedAt: z.string(),
	}),
	z.object({
		type: z.literal('command:panel-rpc'),
		requestId: z.string(),
		method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
		path: z.string(),
		query: z.record(z.string(), z.string()).optional(),
		body: z.unknown().optional(),
	}),
	z.object({
		type: z.literal('panel:stream-open'),
		streamId: z.string(),
		channel: PanelStreamChannelSchema,
		params: z.record(z.string(), z.unknown()).default({}),
	}),
	z.object({
		type: z.literal('panel:stream-close'),
		streamId: z.string(),
	}),
]);
export type RelayServerToPanelMessage = z.infer<typeof RelayServerToPanelMessageSchema>;

export const RelayClientToServerMessageSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('panel:stream-subscribe'),
		streamId: z.string(),
		targetServerId: z.string(),
		channel: PanelStreamChannelSchema,
		params: z.record(z.string(), z.unknown()).default({}),
	}),
	z.object({
		type: z.literal('panel:stream-unsubscribe'),
		streamId: z.string(),
	}),
]);
export type RelayClientToServerMessage = z.infer<typeof RelayClientToServerMessageSchema>;

export const RelayServerToClientMessageSchema = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('presence:snapshot'),
		devices: z.array(RelayDevicePresenceSchema),
	}),
	z.object({
		type: z.literal('presence:update'),
		device: RelayDevicePresenceSchema,
	}),
	z.object({
		type: z.literal('server:presence:snapshot'),
		servers: z.array(RelayPanelServerPresenceSchema),
	}),
	z.object({
		type: z.literal('server:presence:update'),
		server: RelayPanelServerPresenceSchema,
	}),
	RelayPanelStreamChunkSchema,
	RelayPanelStreamEndSchema,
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
		timeoutMs: z.number().int().min(500).max(30000).optional(),
		subnet: z.string().trim().max(128).optional(),
	}),
	z.object({
		command: z.literal('ping'),
		userId: z.string(),
		siteId: z.string(),
		targets: z.array(
			z.object({
				deviceId: z.string(),
				ip: z.string().optional(),
				macAddress: z.string().optional(),
				ports: z.array(z.number().int()).optional(),
			})
		),
	}),
	z.object({
		command: z.literal('console-wake'),
		userId: z.string(),
		siteId: z.string(),
		ip: z.string(),
		consolePlatform: ConsolePlatformSchema,
		psnCredential: z.string().optional(),
	}),
	z.object({
		command: z.literal('console-power'),
		userId: z.string(),
		siteId: z.string(),
		ip: z.string(),
		consolePlatform: ConsolePlatformSchema,
		action: PowerActionSchema,
		psnCredential: z.string().optional(),
	}),
	z.object({
		command: z.literal('console-poll'),
		userId: z.string(),
		siteId: z.string(),
		targets: z.array(
			z.object({
				deviceId: z.string(),
				ip: z.string(),
				consolePlatform: ConsolePlatformSchema,
			})
		),
	}),
	z.object({
		command: z.literal('update'),
		userId: z.string(),
		targetDeviceId: z.string(),
	}),
	z.object({
		command: z.literal('panel-rpc'),
		userId: z.string(),
		targetServerId: z.string(),
		method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
		path: z.string(),
		query: z.record(z.string(), z.string()).optional(),
		body: z.unknown().optional(),
		timeoutMs: z.number().int().min(1000).max(60_000).optional(),
	}),
]);
export type RelayDispatchRequest = z.infer<typeof RelayDispatchRequestSchema>;

export const RelayDispatchResponseSchema = z.object({
	ok: z.boolean(),
	bridgeDeviceId: z.string().optional(),
	bridgeDeviceIds: z.array(z.string()).optional(),
	bridgeNames: z.array(z.string()).optional(),
	attempts: z.number().int().optional(),
	statusCode: z.number().int().optional(),
	error: z.string().optional(),
	data: z.unknown().optional(),
});
export type RelayDispatchResponse = z.infer<typeof RelayDispatchResponseSchema>;
