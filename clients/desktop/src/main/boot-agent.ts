/** @format */

import fs from 'node:fs';
import path from 'node:path';
import { createDeviceAgent, detectOsInfo, type DeviceAgentStatus } from '@xernerx/pulse-device-core';
import type { DeviceCapabilities, DeviceType, PowerPolicy } from '@xernerx/pulse-shared';
import { createCloudflareManager, type CloudflareTunnelStatus } from './cloudflare';

interface BootAgentConfigFile {
	disabled?: boolean;
	relayWsUrl?: string;
	userId?: string;
	deviceId?: string;
	siteId?: string;
	name?: string;
	deviceType?: DeviceType;
	deviceToken?: string;
	appVersion?: string;
	roaming?: boolean;
	capabilities?: DeviceCapabilities;
	powerPolicy?: PowerPolicy;
	cloudflareTunnel?: {
		enabled?: boolean;
		token?: string;
		hostname?: string;
		updateRequestedAt?: number;
	};
}

const PROGRAM_DATA = process.env.ProgramData || 'C:\\ProgramData';
const STATE_DIR = process.env.PULSE_BOOT_STATE_DIR || path.join(PROGRAM_DATA, 'Xernerx Pulse', 'state');
const CONFIG_PATH = process.env.PULSE_BOOT_CONFIG_PATH || path.join(STATE_DIR, 'agent-config.json');
const STATUS_PATH = process.env.PULSE_BOOT_STATUS_PATH || path.join(STATE_DIR, 'status.json');
const LOG_PATH = path.join(STATE_DIR, 'boot-agent.log');

function log(message: string) {
	try {
		console.log(`[${new Date().toISOString()}] [boot-agent] ${message}`);
	} catch {
		// ignore stdout errors in detached Session 0
	}
}

// Keep boot-agent.log bounded on startup
try {
	if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > 512 * 1024) {
		fs.writeFileSync(LOG_PATH, '', 'utf8');
	}
} catch {
	// ignore
}

let agent: ReturnType<typeof createDeviceAgent> | null = null;
let currentRawConfig = '';
let currentCoreKey = '';
let lastHandledCfUpdateAt = 0;
let latestStatus: DeviceAgentStatus = {
	connected: false,
	relayWsUrl: '',
};
let latestCloudflareStatus: CloudflareTunnelStatus = {
	enabled: false,
	configured: false,
	running: false,
	connected: false,
	downloading: false,
};

const cloudflareManager = createCloudflareManager({
	installBaseDir: path.dirname(STATE_DIR),
	onLog: (entry) => log(entry),
	onStatusChange: (next) => {
		latestCloudflareStatus = next;
		writeStatusFile();
	},
});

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
				cloudflare: latestCloudflareStatus,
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
		const raw = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '');
		const cfg = JSON.parse(raw) as BootAgentConfigFile;
		return { raw, cfg };
	} catch (err) {
		log(`Failed to read config: ${err instanceof Error ? err.message : String(err)}`);
		return null;
	}
}

function syncFromConfigFile() {
	if (!fs.existsSync(CONFIG_PATH)) {
		// Config removed (service uninstalled): shut down cleanly
		log('Config file removed; shutting down boot agent.');
		shutdown();
		return;
	}

	const loaded = readConfig();
	if (!loaded || loaded.cfg.disabled) {
		void cloudflareManager.sync({ enabled: false });
	} else {
		const updateReq = loaded.cfg.cloudflareTunnel?.updateRequestedAt;
		if (typeof updateReq === 'number' && updateReq > lastHandledCfUpdateAt) {
			lastHandledCfUpdateAt = updateReq;
			log('Cloudflare binary update requested from Desktop UI; updating managed cloudflared...');
			void cloudflareManager.updateBinary(true);
		}
		void cloudflareManager.sync({
			enabled: Boolean(loaded.cfg.cloudflareTunnel?.enabled),
			token: loaded.cfg.cloudflareTunnel?.token,
			hostname: loaded.cfg.cloudflareTunnel?.hostname,
		});
	}

	if (!loaded || loaded.cfg.disabled || !loaded.cfg.userId || !loaded.cfg.deviceId || !loaded.cfg.siteId || !loaded.cfg.relayWsUrl) {
		if (agent) {
			log('Config disabled or incomplete; stopping agent.');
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

	log(`Starting pre-login agent for "${cfg.name || osInfo.hostname}" (${cfg.deviceId}) -> ${cfg.relayWsUrl}`);
	latestStatus = { connected: false, relayWsUrl: cfg.relayWsUrl! };
	agent = createDeviceAgent({
		relayWsUrl: cfg.relayWsUrl!,
		userId: cfg.userId!,
		deviceId: cfg.deviceId!,
		siteId: cfg.siteId!,
		name: cfg.name || osInfo.hostname,
		deviceType: cfg.deviceType || osInfo.suggestedDeviceType,
		deviceToken: cfg.deviceToken,
		appVersion: cfg.appVersion,
		roaming: Boolean(cfg.roaming),
		capabilities: nextCapabilities,
		powerPolicy: nextPowerPolicy,
		onLog: (entry) => log(entry),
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

log(`Boot agent started (pid=${process.pid}, stateDir=${STATE_DIR})`);
syncFromConfigFile();

const pollTimer = setInterval(() => {
	syncFromConfigFile();
}, 4000);

function shutdown() {
	clearInterval(pollTimer);
	cloudflareManager.stopAll();
	if (agent) {
		agent.stop();
		agent = null;
	}
	try {
		if (fs.existsSync(STATUS_PATH)) fs.unlinkSync(STATUS_PATH);
	} catch {}
	process.exit(0);
}

process.on('uncaughtException', (err) => {
	log(`Uncaught exception: ${err.stack || err.message}`);
});

process.on('unhandledRejection', (reason) => {
	log(`Unhandled rejection: ${reason instanceof Error ? reason.stack || reason.message : String(reason)}`);
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
