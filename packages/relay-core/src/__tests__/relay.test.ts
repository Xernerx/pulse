import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createRelayServer } from '../server.js';

const JWT_SECRET = 'test-pulse-jwt-secret-key-1234567890';
const INTERNAL_SECRET = 'test-pulse-internal-secret';

async function connectMockDevice(
	wsBaseUrl: string,
	hello: {
		userId: string;
		deviceId: string;
		siteId: string;
		name: string;
		deviceType: 'workstation' | 'server';
		os: 'windows' | 'linux';
		macAddress: string;
		appVersion?: string;
		capabilities: {
			wolBridge: boolean;
			lanScanner: boolean;
			remotePower: boolean;
			autostart: boolean;
			wolConfigured: boolean;
		};
		powerPolicy: {
			allowSleep: boolean;
			allowRestart: boolean;
			allowShutdown: boolean;
		};
	},
	onCommand: (msg: Record<string, unknown>, ws: WebSocket) => void
): Promise<WebSocket> {
	const ws = new WebSocket(`${wsBaseUrl}/ws/device`);

	await new Promise<void>((resolve, reject) => {
		ws.once('error', reject);
		ws.once('open', () => {
			ws.send(
				JSON.stringify({
					type: 'device:hello',
					...hello,
				})
			);
		});
		ws.on('message', (data) => {
			const msg = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
			if (msg.type === 'server:welcome') {
				resolve();
			} else {
				onCommand(msg, ws);
			}
		});
	});

	return ws;
}

describe('Relay Core multi-site bridge dispatch & policy enforcement', () => {
	let relay: Awaited<ReturnType<typeof createRelayServer>>;
	let baseUrl: string;
	let wsBaseUrl: string;

	beforeAll(async () => {
		relay = await createRelayServer({
			jwtSecret: JWT_SECRET,
			internalSecret: INTERNAL_SECRET,
			commandTimeoutMs: 1500,
		});
		const addr = await relay.start(0, '127.0.0.1');
		baseUrl = addr;
		wsBaseUrl = addr.replace('http://', 'ws://');
	});

	afterAll(async () => {
		await relay.stop();
	});

	it('dispatches WOL to a site bridge and falls back automatically to a 2nd bridge on failure', async () => {
		const bridge1 = await connectMockDevice(
			wsBaseUrl,
			{
				userId: 'user-dummi',
				deviceId: 'dev-bridge-1',
				siteId: 'site-home',
				name: 'POWERDUMMINI',
				deviceType: 'workstation',
				os: 'windows',
				macAddress: 'C8:7F:54:CE:8B:4F',
				capabilities: {
					wolBridge: true,
					lanScanner: true,
					remotePower: true,
					autostart: true,
					wolConfigured: true,
				},
				powerPolicy: { allowSleep: true, allowRestart: true, allowShutdown: true },
			},
			(msg, ws) => {
				if (msg.type === 'command:wake') {
					ws.send(
						JSON.stringify({
							type: 'command:result',
							requestId: msg.requestId,
							ok: false,
							statusCode: 500,
							error: 'Simulated NIC broadcast failure on bridge 1',
						})
					);
				}
			}
		);

		const bridge2 = await connectMockDevice(
			wsBaseUrl,
			{
				userId: 'user-dummi',
				deviceId: 'dev-bridge-2',
				siteId: 'site-home',
				name: 'POWERDUMMI',
				deviceType: 'workstation',
				os: 'windows',
				macAddress: 'AA:BB:CC:DD:EE:02',
				capabilities: {
					wolBridge: true,
					lanScanner: true,
					remotePower: true,
					autostart: true,
					wolConfigured: true,
				},
				powerPolicy: { allowSleep: true, allowRestart: true, allowShutdown: true },
			},
			(msg, ws) => {
				if (msg.type === 'command:wake') {
					ws.send(
						JSON.stringify({
							type: 'command:result',
							requestId: msg.requestId,
							ok: true,
							data: { packetsSent: 3, macAddress: msg.macAddress },
						})
					);
				}
			}
		);

		const res = await fetch(`${baseUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': INTERNAL_SECRET,
			},
			body: JSON.stringify({
				command: 'wake',
				userId: 'user-dummi',
				siteId: 'site-home',
				macAddress: '11:22:33:44:55:66',
				preferredBridgeDeviceId: 'dev-bridge-1',
			}),
		});

		const body = (await res.json()) as {
			ok: boolean;
			bridgeDeviceId?: string;
			attempts?: number;
		};

		expect(res.status).toBe(200);
		expect(body.ok).toBe(true);
		expect(body.bridgeDeviceId).toBe('dev-bridge-2');
		expect(body.attempts).toBe(2);

		bridge1.close();
		bridge2.close();
	});

	it('enforces server powerPolicy (blocks shutdown with 403, allows restart) and supports remote LAN scan', async () => {
		const workServer = await connectMockDevice(
			wsBaseUrl,
			{
				userId: 'user-dummi',
				deviceId: 'dev-work-server',
				siteId: 'site-work',
				name: 'Work Windows Server',
				deviceType: 'server',
				os: 'windows',
				macAddress: 'DE:AD:BE:EF:00:01',
				appVersion: '0.1.35',
				capabilities: {
					wolBridge: true,
					lanScanner: true,
					remotePower: true,
					autostart: true,
					wolConfigured: true,
				},
				powerPolicy: { allowSleep: false, allowRestart: true, allowShutdown: false },
			},
			(msg, ws) => {
				if (msg.type === 'command:power') {
					ws.send(
						JSON.stringify({
							type: 'command:result',
							requestId: msg.requestId,
							ok: true,
							data: { executed: msg.action },
						})
					);
				} else if (msg.type === 'command:scan') {
					ws.send(
						JSON.stringify({
							type: 'command:result',
							requestId: msg.requestId,
							ok: true,
							data: {
								devices: [
									{
										ip: '10.0.1.42',
										macAddress: 'AA:11:22:33:44:55',
										hostname: 'WORK-PC-01',
										kind: 'generic',
										deviceTypeHint: 'workstation',
										osHint: 'windows',
										source: 'arp',
									},
								],
							},
						})
					);
				}
			}
		);

		// Shutdown blocked by server preset -> 403
		const shutdownRes = await fetch(`${baseUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': INTERNAL_SECRET,
			},
			body: JSON.stringify({
				command: 'power',
				userId: 'user-dummi',
				targetDeviceId: 'dev-work-server',
				action: 'shutdown',
			}),
		});
		expect(shutdownRes.status).toBe(403);

		// Restart allowed -> 200
		const restartRes = await fetch(`${baseUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': INTERNAL_SECRET,
			},
			body: JSON.stringify({
				command: 'power',
				userId: 'user-dummi',
				targetDeviceId: 'dev-work-server',
				action: 'restart',
			}),
		});
		expect(restartRes.status).toBe(200);

		// Remote LAN Scan -> 200 with discovered devices
		const scanRes = await fetch(`${baseUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': INTERNAL_SECRET,
			},
			body: JSON.stringify({
				command: 'scan',
				userId: 'user-dummi',
				siteId: 'site-work',
			}),
		});
		expect(scanRes.status).toBe(200);
		const scanBody = (await scanRes.json()) as {
			ok: boolean;
			data: { devices: Array<{ hostname: string }> };
		};
		expect(scanBody.ok).toBe(true);
		expect(scanBody.data.devices[0]?.hostname).toBe('WORK-PC-01');

		// Client WebSocket receives presence snapshot
		const token = await new SignJWT({ username: 'Dummi' })
			.setProtectedHeader({ alg: 'HS256' })
			.setSubject('user-dummi')
			.setIssuedAt()
			.setExpirationTime('1h')
			.sign(new TextEncoder().encode(JWT_SECRET));

		const snapshot = await new Promise<{ type: string; devices: Array<{ deviceId: string; appVersion?: string }> }>((resolve, reject) => {
			const clientWs = new WebSocket(`${wsBaseUrl}/ws/client?token=${encodeURIComponent(token)}`);
			clientWs.once('error', reject);
			clientWs.once('message', (data) => {
				const parsed = JSON.parse(data.toString('utf8'));
				clientWs.close();
				resolve(parsed);
			});
		});

		expect(snapshot.type).toBe('presence:snapshot');
		const workServerPresence = snapshot.devices.find((d) => d.deviceId === 'dev-work-server');
		expect(workServerPresence).toBeDefined();
		expect(workServerPresence?.appVersion).toBe('0.1.35');

		workServer.close();
	});

	it('evicts stale/zombie device sockets and broadcasts offline presence to subscribed clients', async () => {
		const fastRelay = await createRelayServer({
			jwtSecret: JWT_SECRET,
			internalSecret: INTERNAL_SECRET,
			heartbeatIntervalMs: 80,
			deviceStaleTimeoutMs: 220,
		});
		const fastAddr = await fastRelay.start(0, '127.0.0.1');
		const fastWsBase = fastAddr.replace('http://', 'ws://');

		try {
			const token = await new SignJWT({ username: 'Dummi' })
				.setProtectedHeader({ alg: 'HS256' })
				.setSubject('user-dummi')
				.setIssuedAt()
				.setExpirationTime('1h')
				.sign(new TextEncoder().encode(JWT_SECRET));

			// Connect client first to observe presence updates
			const clientMessages: Array<{ type: string; device?: { deviceId: string; online: boolean } }> = [];
			const clientWs = new WebSocket(`${fastWsBase}/ws/client?token=${encodeURIComponent(token)}`);
			await new Promise<void>((resolve, reject) => {
				clientWs.once('error', reject);
				clientWs.on('message', (data) => {
					const parsed = JSON.parse(data.toString('utf8'));
					clientMessages.push(parsed);
					if (parsed.type === 'presence:snapshot') resolve();
				});
			});

			// Connect a device that auto-pongs (simulating a proxy) but stops sending device:telemetry
			const zombieWs = await connectMockDevice(
				fastWsBase,
				{
					userId: 'user-dummi',
					deviceId: 'dev-zombie-pc',
					siteId: 'site-home',
					name: 'POWERDUMMI',
					deviceType: 'workstation',
					os: 'windows',
					macAddress: 'AA:BB:CC:DD:EE:99',
					capabilities: {
						wolBridge: true,
						lanScanner: true,
						remotePower: true,
						autostart: true,
						wolConfigured: true,
					},
					powerPolicy: { allowSleep: true, allowRestart: true, allowShutdown: true },
				},
				() => {}
			);

			expect(fastRelay.getConnectedDevices('user-dummi').some((d) => d.deviceId === 'dev-zombie-pc')).toBe(true);

			// Wait for stale eviction + offline broadcast
			await new Promise<void>((resolve, reject) => {
				const timeout = setTimeout(() => reject(new Error('Timed out waiting for offline presence:update')), 1500);
				const check = () => {
					if (clientMessages.some((m) => m.type === 'presence:update' && m.device?.deviceId === 'dev-zombie-pc' && m.device.online === false)) {
						clearTimeout(timeout);
						resolve();
					}
				};
				clientWs.on('message', check);
				check();
			});

			expect(fastRelay.getConnectedDevices('user-dummi')).toHaveLength(0);

			zombieWs.terminate();
			clientWs.close();
		} finally {
			await fastRelay.stop();
		}
	});

	it('handles /ws/panel RPC dispatch and live stream multiplexing without colliding with devices', async () => {
		const panelWs = new WebSocket(`${wsBaseUrl}/ws/panel`);
		await new Promise<void>((resolve, reject) => {
			panelWs.once('error', reject);
			panelWs.once('open', () => {
				panelWs.send(
					JSON.stringify({
						type: 'panel:hello',
						userId: 'user-panel',
						serverId: 'srv-linode-1',
						name: 'Linode Docker Host',
						hostIp: '172.239.6.77',
						panelPort: 4060,
						os: 'linux',
						appVersion: 'panel-0.1.0',
					})
				);
			});
			panelWs.on('message', (data) => {
				const msg = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
				if (msg.type === 'server:welcome') {
					resolve();
				} else if (msg.type === 'command:panel-rpc') {
					panelWs.send(
						JSON.stringify({
							type: 'command:result',
							requestId: msg.requestId,
							ok: true,
							statusCode: 200,
							data: { containers: [{ id: 'c1', name: 'nginx' }], path: msg.path },
						})
					);
				} else if (msg.type === 'panel:stream-open') {
					panelWs.send(
						JSON.stringify({
							type: 'panel:stream-chunk',
							streamId: msg.streamId,
							payload: { stream: 'stdout', line: 'hello from linode container', timestamp: new Date().toISOString() },
						})
					);
					panelWs.send(JSON.stringify({ type: 'panel:stream-end', streamId: msg.streamId }));
				}
			});
		});

		// 1. Internal RPC dispatch
		const rpcRes = await fetch(`${baseUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': INTERNAL_SECRET,
			},
			body: JSON.stringify({
				command: 'panel-rpc',
				userId: 'user-panel',
				targetServerId: 'srv-linode-1',
				method: 'GET',
				path: '/api/v1/containers',
			}),
		});
		expect(rpcRes.status).toBe(200);
		const rpcJson = (await rpcRes.json()) as { ok: boolean; data: { containers: Array<{ name: string }> } };
		expect(rpcJson.ok).toBe(true);
		expect(rpcJson.data.containers[0]?.name).toBe('nginx');

		// 2. Ownership enforcement (different user must get 404)
		const deniedRes = await fetch(`${baseUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': INTERNAL_SECRET,
			},
			body: JSON.stringify({
				command: 'panel-rpc',
				userId: 'other-user',
				targetServerId: 'srv-linode-1',
				method: 'GET',
				path: '/api/v1/containers',
			}),
		});
		expect(deniedRes.status).toBe(404);

		// 3. Live log stream multiplexing over /ws/client
		const token = await new SignJWT({ username: 'panel-owner' }).setProtectedHeader({ alg: 'HS256' }).setSubject('user-panel').setExpirationTime('1h').sign(new TextEncoder().encode(JWT_SECRET));

		const clientWs = new WebSocket(`${wsBaseUrl}/ws/client?token=${encodeURIComponent(token)}`);
		const receivedChunk = await new Promise<string>((resolve, reject) => {
			const timeout = setTimeout(() => reject(new Error('Stream timeout')), 3000);
			clientWs.on('open', () => {
				clientWs.send(
					JSON.stringify({
						type: 'panel:stream-subscribe',
						streamId: 'stream-test-1',
						targetServerId: 'srv-linode-1',
						channel: 'container-logs',
						params: { containerId: 'c1' },
					})
				);
			});
			clientWs.on('message', (raw) => {
				const msg = JSON.parse(raw.toString('utf8')) as { type?: string; streamId?: string; payload?: { line?: string } };
				if (msg.type === 'panel:stream-chunk' && msg.streamId === 'stream-test-1' && msg.payload?.line) {
					clearTimeout(timeout);
					resolve(msg.payload.line);
				}
			});
		});

		expect(receivedChunk).toBe('hello from linode container');
		clientWs.close();
		panelWs.close();
	});
});
