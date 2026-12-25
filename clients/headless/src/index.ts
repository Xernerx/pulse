/** @format */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDeviceAgent, getPrimaryNetworkInfo, type DeviceAgent, type DeviceAgentStatus } from '@xernerx/pulse-device-core';

function readHeadlessAppVersion(): string {
	try {
		const dir = path.dirname(fileURLToPath(import.meta.url));
		const raw = fs.readFileSync(path.resolve(dir, '../package.json'), 'utf8');
		const pkg = JSON.parse(raw) as { version?: string };
		if (pkg.version) return `headless-${pkg.version}`;
	} catch {
		// ignore
	}
	return process.env.npm_package_version ? `headless-${process.env.npm_package_version}` : 'headless';
}

const HEADLESS_APP_VERSION = readHeadlessAppVersion();
import { buildDefaultConfig, deleteHeadlessConfig, getConfigFilePath, isEnrolledConfig, loadHeadlessConfig, saveHeadlessConfig, type HeadlessConfig } from './config.js';
import { triggerHeadlessSelfUpdate } from './updater.js';
import { startHeadlessWebUi } from './web-ui.js';

let currentConfig: HeadlessConfig = loadHeadlessConfig();
let activeAgent: DeviceAgent | null = null;
let agentStatus: DeviceAgentStatus = {
	connected: false,
	relayWsUrl: currentConfig.relayWsUrl,
};

function startAgent(config: HeadlessConfig): void {
	if (activeAgent) {
		activeAgent.stop();
		activeAgent = null;
	}

	if (!isEnrolledConfig(config)) {
		agentStatus = { connected: false, relayWsUrl: config.relayWsUrl };
		return;
	}

	activeAgent = createDeviceAgent({
		relayWsUrl: config.relayWsUrl,
		userId: config.userId!,
		deviceId: config.deviceId!,
		siteId: config.siteId!,
		name: config.name,
		deviceType: config.deviceType,
		deviceToken: config.deviceToken,
		appVersion: HEADLESS_APP_VERSION,
		capabilities: {
			...config.capabilities,
			remoteUpdate: config.capabilities.remoteUpdate ?? process.env.PULSE_REMOTE_UPDATE !== 'false',
		},
		powerPolicy: config.powerPolicy,
		onRemoteUpdate: triggerHeadlessSelfUpdate,
		onLog: (msg) => console.log(msg),
		onStatusChange: (status) => {
			agentStatus = status;
			console.log(`[xernerx-pulse-headless] connected=${status.connected} relay=${status.relayWsUrl}`);
		},
	});

	activeAgent.start();
}

startAgent(currentConfig);

const webUiEnabled = process.env.PULSE_WEB_UI !== 'false';
const webHost = process.env.PULSE_WEB_HOST || '0.0.0.0';
const webPort = Number(process.env.PULSE_WEB_PORT || 4050);

let webServer: Awaited<ReturnType<typeof startHeadlessWebUi>> | null = null;

if (webUiEnabled) {
	startHeadlessWebUi(
		{
			getConfig: () => currentConfig,
			getAgentStatus: () => agentStatus,
			applyConfig: (next) => {
				currentConfig = next;
				saveHeadlessConfig(next);
				startAgent(next);
			},
			resetConfig: () => {
				deleteHeadlessConfig();
				currentConfig = buildDefaultConfig();
				startAgent(currentConfig);
			},
			reconnect: () => {
				startAgent(currentConfig);
			},
		},
		{ host: webHost, port: webPort }
	)
		.then((srv) => {
			webServer = srv;
			const netInfo = getPrimaryNetworkInfo();
			const lanUrl = netInfo?.lanIp ? `http://${netInfo.lanIp}:${webPort}` : `http://localhost:${webPort}`;
			console.log(`[xernerx-pulse-headless] Setup & Status Web UI listening on ${lanUrl} (config: ${getConfigFilePath()})`);
			if (!isEnrolledConfig(currentConfig)) {
				console.log(`[xernerx-pulse-headless] Not enrolled yet — open ${lanUrl} in your browser to sign in and link this machine.`);
			}
		})
		.catch((err) => {
			console.error('[xernerx-pulse-headless] Failed to start Setup Web UI:', err);
		});
} else if (!isEnrolledConfig(currentConfig)) {
	console.error('[xernerx-pulse-headless] Not enrolled and PULSE_WEB_UI=false. Provide PULSE_USER_ID, PULSE_DEVICE_ID, PULSE_SITE_ID or enable the Setup Web UI.');
	process.exit(1);
}

const shutdown = () => {
	activeAgent?.stop();
	webServer?.close();
	process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
