import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as registerPost } from '@/app/api/auth/register/route';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { GET as meGet } from '@/app/api/auth/me/route';
import { GET as sitesGet, POST as sitesPost } from '@/app/api/sites/route';
import { GET as devicesGet, POST as devicesPost } from '@/app/api/devices/route';
import { POST as enrollPost } from '@/app/api/devices/enroll/route';
import { POST as serverEnrollPost } from '@/app/api/servers/enroll/route';
import { POST as verifyTokenPost } from '@/app/api/internal/verify-token/route';
import { POST as powerPost } from '@/app/api/devices/[id]/power/route';
import { resetDatabaseCache } from '@/lib/db';

describe('Cloud Panel Mongoose CRUD, Auth & Policy Enforcement', () => {
	let mongod: MongoMemoryServer;

	beforeAll(async () => {
		mongod = await MongoMemoryServer.create();
		process.env.MONGODB_URI = mongod.getUri();
		process.env.JWT_SECRET = 'vitest-cloud-panel-jwt-secret-123456';
		process.env.RELAY_INTERNAL_URL = 'http://127.0.0.1:1'; // Unreachable on purpose -> graceful offline presence
		await resetDatabaseCache();
	});

	afterAll(async () => {
		await mongoose.disconnect();
		await mongod.stop();
	});

	it('registers Dummi, syncs sites & devices across a second login session, and enforces power policies', async () => {
		// 1. Register Dummi
		const regRes = await registerPost(
			new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					username: 'Dummi',
					password: 'SuperSecret1!',
					displayName: 'Dummi',
				}),
			})
		);
		expect(regRes.status).toBe(201);
		const regBody = (await regRes.json()) as { token: string; user: { id: string; username: string } };
		expect(regBody.user.username).toBe('Dummi');
		const token1 = regBody.token;

		// 2. Create Home LAN & Work LAN sites
		const homeSiteRes = await sitesPost(
			new Request('http://localhost/api/sites', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token1}`,
				},
				body: JSON.stringify({
					name: 'Home LAN',
					subnetCidr: '192.168.1.0/24',
					broadcastIp: '192.168.1.255',
				}),
			})
		);
		expect(homeSiteRes.status).toBe(201);
		const homeSite = ((await homeSiteRes.json()) as { site: { id: string; name: string } }).site;

		const workSiteRes = await sitesPost(
			new Request('http://localhost/api/sites', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token1}`,
				},
				body: JSON.stringify({ name: 'Work LAN' }),
			})
		);
		expect(workSiteRes.status).toBe(201);
		const workSite = ((await workSiteRes.json()) as { site: { id: string; name: string } }).site;

		// 3. Enroll POWERDUMMINI (Workstation / Windows) & Work Windows Server (Server / Windows -> safe preset!)
		const miniRes = await enrollPost(
			new Request('http://localhost/api/devices/enroll', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token1}`,
				},
				body: JSON.stringify({
					siteId: homeSite.id,
					name: 'POWERDUMMINI',
					deviceType: 'workstation',
					os: 'windows',
					osVersion: 'Windows 11 Pro',
					macAddress: 'C8-7F-54-CE-8B-4F',
					lanIp: '192.168.1.58',
					capabilities: { wolBridge: true, lanScanner: true, remotePower: true },
				}),
			})
		);
		expect(miniRes.status).toBe(200);
		const miniBody = (await miniRes.json()) as {
			device: { id: string; macAddress: string; kind: string; powerPolicy: { allowShutdown: boolean } };
			deviceToken: string;
		};
		expect(miniBody.device.macAddress).toBe('C8:7F:54:CE:8B:4F');
		expect(miniBody.device.kind).toBe('managed');
		expect(miniBody.device.powerPolicy.allowShutdown).toBe(true);
		expect(miniBody.deviceToken).toMatch(/^xp_dev_/);

		const workSrvRes = await enrollPost(
			new Request('http://localhost/api/devices/enroll', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token1}`,
				},
				body: JSON.stringify({
					siteId: workSite.id,
					name: 'Work Windows Server',
					deviceType: 'server',
					os: 'windows',
					osVersion: 'Windows Server 2022',
					macAddress: 'DE:AD:BE:EF:00:01',
					capabilities: { wolBridge: true, lanScanner: true, remotePower: true },
				}),
			})
		);
		expect(workSrvRes.status).toBe(200);
		const workSrv = (
			(await workSrvRes.json()) as {
				device: {
					id: string;
					powerPolicy: { allowSleep: boolean; allowRestart: boolean; allowShutdown: boolean };
				};
			}
		).device;
		// Server preset automatically disables sleep & shutdown!
		expect(workSrv.powerPolicy).toEqual({
			allowSleep: false,
			allowRestart: true,
			allowShutdown: false,
		});

		// 4. Add a Generic NAS device
		const nasRes = await devicesPost(
			new Request('http://localhost/api/devices', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token1}`,
				},
				body: JSON.stringify({
					siteId: homeSite.id,
					name: 'Synology NAS',
					kind: 'generic',
					deviceType: 'nas',
					os: 'linux',
					macAddress: 'AA:BB:CC:DD:EE:FF',
					lanIp: '192.168.1.90',
				}),
			})
		);
		expect(nasRes.status).toBe(201);
		const nas = ((await nasRes.json()) as { device: { id: string } }).device;

		// 5. Log in from a 2nd independent device/session as Dummi and verify sync
		const loginRes = await loginPost(
			new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: 'dummi', password: 'SuperSecret1!' }),
			})
		);
		expect(loginRes.status).toBe(200);
		const token2 = ((await loginRes.json()) as { token: string }).token;

		const meRes = await meGet(
			new Request('http://localhost/api/auth/me', {
				headers: { Authorization: `Bearer ${token2}` },
			})
		);
		expect(meRes.status).toBe(200);

		const sitesListRes = await sitesGet(
			new Request('http://localhost/api/sites', {
				headers: { Authorization: `Bearer ${token2}` },
			})
		);
		const sitesList = ((await sitesListRes.json()) as { sites: Array<{ name: string }> }).sites;
		expect(sitesList.map((s) => s.name)).toEqual(['Home LAN', 'Work LAN']);

		const devicesListRes = await devicesGet(
			new Request('http://localhost/api/devices', {
				headers: { Authorization: `Bearer ${token2}` },
			})
		);
		const devicesList = ((await devicesListRes.json()) as { devices: Array<{ name: string }> }).devices;
		expect(devicesList).toHaveLength(3);

		// 6. Enforce 400 on generic device power action
		const genericPowerRes = await powerPost(
			new Request(`http://localhost/api/devices/${nas.id}/power`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token2}`,
				},
				body: JSON.stringify({ action: 'restart' }),
			}),
			{ params: Promise.resolve({ id: nas.id }) }
		);
		expect(genericPowerRes.status).toBe(400);

		// 7. Enforce 403 on Work Windows Server shutdown
		const serverShutdownRes = await powerPost(
			new Request(`http://localhost/api/devices/${workSrv.id}/power`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token2}`,
				},
				body: JSON.stringify({ action: 'shutdown' }),
			}),
			{ params: Promise.resolve({ id: workSrv.id }) }
		);
		expect(serverShutdownRes.status).toBe(403);

		// 8. Verify internal Relay token verification endpoint for both deviceToken and serverToken
		const internalSecret = process.env.RELAY_INTERNAL_SECRET || 'xernerx-pulse-dev-internal-secret';
		const unauthVerify = await verifyTokenPost(
			new Request('http://localhost/api/internal/verify-token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-relay-secret': 'wrong-secret' },
				body: JSON.stringify({ kind: 'device', id: miniBody.device.id, userId: regBody.user.id, token: miniBody.deviceToken }),
			})
		);
		expect(unauthVerify.status).toBe(401);

		const okDeviceVerify = await verifyTokenPost(
			new Request('http://localhost/api/internal/verify-token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-relay-secret': internalSecret },
				body: JSON.stringify({ kind: 'device', id: miniBody.device.id, userId: regBody.user.id, token: miniBody.deviceToken }),
			})
		);
		expect(okDeviceVerify.status).toBe(200);
		expect(((await okDeviceVerify.json()) as { valid: boolean }).valid).toBe(true);

		const badDeviceVerify = await verifyTokenPost(
			new Request('http://localhost/api/internal/verify-token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-relay-secret': internalSecret },
				body: JSON.stringify({ kind: 'device', id: miniBody.device.id, userId: regBody.user.id, token: 'xp_dev_fake' }),
			})
		);
		expect(badDeviceVerify.status).toBe(403);

		const srvEnrollRes = await serverEnrollPost(
			new Request('http://localhost/api/servers/enroll', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token1}` },
				body: JSON.stringify({ name: 'panel-node-1', hostname: 'panel-node-1', panelPort: 4060, os: 'linux' }),
			})
		);
		expect(srvEnrollRes.status).toBe(200);
		const srvEnroll = (await srvEnrollRes.json()) as { server: { id: string }; serverToken: string };

		const okPanelVerify = await verifyTokenPost(
			new Request('http://localhost/api/internal/verify-token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-relay-secret': internalSecret },
				body: JSON.stringify({ kind: 'panel', id: srvEnroll.server.id, userId: regBody.user.id, token: srvEnroll.serverToken }),
			})
		);
		expect(okPanelVerify.status).toBe(200);
		expect(((await okPanelVerify.json()) as { valid: boolean }).valid).toBe(true);

		const badPanelVerify = await verifyTokenPost(
			new Request('http://localhost/api/internal/verify-token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'x-relay-secret': internalSecret },
				body: JSON.stringify({ kind: 'panel', id: srvEnroll.server.id, userId: regBody.user.id, token: 'xp_dev_wrong_server_token' }),
			})
		);
		expect(badPanelVerify.status).toBe(403);
	});
});
