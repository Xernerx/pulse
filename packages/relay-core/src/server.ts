import crypto from 'node:crypto';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { jwtVerify } from 'jose';
import type { RawData, WebSocket } from 'ws';
import {
	RelayClientToServerMessageSchema,
	RelayDeviceToServerMessageSchema,
	RelayDispatchRequestSchema,
	RelayPanelToServerMessageSchema,
	isPrivateLanIp,
	type DeviceCapabilities,
	type DeviceOs,
	type DeviceTelemetry,
	type DeviceType,
	type PanelServerTelemetry,
	type PowerAction,
	type PowerPolicy,
	type RelayCommandResultMessage,
	type RelayDevicePresence,
	type RelayPanelServerPresence,
	type RelayServerToClientMessage,
	type RelayServerToDeviceMessage,
	type RelayServerToPanelMessage,
} from '@xernerx/pulse-shared';

export type RelayTokenVerifier = (params: { id: string; userId: string; token: string }) => Promise<boolean> | boolean;

export interface RelayServerConfig {
	jwtSecret: string;
	internalSecret: string;
	cloudApiUrl?: string;
	verifyDeviceToken?: RelayTokenVerifier;
	verifyPanelToken?: RelayTokenVerifier;
	tokenCacheTtlMs?: number;
	commandTimeoutMs?: number;
	heartbeatIntervalMs?: number;
	deviceStaleTimeoutMs?: number;
	logger?: boolean;
}

interface ConnectedDevice {
	userId: string;
	deviceId: string;
	siteId: string;
	name: string;
	deviceType: DeviceType;
	os: DeviceOs;
	osVersion?: string;
	macAddress: string;
	capabilities: DeviceCapabilities;
	powerPolicy: PowerPolicy;
	roaming: boolean;
	appVersion?: string;
	socket: WebSocket;
	lastSeenAt: string;
	lastActivityAtMs: number;
	awaitingPong: boolean;
	telemetry?: DeviceTelemetry;
}

interface ConnectedPanelServer {
	userId: string;
	serverId: string;
	siteId?: string | null;
	name: string;
	hostname?: string;
	hostIp?: string;
	lanIp?: string;
	panelPort: number;
	panelPublicUrl?: string;
	appVersion?: string;
	socket: WebSocket;
	lastSeenAt: string;
	lastActivityAtMs: number;
	awaitingPong: boolean;
	telemetry?: PanelServerTelemetry;
}

interface ActivePanelStream {
	streamId: string;
	serverId: string;
	userId: string;
	clientSocket: WebSocket;
}

interface PendingCommand {
	resolve: (result: RelayCommandResultMessage) => void;
	timer: ReturnType<typeof setTimeout>;
}

function isPolicyAllowed(action: PowerAction, policy: PowerPolicy): boolean {
	switch (action) {
		case 'sleep':
			return policy.allowSleep;
		case 'restart':
			return policy.allowRestart;
		case 'shutdown':
			return policy.allowShutdown;
	}
}

export async function createRelayServer(config: RelayServerConfig): Promise<{
	app: FastifyInstance;
	start: (port: number, host?: string) => Promise<string>;
	stop: () => Promise<void>;
	getConnectedDevices: (userId?: string) => RelayDevicePresence[];
}> {
	const commandTimeoutMs = config.commandTimeoutMs ?? 8000;
	const heartbeatIntervalMs = config.heartbeatIntervalMs ?? 15_000;
	const deviceStaleTimeoutMs = config.deviceStaleTimeoutMs ?? 35_000;
	const tokenCacheTtlMs = config.tokenCacheTtlMs ?? 60_000;
	const jwtKey = new TextEncoder().encode(config.jwtSecret);
	const cloudApiBase = config.cloudApiUrl?.replace(/\/+$/, '');
	const verifiedTokenCache = new Map<string, number>();

	const verifyWithCloud = async (kind: 'device' | 'panel', id: string, userId: string, token: string): Promise<boolean> => {
		if (!cloudApiBase) return false;
		const tokenDigest = crypto.createHash('sha256').update(token).digest('hex');
		const cacheKey = `${kind}:${id}:${userId}:${tokenDigest}`;
		const cachedExpiry = verifiedTokenCache.get(cacheKey);
		if (cachedExpiry && cachedExpiry > Date.now()) {
			return true;
		}
		if (cachedExpiry) {
			verifiedTokenCache.delete(cacheKey);
		}
		try {
			const res = await fetch(`${cloudApiBase}/api/internal/verify-token`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'x-relay-secret': config.internalSecret,
				},
				body: JSON.stringify({ kind, id, userId, token }),
				signal: AbortSignal.timeout(5_000),
			});
			if (!res.ok) return false;
			const data = (await res.json().catch(() => ({}))) as { valid?: boolean };
			if (data.valid === true) {
				verifiedTokenCache.set(cacheKey, Date.now() + tokenCacheTtlMs);
				if (verifiedTokenCache.size > 2000) {
					const now = Date.now();
					for (const [k, exp] of verifiedTokenCache.entries()) {
						if (exp <= now) verifiedTokenCache.delete(k);
					}
				}
				return true;
			}
			return false;
		} catch {
			return false;
		}
	};

	const verifyDeviceAuth = async (params: { id: string; userId: string; token?: string }): Promise<boolean> => {
		if (!params.token || typeof params.token !== 'string' || params.token.trim().length === 0) {
			return false;
		}
		if (config.verifyDeviceToken) {
			return Boolean(await config.verifyDeviceToken({ id: params.id, userId: params.userId, token: params.token }));
		}
		return verifyWithCloud('device', params.id, params.userId, params.token);
	};

	const verifyPanelAuth = async (params: { id: string; userId: string; token?: string }): Promise<boolean> => {
		if (!params.token || typeof params.token !== 'string' || params.token.trim().length === 0) {
			return false;
		}
		if (config.verifyPanelToken) {
			return Boolean(await config.verifyPanelToken({ id: params.id, userId: params.userId, token: params.token }));
		}
		return verifyWithCloud('panel', params.id, params.userId, params.token);
	};

	const devices = new Map<string, ConnectedDevice>();
	const panelServers = new Map<string, ConnectedPanelServer>();
	const activePanelStreams = new Map<string, ActivePanelStream>();
	const clientsByUser = new Map<string, Set<WebSocket>>();
	const clientMissedPongs = new WeakMap<WebSocket, number>();
	const pendingCommands = new Map<string, PendingCommand>();

	const toPresence = (dev: ConnectedDevice, online = true): RelayDevicePresence => ({
		deviceId: dev.deviceId,
		siteId: dev.siteId,
		online,
		roaming: dev.roaming,
		appVersion: dev.appVersion,
		lastSeenAt: dev.lastSeenAt,
		capabilities: dev.capabilities,
		powerPolicy: dev.powerPolicy,
		telemetry: dev.telemetry,
	});

	const toServerPresence = (srv: ConnectedPanelServer, online = true): RelayPanelServerPresence => ({
		serverId: srv.serverId,
		siteId: srv.siteId ?? null,
		online,
		appVersion: srv.appVersion,
		panelPort: srv.panelPort,
		panelPublicUrl: srv.panelPublicUrl,
		hostIp: srv.hostIp,
		lanIp: srv.lanIp ?? srv.telemetry?.lanIp,
		lastSeenAt: srv.lastSeenAt,
		telemetry: srv.telemetry,
	});

	const sendToUserClients = (userId: string, payload: RelayServerToClientMessage) => {
		const sockets = clientsByUser.get(userId);
		if (!sockets || sockets.size === 0) return;
		const raw = JSON.stringify(payload);
		for (const sock of sockets) {
			if (sock.readyState === 1) {
				sock.send(raw);
			}
		}
	};

	const evictDevice = (deviceId: string, expectedSocket?: WebSocket) => {
		const current = devices.get(deviceId);
		if (!current) return;
		if (expectedSocket && current.socket !== expectedSocket) return;
		devices.delete(deviceId);
		sendToUserClients(current.userId, {
			type: 'presence:update',
			device: toPresence(current, false),
		});
	};

	const evictPanelServer = (serverId: string, expectedSocket?: WebSocket) => {
		const current = panelServers.get(serverId);
		if (!current) return;
		if (expectedSocket && current.socket !== expectedSocket) return;
		panelServers.delete(serverId);
		for (const [streamId, st] of Array.from(activePanelStreams.entries())) {
			if (st.serverId === serverId) {
				activePanelStreams.delete(streamId);
				if (st.clientSocket.readyState === 1) {
					st.clientSocket.send(JSON.stringify({ type: 'panel:stream-end', streamId, error: 'Server disconnected' }));
				}
			}
		}
		sendToUserClients(current.userId, {
			type: 'server:presence:update',
			server: toServerPresence(current, false),
		});
	};

	// Keep WebSocket connections alive behind proxies/Cloudflare Tunnel AND actively evict
	// half-open/zombie sockets (e.g. sleeping or powered-off PCs that never sent a TCP FIN).
	const keepaliveTimer = setInterval(() => {
		const nowMs = Date.now();
		for (const dev of Array.from(devices.values())) {
			const isStale = dev.awaitingPong || nowMs - dev.lastActivityAtMs > deviceStaleTimeoutMs;
			if (dev.socket.readyState !== 1 || isStale) {
				try {
					dev.socket.terminate();
				} catch {
					// ignore
				}
				evictDevice(dev.deviceId, dev.socket);
				continue;
			}
			dev.awaitingPong = true;
			try {
				dev.socket.ping();
			} catch {
				evictDevice(dev.deviceId, dev.socket);
			}
		}

		for (const srv of Array.from(panelServers.values())) {
			const isStale = srv.awaitingPong || nowMs - srv.lastActivityAtMs > deviceStaleTimeoutMs;
			if (srv.socket.readyState !== 1 || isStale) {
				try {
					srv.socket.terminate();
				} catch {
					// ignore
				}
				evictPanelServer(srv.serverId, srv.socket);
				continue;
			}
			srv.awaitingPong = true;
			try {
				srv.socket.ping();
			} catch {
				evictPanelServer(srv.serverId, srv.socket);
			}
		}

		for (const [userId, sockets] of Array.from(clientsByUser.entries())) {
			for (const sock of Array.from(sockets)) {
				const missed = clientMissedPongs.get(sock) ?? 0;
				if (sock.readyState !== 1 || missed >= 2) {
					try {
						sock.terminate();
					} catch {
						// ignore
					}
					sockets.delete(sock);
					continue;
				}
				clientMissedPongs.set(sock, missed + 1);
				try {
					sock.ping();
				} catch {
					sockets.delete(sock);
				}
			}
			if (sockets.size === 0) {
				clientsByUser.delete(userId);
			}
		}
	}, heartbeatIntervalMs);
	keepaliveTimer.unref?.();

	const app = Fastify({ logger: config.logger ?? false });
	await app.register(cors, { origin: true });
	await app.register(websocket);

	const sendCommandToDevice = (
		device: ConnectedDevice,
		message: RelayServerToDeviceMessage,
		requestId: string,
		timeoutOverrideMs?: number
	): Promise<RelayCommandResultMessage> => {
		const timeout = timeoutOverrideMs ?? commandTimeoutMs;
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				pendingCommands.delete(requestId);
				resolve({
					type: 'command:result',
					requestId,
					ok: false,
					statusCode: 504,
					error: `Bridge/device "${device.name}" timed out`,
				});
			}, timeout);

			pendingCommands.set(requestId, { resolve, timer });

			if (device.socket.readyState !== 1) {
				clearTimeout(timer);
				pendingCommands.delete(requestId);
				resolve({
					type: 'command:result',
					requestId,
					ok: false,
					statusCode: 503,
					error: `Device "${device.name}" socket is not open`,
				});
				return;
			}

			device.socket.send(JSON.stringify(message));
		});
	};

	const sendCommandToPanel = (server: ConnectedPanelServer, message: RelayServerToPanelMessage, requestId: string, timeoutOverrideMs?: number): Promise<RelayCommandResultMessage> => {
		const timeout = timeoutOverrideMs ?? Math.max(commandTimeoutMs, 15_000);
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				pendingCommands.delete(requestId);
				resolve({
					type: 'command:result',
					requestId,
					ok: false,
					statusCode: 504,
					error: `Panel server "${server.name}" timed out`,
				});
			}, timeout);

			pendingCommands.set(requestId, { resolve, timer });

			if (server.socket.readyState !== 1) {
				clearTimeout(timer);
				pendingCommands.delete(requestId);
				resolve({
					type: 'command:result',
					requestId,
					ok: false,
					statusCode: 503,
					error: `Panel server "${server.name}" socket is not open`,
				});
				return;
			}

			server.socket.send(JSON.stringify(message));
		});
	};

	const verifyInternalSecret = (headerValue: unknown): boolean => {
		if (typeof headerValue !== 'string') return false;
		const a = Buffer.from(headerValue, 'utf8');
		const b = Buffer.from(config.internalSecret, 'utf8');
		if (a.length !== b.length) return false;
		return crypto.timingSafeEqual(a, b);
	};

	app.get('/health', async () => {
		let clientCount = 0;
		for (const set of clientsByUser.values()) clientCount += set.size;
		return {
			ok: true,
			service: 'xernerx-pulse-relay',
			connectedDevices: devices.size,
			connectedServers: panelServers.size,
			connectedClients: clientCount,
			timestamp: new Date().toISOString(),
		};
	});

	app.get('/ws/device', { websocket: true }, (socket) => {
		let registeredDeviceId: string | null = null;
		let authenticating = false;

		socket.on('pong', () => {
			if (!registeredDeviceId) return;
			const dev = devices.get(registeredDeviceId);
			if (dev && dev.socket === socket) {
				// Only clear awaitingPong — do NOT refresh lastActivityAtMs here so
				// proxy-synthesized pongs (e.g. Cloudflare Tunnel) cannot keep a dead PC online forever.
				dev.awaitingPong = false;
			}
		});

		socket.on('message', async (rawData: RawData) => {
			let json: unknown;
			try {
				json = JSON.parse(rawData.toString('utf8'));
			} catch {
				return;
			}

			const parsed = RelayDeviceToServerMessageSchema.safeParse(json);
			if (!parsed.success) return;
			const msg = parsed.data;

			if (msg.type === 'device:hello') {
				if (authenticating) return;
				authenticating = true;
				try {
					const valid = await verifyDeviceAuth({
						id: msg.deviceId,
						userId: msg.userId,
						token: msg.deviceToken,
					});
					if (!valid) {
						try {
							socket.close(4001, 'Invalid or missing device token');
						} catch {
							// ignore
						}
						return;
					}
					if (socket.readyState !== 1) return;

					const now = new Date().toISOString();
					const existing = devices.get(msg.deviceId);
					if (existing && existing.socket !== socket) {
						try {
							existing.socket.close(4009, 'Superseded by another connection');
						} catch {
							// ignore
						}
					}

					const connected: ConnectedDevice = {
						userId: msg.userId,
						deviceId: msg.deviceId,
						siteId: msg.siteId,
						name: msg.name,
						deviceType: msg.deviceType,
						os: msg.os,
						osVersion: msg.osVersion,
						macAddress: msg.macAddress,
						capabilities: msg.capabilities,
						powerPolicy: msg.powerPolicy,
						roaming: Boolean(msg.roaming),
						appVersion: msg.appVersion,
						socket,
						lastSeenAt: now,
						lastActivityAtMs: Date.now(),
						awaitingPong: false,
						telemetry: existing?.telemetry,
					};

					devices.set(msg.deviceId, connected);
					registeredDeviceId = msg.deviceId;

					socket.send(
						JSON.stringify({
							type: 'server:welcome',
							connectedAt: now,
						} satisfies RelayServerToDeviceMessage)
					);

					sendToUserClients(msg.userId, {
						type: 'presence:update',
						device: toPresence(connected, true),
					});
				} finally {
					authenticating = false;
				}
				return;
			}

			if (msg.type === 'device:telemetry') {
				if (!registeredDeviceId) return;
				const dev = devices.get(registeredDeviceId);
				if (!dev) return;
				dev.telemetry = msg.telemetry;
				if (typeof msg.telemetry.roaming === 'boolean') {
					dev.roaming = msg.telemetry.roaming;
				}
				dev.lastSeenAt = new Date().toISOString();
				dev.lastActivityAtMs = Date.now();
				dev.awaitingPong = false;
				sendToUserClients(dev.userId, {
					type: 'presence:update',
					device: toPresence(dev, true),
				});
				return;
			}

			if (msg.type === 'command:result') {
				if (registeredDeviceId) {
					const dev = devices.get(registeredDeviceId);
					if (dev && dev.socket === socket) {
						dev.lastActivityAtMs = Date.now();
						dev.awaitingPong = false;
					}
				}
				const pending = pendingCommands.get(msg.requestId);
				if (pending) {
					clearTimeout(pending.timer);
					pendingCommands.delete(msg.requestId);
					pending.resolve(msg);
				}
			}
		});

		socket.on('error', () => {
			if (!registeredDeviceId) return;
			evictDevice(registeredDeviceId, socket);
		});

		socket.on('close', () => {
			if (!registeredDeviceId) return;
			evictDevice(registeredDeviceId, socket);
		});
	});

	app.get('/ws/panel', { websocket: true }, (socket) => {
		let registeredServerId: string | null = null;
		let authenticating = false;

		socket.on('pong', () => {
			if (!registeredServerId) return;
			const srv = panelServers.get(registeredServerId);
			if (srv && srv.socket === socket) {
				srv.awaitingPong = false;
			}
		});

		socket.on('message', async (rawData: RawData) => {
			let json: unknown;
			try {
				json = JSON.parse(rawData.toString('utf8'));
			} catch {
				return;
			}

			const parsed = RelayPanelToServerMessageSchema.safeParse(json);
			if (!parsed.success) return;
			const msg = parsed.data;

			if (msg.type === 'panel:hello') {
				if (authenticating) return;
				authenticating = true;
				try {
					const valid = await verifyPanelAuth({
						id: msg.serverId,
						userId: msg.userId,
						token: msg.serverToken,
					});
					if (!valid) {
						try {
							socket.close(4001, 'Invalid or missing server token');
						} catch {
							// ignore
						}
						return;
					}
					if (socket.readyState !== 1) return;

					const now = new Date().toISOString();
					const existing = panelServers.get(msg.serverId);
					if (existing && existing.socket !== socket) {
						try {
							existing.socket.close(4009, 'Superseded by another panel connection');
						} catch {
							// ignore
						}
					}

					const connected: ConnectedPanelServer = {
						userId: msg.userId,
						serverId: msg.serverId,
						siteId: msg.siteId ?? null,
						name: msg.name,
						hostname: msg.hostname,
						hostIp: msg.hostIp,
						lanIp: msg.lanIp,
						panelPort: msg.panelPort || 4060,
						panelPublicUrl: msg.panelPublicUrl,
						appVersion: msg.appVersion,
						socket,
						lastSeenAt: now,
						lastActivityAtMs: Date.now(),
						awaitingPong: false,
						telemetry: existing?.telemetry,
					};

					panelServers.set(msg.serverId, connected);
					registeredServerId = msg.serverId;

					socket.send(
						JSON.stringify({
							type: 'server:welcome',
							connectedAt: now,
						} satisfies RelayServerToPanelMessage)
					);

					sendToUserClients(msg.userId, {
						type: 'server:presence:update',
						server: toServerPresence(connected, true),
					});
				} finally {
					authenticating = false;
				}
				return;
			}

			if (msg.type === 'panel:telemetry') {
				if (!registeredServerId) return;
				const srv = panelServers.get(registeredServerId);
				if (!srv) return;
				srv.telemetry = msg.telemetry;
				srv.lastSeenAt = new Date().toISOString();
				srv.lastActivityAtMs = Date.now();
				srv.awaitingPong = false;
				sendToUserClients(srv.userId, {
					type: 'server:presence:update',
					server: toServerPresence(srv, true),
				});
				return;
			}

			if (msg.type === 'command:result') {
				if (registeredServerId) {
					const srv = panelServers.get(registeredServerId);
					if (srv && srv.socket === socket) {
						srv.lastActivityAtMs = Date.now();
						srv.awaitingPong = false;
					}
				}
				const pending = pendingCommands.get(msg.requestId);
				if (pending) {
					clearTimeout(pending.timer);
					pendingCommands.delete(msg.requestId);
					pending.resolve(msg);
				}
				return;
			}

			if (msg.type === 'panel:stream-chunk') {
				const st = activePanelStreams.get(msg.streamId);
				if (st && st.serverId === registeredServerId && st.clientSocket.readyState === 1) {
					st.clientSocket.send(JSON.stringify(msg));
				}
				return;
			}

			if (msg.type === 'panel:stream-end') {
				const st = activePanelStreams.get(msg.streamId);
				if (st && st.serverId === registeredServerId) {
					activePanelStreams.delete(msg.streamId);
					if (st.clientSocket.readyState === 1) {
						st.clientSocket.send(JSON.stringify(msg));
					}
				}
			}
		});

		socket.on('error', () => {
			if (!registeredServerId) return;
			evictPanelServer(registeredServerId, socket);
		});

		socket.on('close', () => {
			if (!registeredServerId) return;
			evictPanelServer(registeredServerId, socket);
		});
	});

	app.get('/ws/client', { websocket: true }, async (socket, req) => {
		const query = req.query as { token?: string } | undefined;
		const authHeader = req.headers.authorization;
		const token = query?.token || (typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined);

		if (!token) {
			socket.close(4001, 'Missing auth token');
			return;
		}

		let userId: string;
		try {
			const { payload } = await jwtVerify(token, jwtKey);
			if (!payload.sub || typeof payload.sub !== 'string') {
				socket.close(4001, 'Invalid token subject');
				return;
			}
			userId = payload.sub;
		} catch {
			socket.close(4001, 'Invalid auth token');
			return;
		}

		let userSet = clientsByUser.get(userId);
		if (!userSet) {
			userSet = new Set();
			clientsByUser.set(userId, userSet);
		}
		userSet.add(socket);
		clientMissedPongs.set(socket, 0);
		socket.on('pong', () => {
			clientMissedPongs.set(socket, 0);
		});

		const snapshot: RelayDevicePresence[] = [];
		for (const dev of devices.values()) {
			if (dev.userId === userId) {
				snapshot.push(toPresence(dev, true));
			}
		}

		socket.send(
			JSON.stringify({
				type: 'presence:snapshot',
				devices: snapshot,
			} satisfies RelayServerToClientMessage)
		);

		const serverSnapshot: RelayPanelServerPresence[] = [];
		for (const srv of panelServers.values()) {
			if (srv.userId === userId) {
				serverSnapshot.push(toServerPresence(srv, true));
			}
		}
		socket.send(
			JSON.stringify({
				type: 'server:presence:snapshot',
				servers: serverSnapshot,
			} satisfies RelayServerToClientMessage)
		);

		socket.on('message', (rawData: RawData) => {
			let json: unknown;
			try {
				json = JSON.parse(rawData.toString('utf8'));
			} catch {
				return;
			}
			const parsed = RelayClientToServerMessageSchema.safeParse(json);
			if (!parsed.success) return;
			const msg = parsed.data;

			if (msg.type === 'panel:stream-subscribe') {
				const target = panelServers.get(msg.targetServerId);
				if (!target || target.userId !== userId || target.socket.readyState !== 1) {
					socket.send(
						JSON.stringify({
							type: 'panel:stream-end',
							streamId: msg.streamId,
							error: 'Target Panel server is offline',
						} satisfies RelayServerToClientMessage)
					);
					return;
				}
				activePanelStreams.set(msg.streamId, {
					streamId: msg.streamId,
					serverId: target.serverId,
					userId,
					clientSocket: socket,
				});
				target.socket.send(
					JSON.stringify({
						type: 'panel:stream-open',
						streamId: msg.streamId,
						channel: msg.channel,
						params: msg.params,
					} satisfies RelayServerToPanelMessage)
				);
				return;
			}

			if (msg.type === 'panel:stream-unsubscribe') {
				const st = activePanelStreams.get(msg.streamId);
				if (st && st.clientSocket === socket) {
					activePanelStreams.delete(msg.streamId);
					const target = panelServers.get(st.serverId);
					if (target && target.socket.readyState === 1) {
						target.socket.send(JSON.stringify({ type: 'panel:stream-close', streamId: msg.streamId } satisfies RelayServerToPanelMessage));
					}
				}
			}
		});

		socket.on('close', () => {
			for (const [streamId, st] of Array.from(activePanelStreams.entries())) {
				if (st.clientSocket === socket) {
					activePanelStreams.delete(streamId);
					const target = panelServers.get(st.serverId);
					if (target && target.socket.readyState === 1) {
						target.socket.send(JSON.stringify({ type: 'panel:stream-close', streamId } satisfies RelayServerToPanelMessage));
					}
				}
			}
			const set = clientsByUser.get(userId);
			if (set) {
				set.delete(socket);
				if (set.size === 0) {
					clientsByUser.delete(userId);
				}
			}
		});
	});

	app.get('/internal/presence', async (req, reply) => {
		if (!verifyInternalSecret(req.headers['x-relay-secret'])) {
			return reply.code(401).send({ ok: false, error: 'Unauthorized internal request' });
		}
		const query = req.query as { userId?: string } | undefined;
		const list: RelayDevicePresence[] = [];
		for (const dev of devices.values()) {
			if (!query?.userId || dev.userId === query.userId) {
				list.push(toPresence(dev, true));
			}
		}
		const servers: RelayPanelServerPresence[] = [];
		for (const srv of panelServers.values()) {
			if (!query?.userId || srv.userId === query.userId) {
				servers.push(toServerPresence(srv, true));
			}
		}
		return { ok: true, devices: list, servers };
	});

	app.post('/internal/dispatch', async (req, reply) => {
		if (!verifyInternalSecret(req.headers['x-relay-secret'])) {
			return reply.code(401).send({ ok: false, error: 'Unauthorized internal request' });
		}

		const parsed = RelayDispatchRequestSchema.safeParse(req.body);
		if (!parsed.success) {
			return reply.code(400).send({
				ok: false,
				error: 'Invalid dispatch payload',
				details: parsed.error.flatten(),
			});
		}

		const payload = parsed.data;

		if (payload.command === 'wake') {
			const candidates = Array.from(devices.values()).filter(
				(d) => d.userId === payload.userId && d.siteId === payload.siteId && !d.roaming && d.capabilities.wolBridge && d.deviceId !== payload.targetDeviceId
			);

			const requestedPrefix = payload.broadcastIp?.trim().split('.').slice(0, 3).join('.');
			const scoreBridge = (d: ConnectedDevice): number => {
				let score = 0;
				if (payload.preferredBridgeDeviceId && d.deviceId === payload.preferredBridgeDeviceId) score += 100;
				const lanIp = d.telemetry?.lanIp?.trim();
				if (lanIp) {
					if (isPrivateLanIp(lanIp)) score += 20;
					if (requestedPrefix && requestedPrefix !== '255.255.255' && lanIp.startsWith(`${requestedPrefix}.`)) {
						score += 40;
					}
				}
				return score;
			};
			candidates.sort((a, b) => scoreBridge(b) - scoreBridge(a));

			if (candidates.length === 0) {
				return reply.code(503).send({
					ok: false,
					statusCode: 503,
					error: 'No online WOL-Bridge device available on this site',
				});
			}

			// Fan out in parallel to ALL online non-roaming WOL bridges on this site.
			// UDP Magic Packets have no ACK, so stopping at the first bridge returning ok=true
			// would silently drop the wake whenever a cloud/other-subnet/virtual-NIC bridge answers first.
			const outcomes = await Promise.all(
				candidates.map(async (bridge) => {
					const requestId = crypto.randomUUID();
					const result = await sendCommandToDevice(
						bridge,
						{
							type: 'command:wake',
							requestId,
							macAddress: payload.macAddress,
							broadcastIp: payload.broadcastIp,
							port: 9,
						},
						requestId
					);
					return { bridge, result };
				})
			);

			const succeeded = outcomes.filter((o) => o.result.ok);
			if (succeeded.length > 0) {
				const primary = succeeded[0]!;
				return {
					ok: true,
					bridgeDeviceId: primary.bridge.deviceId,
					bridgeDeviceIds: succeeded.map((s) => s.bridge.deviceId),
					bridgeNames: succeeded.map((s) => s.bridge.name),
					attempts: candidates.length,
					data: primary.result.data,
				};
			}

			const lastError = outcomes[outcomes.length - 1]?.result.error || 'All WOL bridges failed';
			return reply.code(502).send({
				ok: false,
				statusCode: 502,
				attempts: candidates.length,
				error: lastError,
			});
		}

		if (payload.command === 'power') {
			const target = devices.get(payload.targetDeviceId);
			if (!target || target.userId !== payload.userId) {
				return reply.code(404).send({
					ok: false,
					statusCode: 404,
					error: 'Target device is offline or not connected to the relay',
				});
			}

			if (!target.capabilities.remotePower) {
				return reply.code(403).send({
					ok: false,
					statusCode: 403,
					error: 'Remote power control is disabled on this device',
				});
			}

			if (!isPolicyAllowed(payload.action, target.powerPolicy)) {
				return reply.code(403).send({
					ok: false,
					statusCode: 403,
					error: `Power action "${payload.action}" is blocked by device powerPolicy`,
				});
			}

			const requestId = crypto.randomUUID();
			const result = await sendCommandToDevice(
				target,
				{
					type: 'command:power',
					requestId,
					action: payload.action,
				},
				requestId
			);

			if (!result.ok) {
				const code = result.statusCode ?? 500;
				return reply.code(code).send({
					ok: false,
					statusCode: code,
					error: result.error ?? 'Power action failed',
				});
			}

			return {
				ok: true,
				data: result.data,
			};
		}

		if (payload.command === 'scan') {
			const candidates = Array.from(devices.values()).filter(
				(d) => d.userId === payload.userId && d.siteId === payload.siteId && !d.roaming && (d.capabilities.lanScanner || d.capabilities.wolBridge)
			);

			if (payload.preferredBridgeDeviceId) {
				candidates.sort((a, b) => {
					if (a.deviceId === payload.preferredBridgeDeviceId) return -1;
					if (b.deviceId === payload.preferredBridgeDeviceId) return 1;
					return 0;
				});
			}

			if (candidates.length === 0) {
				return reply.code(503).send({
					ok: false,
					statusCode: 503,
					error: 'No online LAN scanner bridge available on this site',
				});
			}

			let lastError = 'LAN scan failed on all site bridges';
			const scanTimeoutMs = payload.timeoutMs ?? (payload.subnet ? 22_000 : 3500);
			const waitTimeoutMs = payload.subnet ? Math.max(scanTimeoutMs + 5_000, commandTimeoutMs) : undefined;
			for (const bridge of candidates) {
				const requestId = crypto.randomUUID();
				const result = await sendCommandToDevice(
					bridge,
					{
						type: 'command:scan',
						requestId,
						timeoutMs: scanTimeoutMs,
						...(payload.subnet ? { subnet: payload.subnet } : {}),
					},
					requestId,
					waitTimeoutMs
				);
				if (result.ok) {
					return {
						ok: true,
						bridgeDeviceId: bridge.deviceId,
						data: result.data,
					};
				}
				lastError = result.error || lastError;
			}

			return reply.code(502).send({
				ok: false,
				statusCode: 502,
				error: lastError,
			});
		}

		if (payload.command === 'ping') {
			const candidates = Array.from(devices.values()).filter(
				(d) => d.userId === payload.userId && d.siteId === payload.siteId && !d.roaming && (d.capabilities.wolBridge || d.capabilities.lanScanner)
			);

			if (candidates.length === 0) {
				return reply.code(503).send({
					ok: false,
					statusCode: 503,
					error: 'No online bridge available to ping generic devices on this site',
				});
			}

			let lastError = 'Ping command failed on all site bridges';
			for (const bridge of candidates) {
				const requestId = crypto.randomUUID();
				const result = await sendCommandToDevice(
					bridge,
					{
						type: 'command:ping',
						requestId,
						targets: payload.targets,
					},
					requestId
				);

				if (result.ok) {
					return {
						ok: true,
						bridgeDeviceId: bridge.deviceId,
						data: result.data,
					};
				}
				lastError = result.error || lastError;
			}

			return reply.code(502).send({
				ok: false,
				statusCode: 502,
				error: lastError,
			});
		}

		if (payload.command === 'console-wake' || payload.command === 'console-power' || payload.command === 'console-poll') {
			const bridge = Array.from(devices.values()).find(
				(d) => d.userId === payload.userId && d.siteId === payload.siteId && !d.roaming && (d.capabilities.wolBridge || d.capabilities.lanScanner)
			);

			if (!bridge) {
				return reply.code(503).send({
					ok: false,
					statusCode: 503,
					error: 'No online LAN bridge available on this site for console control',
				});
			}

			const requestId = crypto.randomUUID();
			const message: RelayServerToDeviceMessage =
				payload.command === 'console-wake'
					? {
							type: 'command:console-wake',
							requestId,
							ip: payload.ip,
							consolePlatform: payload.consolePlatform,
							psnCredential: payload.psnCredential,
						}
					: payload.command === 'console-power'
						? {
								type: 'command:console-power',
								requestId,
								ip: payload.ip,
								consolePlatform: payload.consolePlatform,
								action: payload.action,
								psnCredential: payload.psnCredential,
							}
						: {
								type: 'command:console-poll',
								requestId,
								targets: payload.targets,
							};

			const result = await sendCommandToDevice(bridge, message, requestId);
			if (!result.ok) {
				return reply.code(result.statusCode ?? 502).send({
					ok: false,
					error: result.error ?? `Console command "${payload.command}" failed`,
				});
			}

			return {
				ok: true,
				bridgeDeviceId: bridge.deviceId,
				data: result.data,
			};
		}

		if (payload.command === 'update') {
			const target = devices.get(payload.targetDeviceId);
			if (!target || target.userId !== payload.userId) {
				return reply.code(404).send({
					ok: false,
					statusCode: 404,
					error: 'Target headless server is offline or not connected to the relay',
				});
			}

			if (!target.capabilities.remoteUpdate) {
				return reply.code(403).send({
					ok: false,
					statusCode: 403,
					error: 'Remote self-update is not enabled on this device',
				});
			}

			const requestId = crypto.randomUUID();
			const result = await sendCommandToDevice(
				target,
				{
					type: 'command:update',
					requestId,
				},
				requestId
			);

			if (!result.ok) {
				const code = result.statusCode ?? 500;
				return reply.code(code).send({
					ok: false,
					statusCode: code,
					error: result.error ?? 'Remote update failed',
				});
			}

			return {
				ok: true,
				data: result.data,
			};
		}

		if (payload.command === 'panel-rpc') {
			const target = panelServers.get(payload.targetServerId);
			if (!target || target.userId !== payload.userId) {
				return reply.code(404).send({
					ok: false,
					statusCode: 404,
					error: 'Target Panel server is offline or not connected to the relay',
				});
			}

			const requestId = crypto.randomUUID();
			const result = await sendCommandToPanel(
				target,
				{
					type: 'command:panel-rpc',
					requestId,
					method: payload.method,
					path: payload.path,
					query: payload.query,
					body: payload.body,
				},
				requestId,
				payload.timeoutMs
			);

			if (!result.ok) {
				const code = result.statusCode ?? 502;
				return reply.code(code).send({
					ok: false,
					statusCode: code,
					error: result.error ?? 'Panel RPC failed',
					data: result.data,
				});
			}

			return {
				ok: true,
				statusCode: result.statusCode ?? 200,
				data: result.data,
			};
		}

		return reply.code(400).send({ ok: false, error: 'Unsupported command' });
	});

	return {
		app,
		async start(port: number, host = '0.0.0.0'): Promise<string> {
			return app.listen({ port, host });
		},
		async stop(): Promise<void> {
			clearInterval(keepaliveTimer);
			for (const pending of pendingCommands.values()) {
				clearTimeout(pending.timer);
			}
			pendingCommands.clear();
			await app.close();
		},
		getConnectedDevices(userId?: string): RelayDevicePresence[] {
			const out: RelayDevicePresence[] = [];
			for (const dev of devices.values()) {
				if (!userId || dev.userId === userId) {
					out.push(toPresence(dev, true));
				}
			}
			return out;
		},
	};
}
