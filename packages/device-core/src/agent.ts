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
import { pollConsoles, sendPs3WebmanPower, wakePlayStation } from './playstation.js';
import { executePowerAction, PowerPolicyDeniedError } from './power.js';
import { collectTelemetry, detectCurrentNetworkFingerprint, detectLocalNetworkLinkInfo, detectOsInfo, getCachedLocalNetworkLinkInfo, getPrimaryNetworkInfo } from './telemetry.js';
import { resolveBridgeBroadcastIp, sendMagicPacket } from './wol-sender.js';

export interface DeviceAgentConfig {
	relayWsUrl: string;
	userId: string;
	deviceId: string;
	siteId: string;
	name: string;
	deviceType: DeviceType;
	deviceToken?: string;
	appVersion?: string;
	capabilities: DeviceCapabilities;
	powerPolicy: PowerPolicy;
	roaming?: boolean;
	heartbeatIntervalMs?: number;
	enableBeacon?: boolean;
	dryRunPower?: boolean;
	onRemoteUpdate?: () => Promise<{ ok: boolean; updated: boolean; message: string; fromCommit?: string; toCommit?: string }>;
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
			appVersion: config.appVersion,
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
				const effectiveBroadcast = resolveBridgeBroadcastIp(msg.broadcastIp, netInfo);
				const res = await sendMagicPacket(msg.macAddress, {
					broadcastIp: effectiveBroadcast,
					port: msg.port,
				});
				log(
					`Sent WOL Magic Packet to ${res.macAddress} via ${res.broadcastIp}:${res.port}` +
						(res.interfacesUsed && res.interfacesUsed.length > 0 ? ` [${res.interfacesUsed.join(', ')}]` : '') +
						(msg.broadcastIp && msg.broadcastIp !== effectiveBroadcast ? ` (overrode stale ${msg.broadcastIp})` : '')
				);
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
					subnet: msg.subnet,
				});
				log(`LAN scan${msg.subnet ? ` (${msg.subnet})` : ''} discovered ${devices.length} device(s)`);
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
			return;
		}

		if (msg.type === 'command:update') {
			if (!config.capabilities.remoteUpdate || !config.onRemoteUpdate) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 403,
					error: 'Remote self-update is disabled on this device',
				});
				return;
			}
			try {
				const res = await config.onRemoteUpdate();
				log(`Remote update triggered: ${res.message}`);
				sendCommandResult({
					requestId: msg.requestId,
					ok: res.ok,
					statusCode: res.ok ? 200 : 500,
					error: res.ok ? undefined : res.message,
					data: res,
				});
			} catch (err) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 500,
					error: err instanceof Error ? err.message : 'Remote update failed',
				});
			}
			return;
		}

		if (msg.type === 'command:console-wake') {
			if (!config.capabilities.wolBridge) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 403,
					error: 'WOL-Bridge capability is disabled on this device',
				});
				return;
			}
			if (msg.consolePlatform === 'ps3') {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 400,
					error: 'PS3 does not support network Wake-on-LAN',
				});
				return;
			}
			const res = await wakePlayStation(msg.ip, msg.consolePlatform, msg.psnCredential);
			sendCommandResult({
				requestId: msg.requestId,
				ok: res.ok,
				statusCode: res.ok ? 200 : 400,
				error: res.error,
				data: res,
			});
			return;
		}

		if (msg.type === 'command:console-power') {
			if (!config.capabilities.wolBridge) {
				sendCommandResult({
					requestId: msg.requestId,
					ok: false,
					statusCode: 403,
					error: 'LAN bridge capability is disabled on this device',
				});
				return;
			}
			if (msg.consolePlatform === 'ps3') {
				const res = await sendPs3WebmanPower(msg.ip, msg.action);
				sendCommandResult({
					requestId: msg.requestId,
					ok: res.ok,
					statusCode: res.ok ? 200 : 502,
					error: res.error,
					data: res,
				});
				return;
			}
			sendCommandResult({
				requestId: msg.requestId,
				ok: false,
				statusCode: 400,
				error: `Remote "${msg.action}" is not yet supported for ${msg.consolePlatform.toUpperCase()}`,
			});
			return;
		}

		if (msg.type === 'command:console-poll') {
			try {
				const results = await pollConsoles(msg.targets);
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
					error: err instanceof Error ? err.message : 'Console poll failed',
				});
			}
		}
	};

	const connect = () => {
		if (!running) return;
		const baseUrl = config.relayWsUrl.replace(/\/+$/, '');
		const wsUrl = baseUrl.endsWith('/ws/device') ? baseUrl : `${baseUrl}/ws/device`;
		status.relayWsUrl = wsUrl;

		let socket: WebSocket;
		try {
			socket = new WebSocket(wsUrl);
			ws = socket;
		} catch (err) {
			status.connected = false;
			status.lastError = err instanceof Error ? err.message : 'Invalid relay URL';
			emitStatus();
			scheduleReconnect();
			return;
		}

		socket.on('open', () => {
			if (ws !== socket) return;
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

		socket.on('message', (data) => {
			if (ws !== socket) return;
			void handleMessage(data.toString('utf8'));
		});

		socket.on('close', (code) => {
			if (ws !== socket) return;
			ws = null;
			status.connected = false;
			if (code === 4009) {
				status.lastError = 'Another Pulse instance is already connected for this device';
				log('Connection superseded (code 4009) — backing off 30s to avoid reconnect loop');
			}
			emitStatus();
			if (heartbeatTimer) {
				clearInterval(heartbeatTimer);
				heartbeatTimer = null;
			}
			scheduleReconnect(code === 4009 ? 30_000 : undefined);
		});

		socket.on('error', (err) => {
			if (ws !== socket) return;
			status.lastError = err.message;
			emitStatus();
		});
	};

	const scheduleReconnect = (overrideDelayMs?: number) => {
		if (!running) return;
		if (reconnectTimer) clearTimeout(reconnectTimer);
		const delayMs = overrideDelayMs ?? Math.min(30_000, 1500 * Math.pow(1.6, reconnectAttempt));
		reconnectAttempt += 1;
		reconnectTimer = setTimeout(connect, delayMs);
	};

	return {
		start() {
			if (running) return;
			running = true;

			if (config.enableBeacon !== false) {
				let lastKnownSsid: string | undefined;
				void detectLocalNetworkLinkInfo(true).catch(() => {});
				void detectCurrentNetworkFingerprint(true)
					.then((fp) => {
						lastKnownSsid = fp.ssid;
					})
					.catch(() => {});

				beaconHandle = startDiscoveryBeacon(() => {
					const osInfo = detectOsInfo();
					const netInfo = getPrimaryNetworkInfo();
					if (!netInfo) return null;
					const linkInfo = getCachedLocalNetworkLinkInfo();
					return {
						deviceId: config.deviceId,
						name: config.name,
						hostname: osInfo.hostname,
						deviceType: config.deviceType,
						os: osInfo.os,
						osVersion: osInfo.osVersion,
						macAddress: netInfo.macAddress,
						lanIp: netInfo.lanIp,
						connectionType: linkInfo.connectionType,
						ipAssignment: linkInfo.ipAssignment,
						dhcpServerIp: linkInfo.dhcpServerIp,
						ssid: linkInfo.connectionType === 'wifi' ? lastKnownSsid : undefined,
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
