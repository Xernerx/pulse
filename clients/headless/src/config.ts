/** @format */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectOsInfo } from '@xernerx/pulse-device-core';
import { getDefaultPowerPolicy, type DeviceCapabilities, type DeviceType, type PowerPolicy } from '@xernerx/pulse-shared';

export interface HeadlessConfig {
	apiBaseUrl: string;
	relayWsUrl: string;
	userId?: string;
	username?: string;
	deviceId?: string;
	siteId?: string;
	siteName?: string;
	deviceToken?: string;
	name: string;
	deviceType: DeviceType;
	capabilities: DeviceCapabilities;
	powerPolicy: PowerPolicy;
}

export const DEFAULT_CLOUD_API_URL = 'https://pulse.xernerx.com';
export const DEFAULT_RELAY_WS_URL = 'wss://relay.pulse.xernerx.com';

export function getConfigFilePath(): string {
	if (process.env.PULSE_CONFIG_PATH) {
		return path.resolve(process.env.PULSE_CONFIG_PATH);
	}
	if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() === 0) {
		return '/etc/xernerx-pulse/headless.json';
	}
	const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
	return path.join(configHome, 'xernerx-pulse', 'headless.json');
}

export function buildDefaultConfig(): HeadlessConfig {
	const osInfo = detectOsInfo();
	const defaultType: DeviceType = process.platform === 'linux' ? 'server' : osInfo.suggestedDeviceType;
	const deviceType = (process.env.PULSE_DEVICE_TYPE as DeviceType | undefined) || defaultType;
	const defaultPolicy = getDefaultPowerPolicy(deviceType);

	return {
		apiBaseUrl: process.env.PULSE_API_URL || process.env.PULSE_CLOUD_API_URL || DEFAULT_CLOUD_API_URL,
		relayWsUrl: process.env.PULSE_RELAY_URL || process.env.PULSE_RELAY_WS_URL || DEFAULT_RELAY_WS_URL,
		userId: process.env.PULSE_USER_ID || undefined,
		deviceId: process.env.PULSE_DEVICE_ID || undefined,
		siteId: process.env.PULSE_SITE_ID || undefined,
		deviceToken: process.env.PULSE_DEVICE_TOKEN || undefined,
		name: process.env.PULSE_DEVICE_NAME || osInfo.hostname,
		deviceType,
		capabilities: {
			wolBridge: process.env.PULSE_WOL_BRIDGE !== 'false',
			lanScanner: process.env.PULSE_LAN_SCANNER !== 'false',
			remotePower: process.env.PULSE_REMOTE_POWER === 'true',
			remoteUpdate: process.env.PULSE_REMOTE_UPDATE !== 'false',
			autostart: true,
			wolConfigured: true,
		},
		powerPolicy: {
			allowSleep: process.env.PULSE_ALLOW_SLEEP !== undefined ? process.env.PULSE_ALLOW_SLEEP === 'true' : defaultPolicy.allowSleep,
			allowRestart: process.env.PULSE_ALLOW_RESTART !== undefined ? process.env.PULSE_ALLOW_RESTART === 'true' : defaultPolicy.allowRestart,
			allowShutdown: process.env.PULSE_ALLOW_SHUTDOWN !== undefined ? process.env.PULSE_ALLOW_SHUTDOWN === 'true' : defaultPolicy.allowShutdown,
		},
	};
}

export function loadHeadlessConfig(): HeadlessConfig {
	const base = buildDefaultConfig();
	const filePath = getConfigFilePath();

	if (!fs.existsSync(filePath)) {
		return base;
	}

	try {
		const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<HeadlessConfig>;
		return {
			...base,
			...raw,
			apiBaseUrl: process.env.PULSE_API_URL || process.env.PULSE_CLOUD_API_URL || raw.apiBaseUrl || base.apiBaseUrl,
			relayWsUrl: process.env.PULSE_RELAY_URL || process.env.PULSE_RELAY_WS_URL || raw.relayWsUrl || base.relayWsUrl,
			userId: process.env.PULSE_USER_ID || raw.userId || base.userId,
			deviceId: process.env.PULSE_DEVICE_ID || raw.deviceId || base.deviceId,
			siteId: process.env.PULSE_SITE_ID || raw.siteId || base.siteId,
			deviceToken: process.env.PULSE_DEVICE_TOKEN || raw.deviceToken || base.deviceToken,
			capabilities: {
				...base.capabilities,
				...(raw.capabilities || {}),
			},
			powerPolicy: {
				...base.powerPolicy,
				...(raw.powerPolicy || {}),
			},
		};
	} catch {
		return base;
	}
}

export function saveHeadlessConfig(config: HeadlessConfig): void {
	const filePath = getConfigFilePath();
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
	try {
		if (process.platform !== 'win32') {
			fs.chmodSync(filePath, 0o600);
		}
	} catch {}
}

export function deleteHeadlessConfig(): void {
	const filePath = getConfigFilePath();
	if (fs.existsSync(filePath)) {
		fs.unlinkSync(filePath);
	}
}

export function isEnrolledConfig(config: HeadlessConfig): boolean {
	return Boolean(config.userId && config.deviceId && config.siteId);
}
