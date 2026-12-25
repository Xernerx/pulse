import type { Device, NetworkSite, RelayDevicePresence, UserProfile } from '@xernerx/pulse-shared';
import type { IDevice } from '@/models/Device';
import type { INetworkSite } from '@/models/NetworkSite';
import type { IUser } from '@/models/User';

export function serializeUser(user: IUser): UserProfile {
	return {
		id: user._id.toString(),
		username: user.username,
		email: user.email,
		displayName: user.displayName,
		createdAt: user.createdAt.toISOString(),
	};
}

export function serializeSite(site: INetworkSite): NetworkSite {
	return {
		id: site._id.toString(),
		userId: site.userId.toString(),
		name: site.name,
		slug: site.slug,
		subnetCidr: site.subnetCidr,
		broadcastIp: site.broadcastIp,
		description: site.description,
		fingerprints: site.fingerprints ?? [],
		createdAt: site.createdAt.toISOString(),
		updatedAt: site.updatedAt.toISOString(),
	};
}

export function serializeDevice(device: IDevice, presence?: RelayDevicePresence): Device {
	return {
		id: device._id.toString(),
		userId: device.userId.toString(),
		siteId: device.siteId.toString(),
		name: device.name,
		hostname: device.hostname,
		kind: device.kind,
		deviceType: device.deviceType,
		os: presence?.telemetry?.os ?? device.os,
		osVersion: presence?.telemetry?.osVersion ?? device.osVersion,
		macAddress: device.macAddress,
		lanIp: presence?.telemetry?.lanIp ?? device.lanIp,
		broadcastIp: presence?.telemetry?.broadcastIp ?? device.broadcastIp,
		tailscaleIp: presence?.telemetry?.tailscaleIp ?? device.tailscaleIp,
		sshUser: device.sshUser,
		sshPort: device.sshPort ?? 22,
		rdpHost: device.rdpHost || undefined,
		rdpPort: device.rdpPort ?? 3389,
		rdpMode: device.rdpMode ?? 'direct',
		consolePlatform: device.consolePlatform,
		psnCredential: device.psnCredential,
		capabilities: presence?.capabilities ?? {
			wolBridge: Boolean(device.capabilities?.wolBridge),
			lanScanner: Boolean(device.capabilities?.lanScanner),
			remotePower: Boolean(device.capabilities?.remotePower),
			remoteUpdate: Boolean(device.capabilities?.remoteUpdate),
			autostart: Boolean(device.capabilities?.autostart),
			wolConfigured: Boolean(device.capabilities?.wolConfigured),
		},
		powerPolicy: presence?.powerPolicy ?? {
			allowSleep: device.powerPolicy?.allowSleep ?? true,
			allowRestart: device.powerPolicy?.allowRestart ?? true,
			allowShutdown: device.powerPolicy?.allowShutdown ?? true,
		},
		online: Boolean(presence?.online),
		autoSiteSwitch: Boolean(device.autoSiteSwitch),
		roaming: Boolean(presence?.roaming ?? presence?.telemetry?.roaming ?? device.roaming),
		notifyOnStatusChange: Boolean(device.notifyOnStatusChange),
		lastSeenAt: presence?.lastSeenAt ?? device.lastSeenAt?.toISOString() ?? null,
		appVersion: presence?.appVersion,
		telemetry: presence?.telemetry ?? null,
		wallpaperDataUrl: device.wallpaperDataUrl,
		createdAt: device.createdAt.toISOString(),
		updatedAt: device.updatedAt.toISOString(),
	};
}
