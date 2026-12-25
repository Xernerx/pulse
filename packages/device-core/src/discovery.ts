import { execFile } from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import os from 'node:os';
import { promisify } from 'node:util';
import { isValidMacAddress, normalizeMacAddress, type DeviceOs, type DeviceType, type DiscoveredLanDevice } from '@xernerx/pulse-shared';
import { checkTcpPort, getPrimaryNetworkInfo } from './telemetry.js';

const execFileAsync = promisify(execFile);

export const DISCOVERY_BEACON_PORT = 41234;
const BEACON_MAGIC = 'XERNERX_PULSE_DISCOVER_V1';

export interface BeaconIdentity {
	deviceId: string;
	name: string;
	hostname: string;
	deviceType: DeviceType;
	os: DeviceOs;
	osVersion?: string;
	macAddress: string;
	lanIp?: string;
}

export function startDiscoveryBeacon(getIdentity: () => BeaconIdentity | null, port = DISCOVERY_BEACON_PORT): { close: () => void } {
	const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

	socket.on('message', (msg, rinfo) => {
		if (msg.toString('utf8').trim() !== BEACON_MAGIC) return;
		const identity = getIdentity();
		if (!identity) return;

		const payload = Buffer.from(
			JSON.stringify({
				type: 'XERNERX_PULSE_BEACON_REPLY',
				...identity,
			})
		);
		socket.send(payload, rinfo.port, rinfo.address);
	});

	socket.on('error', () => {
		// Non-fatal if another local instance already bound port 41234
	});

	try {
		socket.bind(port);
	} catch {
		// ignore bind conflicts
	}

	return {
		close: () => {
			try {
				socket.close();
			} catch {
				// ignore
			}
		},
	};
}

export async function discoverBeaconDevices(timeoutMs = 1500, port = DISCOVERY_BEACON_PORT): Promise<DiscoveredLanDevice[]> {
	const netInfo = getPrimaryNetworkInfo();
	const broadcastIp = netInfo?.broadcastIp ?? '255.255.255.255';
	const found = new Map<string, DiscoveredLanDevice>();

	const socket = dgram.createSocket('udp4');

	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			try {
				socket.close();
			} catch {
				// ignore
			}
			resolve(Array.from(found.values()));
		}, timeoutMs);

		socket.on('error', () => {
			clearTimeout(timer);
			try {
				socket.close();
			} catch {
				// ignore
			}
			resolve(Array.from(found.values()));
		});

		socket.on('message', (msg, rinfo) => {
			try {
				const data = JSON.parse(msg.toString('utf8')) as Partial<BeaconIdentity> & {
					type?: string;
				};
				if (data.type !== 'XERNERX_PULSE_BEACON_REPLY' || !data.macAddress) return;
				if (!isValidMacAddress(data.macAddress)) return;

				const mac = normalizeMacAddress(data.macAddress);
				found.set(mac, {
					ip: data.lanIp || rinfo.address,
					macAddress: mac,
					hostname: data.hostname || data.name,
					kind: 'managed',
					deviceId: data.deviceId,
					deviceTypeHint: data.deviceType,
					osHint: data.os,
					osVersionHint: data.osVersion,
					source: 'beacon',
				});
			} catch {
				// ignore malformed packets
			}
		});

		socket.bind(0, () => {
			try {
				socket.setBroadcast(true);
				const payload = Buffer.from(BEACON_MAGIC);
				socket.send(payload, port, broadcastIp);
				if (broadcastIp !== '255.255.255.255') {
					socket.send(payload, port, '255.255.255.255');
				}
			} catch {
				// ignore send errors
			}
		});
	});
}

function isIgnorableMac(mac: string): boolean {
	const upper = mac.toUpperCase();
	if (upper === 'FF:FF:FF:FF:FF:FF' || upper === '00:00:00:00:00:00') return true;
	if (upper.startsWith('01:00:5E:') || upper.startsWith('33:33:')) return true;
	return false;
}

export function parseArpTable(output: string): Array<{ ip: string; macAddress: string }> {
	const results = new Map<string, { ip: string; macAddress: string }>();
	const lines = output.split(/\r?\n/);

	for (const line of lines) {
		const ipMatch = /(\d{1,3}(?:\.\d{1,3}){3})/.exec(line);
		const macMatch = /([0-9a-fA-F]{2}[:-](?:[0-9a-fA-F]{2}[:-]){4}[0-9a-fA-F]{2})/.exec(line);
		if (!ipMatch || !macMatch) continue;

		const ip = ipMatch[1]!;
		if (ip.endsWith('.255') || ip.startsWith('224.') || ip.startsWith('239.')) continue;

		const rawMac = macMatch[1]!;
		if (!isValidMacAddress(rawMac)) continue;
		const mac = normalizeMacAddress(rawMac);
		if (isIgnorableMac(mac)) continue;

		results.set(mac, { ip, macAddress: mac });
	}

	return Array.from(results.values());
}

async function resolveHostnameSafe(ip: string): Promise<string | undefined> {
	try {
		const names = await Promise.race([dns.reverse(ip), new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 500))]);
		return names[0];
	} catch {
		return undefined;
	}
}

async function inferDeviceHints(ip: string): Promise<{ osHint: DeviceOs; deviceTypeHint: DeviceType }> {
	const [rdp, smb, ssh, nasHttp] = await Promise.all([checkTcpPort(ip, 3389, 250), checkTcpPort(ip, 445, 250), checkTcpPort(ip, 22, 250), checkTcpPort(ip, 5000, 250)]);

	if (nasHttp) {
		return { osHint: 'linux', deviceTypeHint: 'nas' };
	}
	if (rdp) {
		return { osHint: 'windows', deviceTypeHint: 'workstation' };
	}
	if (ssh && !smb) {
		return { osHint: 'linux', deviceTypeHint: 'server' };
	}
	if (smb) {
		return { osHint: 'windows', deviceTypeHint: 'desktop' };
	}
	return { osHint: 'unknown', deviceTypeHint: 'other' };
}

export async function scanLocalNetwork(options?: { timeoutMs?: number; excludeMac?: string }): Promise<DiscoveredLanDevice[]> {
	const timeoutMs = options?.timeoutMs ?? 2000;
	const excludeMac = options?.excludeMac ? normalizeMacAddress(options.excludeMac) : null;

	const [beaconDevices, arpOutput] = await Promise.all([
		discoverBeaconDevices(Math.min(timeoutMs, 1800)),
		execFileAsync('arp', ['-a'], { timeout: 3000 })
			.then((res) => res.stdout)
			.catch(() => ''),
	]);

	const merged = new Map<string, DiscoveredLanDevice>();

	for (const dev of beaconDevices) {
		if (excludeMac && dev.macAddress === excludeMac) continue;
		merged.set(dev.macAddress, dev);
	}

	const arpEntries = parseArpTable(arpOutput).filter((e) => !merged.has(e.macAddress) && (!excludeMac || e.macAddress !== excludeMac));

	const limited = arpEntries.slice(0, 24);
	const enriched = await Promise.all(
		limited.map(async (entry): Promise<DiscoveredLanDevice> => {
			const [hostname, hints] = await Promise.all([resolveHostnameSafe(entry.ip), inferDeviceHints(entry.ip)]);
			return {
				ip: entry.ip,
				macAddress: entry.macAddress,
				hostname,
				kind: 'generic',
				deviceTypeHint: hints.deviceTypeHint,
				osHint: hints.osHint,
				source: 'arp',
			};
		})
	);

	for (const dev of enriched) {
		merged.set(dev.macAddress, dev);
	}

	return Array.from(merged.values()).sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === 'managed' ? -1 : 1;
		return a.ip.localeCompare(b.ip, undefined, { numeric: true });
	});
}

export interface PingTarget {
	deviceId: string;
	ip: string;
	ports?: number[];
}

export interface PingTargetResult {
	deviceId: string;
	ip: string;
	online: boolean;
	latencyMs?: number;
}

async function icmpPing(ip: string): Promise<{ online: boolean; latencyMs?: number }> {
	const start = Date.now();
	const isWin = os.platform() === 'win32';
	const args = isWin ? ['-n', '1', '-w', '800', ip] : ['-c', '1', '-W', '1', ip];
	try {
		const { stdout } = await execFileAsync('ping', args, { timeout: 1800 });
		const out = String(stdout || '');
		// On Windows, ping can exit 0 on "Destination host unreachable", so verify TTL= in reply
		if (isWin && !/ttl=\d+/i.test(out)) {
			return { online: false };
		}
		const timeMatch = /(?:time|tijd|zeit|temps)\s*[=<]\s*(\d+(?:\.\d+)?)\s*ms/i.exec(out);
		const parsedMs = timeMatch ? Math.max(1, Math.round(Number(timeMatch[1]))) : Math.max(1, Date.now() - start);
		return { online: true, latencyMs: parsedMs };
	} catch {
		return { online: false };
	}
}

async function tcpProbeAny(ip: string, ports: number[], timeoutMs = 450): Promise<{ online: boolean; latencyMs?: number }> {
	const start = Date.now();
	return new Promise((resolve) => {
		let remaining = ports.length;
		let settled = false;
		if (remaining === 0) {
			resolve({ online: false });
			return;
		}
		for (const port of ports) {
			void checkTcpPort(ip, port, timeoutMs).then((open) => {
				if (settled) return;
				if (open) {
					settled = true;
					resolve({ online: true, latencyMs: Math.max(1, Date.now() - start) });
					return;
				}
				remaining -= 1;
				if (remaining <= 0) {
					settled = true;
					resolve({ online: false });
				}
			});
		}
	});
}

export async function pingTargets(targets: PingTarget[]): Promise<PingTargetResult[]> {
	return Promise.all(
		targets.map(async (target) => {
			const ports = target.ports && target.ports.length > 0 ? target.ports : [22, 80, 135, 443, 445, 3389, 5000, 8080];

			const [icmp, tcp] = await Promise.all([icmpPing(target.ip), tcpProbeAny(target.ip, ports, 450)]);
			if (icmp.online) {
				return {
					deviceId: target.deviceId,
					ip: target.ip,
					online: true,
					latencyMs: icmp.latencyMs,
				};
			}
			if (tcp.online) {
				return {
					deviceId: target.deviceId,
					ip: target.ip,
					online: true,
					latencyMs: tcp.latencyMs,
				};
			}
			return {
				deviceId: target.deviceId,
				ip: target.ip,
				online: false,
			};
		})
	);
}
