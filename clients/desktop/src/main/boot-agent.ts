/** @format */

import fs from 'node:fs';
import path from 'node:path';
import { createDeviceAgent, detectOsInfo, type DeviceAgentStatus } from '@xernerx/pulse-device-core';
import type { DeviceCapabilities, DeviceType, PowerPolicy } from '@xernerx/pulse-shared';

interface BootAgentConfigFile {
	disabled?: boolean;
	relayWsUrl?: string;
	userId?: string;
	deviceId?: string;
	siteId?: string;
	name?: string;
	deviceType?: DeviceType;
	deviceToken?: string;
	roaming?: boolean;
	capabilities?: DeviceCapabilities;
	powerPolicy?: PowerPolicy;
}

const PROGRAM_DATA = process.env.ProgramData || 'C:\\ProgramData';
const STATE_DIR = process.env.PULSE_BOOT_STATE_DIR || path.join(PROGRAM_DATA, 'Xernerx Pulse', 'state');
const CONFIG_PATH = process.env.PULSE_BOOT_CONFIG_PATH || path.join(STATE_DIR, 'agent-config.json');
const STATUS_PATH = process.env.PULSE_BOOT_STATUS_PATH || path.join(STATE_DIR, 'status.json');

let agent: ReturnType<typeof createDeviceAgent> | null = null;
let currentRawConfig = '';
let currentCoreKey = '';
let latestStatus: DeviceAgentStatus = {
	connected: false,
	relayWsUrl: '',
};

function writeStatusFile() {
	try {
		fs.mkdirSync(path.dirname(STATUS_PATH), { recursive: true });
		fs.writeFileSync(
			STATUS_PATH,
			JSON.stringify({
				pid: process.pid,
				connected: latestStatus.connected,
				relayWsUrl: latestStatus.relayWsUrl,
				lastHeartbeatAt: latestStatus.lastHeartbeatAt,
				lastError: latestStatus.lastError,
				updatedAt: Date.now(),
			}),
			'utf8'
		);
	} catch {
		// Non-fatal: next tick will retry
	}
}

function readConfig(): { raw: string; cfg: BootAgentConfigFile } | null {
	try {
		if (!fs.existsSync(CONFIG_PATH)) return null;
		const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
		const cfg = JSON.parse(raw) as BootAgentConfigFile;
		return { raw, cfg };
	} catch {
		return null;
	}
}

function syncFromConfigFile() {
	const loaded = readConfig();
	if (!loaded || loaded.cfg.disabled || !loaded.cfg.userId || !loaded.cfg.deviceId || !loaded.cfg.siteId || !loaded.cfg.relayWsUrl) {
		if (agent) {
			agent.stop();
			agent = null;
			currentRawConfig = '';
			currentCoreKey = '';
			latestStatus = { connected: false, relayWsUrl: '' };
		}
		writeStatusFile();
		return;
	}

	if (loaded.raw === currentRawConfig && agent) {
		writeStatusFile();
		return;
	}

	const cfg = loaded.cfg;
	const osInfo = detectOsInfo();
	const coreKey = `${cfg.relayWsUrl}|${cfg.userId}|${cfg.deviceId}|${cfg.deviceToken || ''}`;
	const nextCapabilities: DeviceCapabilities = cfg.capabilities || {
		wolBridge: true,
		lanScanner: true,
		remotePower: true,
		autostart: true,
		wolConfigured: false,
	};
	const nextPowerPolicy: PowerPolicy = cfg.powerPolicy || {
		allowSleep: true,
		allowRestart: true,
		allowShutdown: true,
	};

	if (agent && coreKey === currentCoreKey) {
		agent.updateConfig({
			siteId: cfg.siteId,
			name: cfg.name || osInfo.hostname,
			deviceType: cfg.deviceType || osInfo.suggestedDeviceType,
			roaming: Boolean(cfg.roaming),
			capabilities: nextCapabilities,
			powerPolicy: nextPowerPolicy,
		});
		currentRawConfig = loaded.raw;
		writeStatusFile();
		return;
	}

	if (agent) {
		agent.stop();
		agent = null;
	}

	latestStatus = { connected: false, relayWsUrl: cfg.relayWsUrl! };
	agent = createDeviceAgent({
		relayWsUrl: cfg.relayWsUrl!,
		userId: cfg.userId!,
		deviceId: cfg.deviceId!,
		siteId: cfg.siteId!,
		name: cfg.name || osInfo.hostname,
		deviceType: cfg.deviceType || osInfo.suggestedDeviceType,
		deviceToken: cfg.deviceToken,
		roaming: Boolean(cfg.roaming),
		capabilities: nextCapabilities,
		powerPolicy: nextPowerPolicy,
		onStatusChange: (next) => {
			latestStatus = next;
			writeStatusFile();
		},
	});
	agent.start();
	currentRawConfig = loaded.raw;
	currentCoreKey = coreKey;
	writeStatusFile();
}

syncFromConfigFile();

const pollTimer = setInterval(() => {
	syncFromConfigFile();
}, 4000);

function shutdown() {
	clearInterval(pollTimer);
	if (agent) {
		agent.stop();
		agent = null;
	}
	try {
		if (fs.existsSync(STATUS_PATH)) fs.unlinkSync(STATUS_PATH);
	} catch {}
	process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
