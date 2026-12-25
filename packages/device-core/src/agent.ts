import WebSocket from 'ws';
import {
	RelayServerToDeviceMessageSchema,
	type DeviceCapabilities,
	type DeviceOs,
	type DeviceType,
	type PowerPolicy,
	type RelayCommandResultMessage,
	type RelayDeviceHello,
} from '@xernerx/pulse-shared';
import { pingTargets, scanLocalNetwork, startDiscoveryBeacon } from './discovery.js';
import { executePowerAction, PowerPolicyDeniedError } from './power.js';
import { collectTelemetry, detectOsInfo, getPrimaryNetworkInfo } from './telemetry.js';
import { sendMagicPacket } from './wol-sender.js';

export interface DeviceAgentConfig {
	relayWsUrl: string;
	userId: string;
	deviceId: string;
	siteId: string;
	name: string;
	deviceType: DeviceType;
	deviceToken?: string;
	capabilities: DeviceCapabilities;
	powerPolicy: PowerPolicy;
	roaming?: boolean;
	heartbeatIntervalMs?: number;
	enableBeacon?: boolean;
	dryRunPower?: boolean;
	onStatusChange?: (status: DeviceAgentStatus) => void;
	onLog?: (entry: string) => void;
}

export interface DeviceAgentStatus {
	connected: boolean;
	relayWsUrl: string;
	lastHeartbeatAt?: string;
	lastError?: string;
}

export function createDeviceAgent(initialConfig: DeviceAgentConfig) {
	let config: DeviceAgentConfig = { ...initialConfig };
	let ws: WebSocket | null = null;
	let running = false;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
	let beaconHandle: { close: () => void } | null = null;
	let reconnectAttempt = 0;

	const status: DeviceAgentStatus = {
		connected: false,
		relayWsUrl: config.relayWsUrl,
	};

	const emitStatus = () => {
		config.onStatusChange?.({ ...status });
	};

	const log = (msg: string) => {
		config.onLog?.(`[agent] ${msg}`);
	};

	const sendJson = (payload: unknown) => {
		if (ws && ws.readyState === WebSocket.OPEN) {
			ws.send(JSON.stringify(payload));
		}
	};

	const sendCommandResult = (result: Omit<RelayCommandResultMessage, 'type'>) => {
		sendJson({
			type: 'command:result',
			...result,
		});
	};

	const sendHello = () => {
		const osInfo = detectOsInfo();
		const netInfo = getPrimaryNetworkInfo();
		const isRoaming = Boolean(config.roaming);
		const effectiveCapabilities: DeviceCapabilities = isRoaming
			? {
					...config.capabilities,
					wolBridge: false,
					lanScanner: false,
				}
			: config.capabilities;
		const hello: RelayDeviceHello = {
			type: 'device:hello',
			userId: config.userId,
			deviceId: config.deviceId,
			siteId: config.siteId,
			name: config.name,
			deviceType: config.deviceType,
			os: osInfo.os as DeviceOs,
			osVersion: osInfo.osVersion,
			macAddress: netInfo?.macAddress ?? '00:00:00:00:00:00',
			capabilities: effectiveCapabilities,
			powerPolicy: config.powerPolicy,
			roaming: isRoaming,
			deviceToken: config.deviceToken,
		};
		sendJson(hello);
	};

	const sendTelemetry = async () => {
		if (!ws || ws.readyState !== WebSocket.OPEN) return;
		try {
			const telemetry = await collectTelemetry();
			sendJson({
				type: 'device:telemetry',
				telemetry: {
					...telemetry,
					roaming: Boolean(config.roaming),
				},
			});
			status.lastHeartbeatAt = telemetry.timestamp;
			emitStatus();
		} catch (err) {
			log(`Telemetry error: ${err instanceof Error ? err.message : String(err)}`);
		}
	};

	const handleMessage = async (raw: string) => {
		let parsedJson: unknown;
		try {
			parsedJson = JSON.parse(raw);
		} catch {
			return;
		}

		const parsed = RelayServerToDeviceMessageSchema.safeParse(parsedJson);
		if (!parsed.success) return;
		const msg = parsed.data;

		if (msg.type === 'server:welcome') {
			log(`Connected to relay (${msg.connectedAt})`);
			return;
		}

		if (msg.type === 'command:wake') {
			if (!config.capabilities.wolBridge) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 403,
					error: 'WOL-Bridge capability is disabled on this device',
				});
				return;
			}

			try {
				const netInfo = getPrimaryNetworkInfo();
				const res = await sendMagicPacket(msg.macAddress, {
					broadcastIp: msg.broadcastIp || netInfo?.broadcastIp || '255.255.255.255',
					port: msg.port,
				});
				log(`Sent WOL Magic Packet to ${res.macAddress} via ${res.broadcastIp}:${res.port}`);
				sendCommandResult({
					requestId: msg.requestId,
					ok: true,
					data: res,
				});
			} catch (err) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 500,
					error: err instanceof Error ? err.message : 'Failed to send Magic Packet',
				});
			}
			return;
		}

		if (msg.type === 'command:power') {
			if (!config.capabilities.remotePower) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 403,
					error: 'Remote power control is disabled on this device',
				});
				return;
			}

			try {
				const res = await executePowerAction(msg.action, config.powerPolicy, {
					dryRun: config.dryRunPower,
				});
				log(`Executed power action: ${msg.action}`);
				sendCommandResult({
					requestId: msg.requestId,
					ok: true,
					data: res,
				});
			} catch (err) {
				const statusCode = err instanceof PowerPolicyDeniedError ? 403 : 500;
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode,
					error: err instanceof Error ? err.message : 'Power command failed',
				});
			}
			return;
		}

		if (msg.type === 'command:scan') {
			if (!config.capabilities.lanScanner && !config.capabilities.wolBridge) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 403,
					error: 'LAN scanner capability is disabled on this device',
				});
				return;
			}

			try {
				const netInfo = getPrimaryNetworkInfo();
				const devices = await scanLocalNetwork({
					timeoutMs: msg.timeoutMs,
					excludeMac: netInfo?.macAddress,
				});
				log(`LAN scan discovered ${devices.length} device(s)`);
				sendCommandResult({
					requestId: msg.requestId,
					ok: true,
					data: { devices },
				});
			} catch (err) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 500,
					error: err instanceof Error ? err.message : 'LAN scan failed',
				});
			}
			return;
		}

		if (msg.type === 'command:ping') {
			try {
				const results = await pingTargets(msg.targets);
				sendCommandResult({
					requestId: msg.requestId,
					ok: true,
					data: { results },
				});
			} catch (err) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 500,
					error: err instanceof Error ? err.message : 'Ping check failed',
				});
			}
		}
	};

	const connect = () => {
		if (!running) return;
		const baseUrl = config.relayWsUrl.replace(/\/+$/, '');
		const wsUrl = baseUrl.endsWith('/ws/device') ? baseUrl : `${baseUrl}/ws/device`;
		status.relayWsUrl = wsUrl;

		try {
			ws = new WebSocket(wsUrl);
		} catch (err) {
			status.connected = false;
			status.lastError = err instanceof Error ? err.message : 'Invalid relay URL';
			emitStatus();
			scheduleReconnect();
			return;
		}

		ws.on('open', () => {
			reconnectAttempt = 0;
			status.connected = true;
			status.lastError = undefined;
			emitStatus();
			sendHello();
			void sendTelemetry();

			if (heartbeatTimer) clearInterval(heartbeatTimer);
			heartbeatTimer = setInterval(() => {
				void sendTelemetry();
			}, config.heartbeatIntervalMs ?? 10_000);
		});

		ws.on('message', (data) => {
			void handleMessage(data.toString('utf8'));
		});

		ws.on('close', () => {
			status.connected = false;
			emitStatus();
			if (heartbeatTimer) {
				clearInterval(heartbeatTimer);
				heartbeatTimer = null;
			}
			scheduleReconnect();
		});

		ws.on('error', (err) => {
			status.lastError = err.message;
			emitStatus();
		});
	};

	const scheduleReconnect = () => {
		if (!running) return;
		if (reconnectTimer) clearTimeout(reconnectTimer);
		const delayMs = Math.min(30_000, 1500 * Math.pow(1.6, reconnectAttempt));
		reconnectAttempt += 1;
		reconnectTimer = setTimeout(connect, delayMs);
	};

	return {
		start() {
			if (running) return;
			running = true;

			if (config.enableBeacon !== false) {
				beaconHandle = startDiscoveryBeacon(() => {
					const osInfo = detectOsInfo();
					const netInfo = getPrimaryNetworkInfo();
					if (!netInfo) return null;
					return {
						deviceId: config.deviceId,
						name: config.name,
						hostname: osInfo.hostname,
						deviceType: config.deviceType,
						os: osInfo.os,
						osVersion: osInfo.osVersion,
						macAddress: netInfo.macAddress,
						lanIp: netInfo.lanIp,
					};
				});
			}

			connect();
		},

		stop() {
			running = false;
			if (reconnectTimer) {
				clearTimeout(reconnectTimer);
				reconnectTimer = null;
			}
			if (heartbeatTimer) {
				clearInterval(heartbeatTimer);
				heartbeatTimer = null;
			}
			if (beaconHandle) {
				beaconHandle.close();
				beaconHandle = null;
			}
			if (ws) {
				ws.close();
				ws = null;
			}
			status.connected = false;
			emitStatus();
		},

		updateConfig(partial: Partial<DeviceAgentConfig>) {
			const urlChanged = partial.relayWsUrl && partial.relayWsUrl !== config.relayWsUrl;
			config = { ...config, ...partial };
			if (urlChanged && running) {
				ws?.close();
			} else if (ws && ws.readyState === WebSocket.OPEN) {
				sendHello();
			}
		},

		getStatus(): DeviceAgentStatus {
			return { ...status };
		},
	};
}

export type DeviceAgent = ReturnType<typeof createDeviceAgent>;
