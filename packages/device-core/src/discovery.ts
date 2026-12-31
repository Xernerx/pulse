import { execFile } from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import os from 'node:os';
import { promisify } from 'node:util';
import {
	isSyntheticRoutedMac,
	isValidMacAddress,
	normalizeMacAddress,
	parseIpRangeInput,
	type DetectionConfidence,
	type DeviceOs,
	type DeviceType,
	type DiscoveredLanDevice,
	type IpAssignmentMode,
	type NetworkConnectionType,
	type ParsedIpRange,
} from '@xernerx/pulse-shared';
import { checkTcpPort, detectCurrentNetworkFingerprint, getPrimaryNetworkInfo } from './telemetry.js';
import { discoverPlayStations, pollPs3Webman } from './playstation.js';
import { discoverMdnsDevices, discoverSsdpDevices, fingerprintLanDevice, probeDeviceServices } from './fingerprint.js';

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
	connectionType?: NetworkConnectionType;
	ipAssignment?: IpAssignmentMode;
	dhcpServerIp?: string;
	ssid?: string;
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

export async function discoverBeaconDevices(
	timeoutMs = 1500,
	port = DISCOVERY_BEACON_PORT,
	targets?: { broadcastIps?: string[]; unicastIps?: string[] }
): Promise<DiscoveredLanDevice[]> {
	const netInfo = getPrimaryNetworkInfo();
	const defaultBroadcast = netInfo?.broadcastIp ?? '255.255.255.255';
	const broadcastIps =
		targets?.broadcastIps && targets.broadcastIps.length > 0
			? targets.broadcastIps
			: defaultBroadcast !== '255.255.255.255'
				? [defaultBroadcast, '255.255.255.255']
				: ['255.255.255.255'];
	const unicastIps = targets?.unicastIps ?? [];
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
				const connType = data.connectionType && data.connectionType !== 'unknown' ? data.connectionType : undefined;
				const ipAssign = data.ipAssignment && data.ipAssignment !== 'unknown' ? data.ipAssignment : undefined;
				found.set(mac, {
					ip: data.lanIp || rinfo.address,
					macAddress: mac,
					hostname: data.hostname || data.name,
					kind: 'managed',
					deviceId: data.deviceId,
					deviceTypeHint: data.deviceType,
					osHint: data.os,
					osVersionHint: data.osVersion,
					...(connType ? { connectionType: connType, connectionConfidence: 'verified' as DetectionConfidence } : {}),
					...(ipAssign ? { ipAssignment: ipAssign, ipAssignmentConfidence: 'verified' as DetectionConfidence } : {}),
					...(data.dhcpServerIp ? { dhcpServerIp: data.dhcpServerIp } : {}),
					...(data.ssid ? { ssid: data.ssid } : {}),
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
				for (const bcast of broadcastIps) {
					try {
						socket.send(payload, port, bcast);
					} catch {
						// ignore per-target send errors
					}
				}
				for (const ip of unicastIps) {
					if (ip === netInfo?.lanIp) continue;
					try {
						socket.send(payload, port, ip);
					} catch {
						// ignore per-target send errors
					}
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

function inferConnectionAndIpAssignment(input: {
	ip: string;
	macAddress: string;
	hostname?: string;
	vendorHint?: string;
	deviceTypeHint?: DeviceType;
	osVersionHint?: string;
	gatewayIp?: string;
}): {
	connectionType?: NetworkConnectionType;
	connectionConfidence?: DetectionConfidence;
	ipAssignment?: IpAssignmentMode;
	ipAssignmentConfidence?: DetectionConfidence;
} {
	const out: {
		connectionType?: NetworkConnectionType;
		connectionConfidence?: DetectionConfidence;
		ipAssignment?: IpAssignmentMode;
		ipAssignmentConfidence?: DetectionConfidence;
	} = {};

	const isGateway = Boolean(input.gatewayIp && input.ip === input.gatewayIp);
	const firstOctet = Number.parseInt(input.macAddress.slice(0, 2), 16);
	const isPrivateMac = !isSyntheticRoutedMac(input.macAddress) && !Number.isNaN(firstOctet) && (firstOctet & 0x02) !== 0;
	const combined = `${input.hostname || ''} ${input.vendorHint || ''} ${input.osVersionHint || ''}`.toLowerCase();

	if (isGateway) {
		out.connectionType = 'ethernet';
		out.connectionConfidence = 'inferred';
		out.ipAssignment = 'static';
		out.ipAssignmentConfidence = 'inferred';
		return out;
	}

	if (isPrivateMac) {
		out.connectionType = 'wifi';
		out.connectionConfidence = 'inferred';
	} else if (
		input.deviceTypeHint === 'phone' ||
		input.deviceTypeHint === 'tablet' ||
		/espressif|esp8266|esp32|tuya|shelly|nest\s*hub|chromecast|google\s*cast|iphone|ipad|android|extender|repeater|\bre\d{3}\b|ring\b|sonos|bose/.test(combined)
	) {
		out.connectionType = 'wifi';
		out.connectionConfidence = 'inferred';
	} else if (/philips\s*hue\s*bridge|hue\s*bridge|cisco\s*spvtg|tv\s*box/.test(combined)) {
		out.connectionType = 'ethernet';
		out.connectionConfidence = 'inferred';
	}

	return out;
}

function makeSyntheticRoutedMac(ip: string): string {
	const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
		return '02:00:00:00:00:01';
	}
	const hex = parts.map((n) => n.toString(16).padStart(2, '0').toUpperCase());
	return `02:00:${hex[0]}:${hex[1]}:${hex[2]}:${hex[3]}`;
}

async function runWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
	if (items.length === 0) return [];
	const results = new Array<R>(items.length);
	let nextIdx = 0;
	const workerCount = Math.min(limit, items.length);
	await Promise.all(
		Array.from({ length: workerCount }, async () => {
			while (true) {
				const idx = nextIdx;
				nextIdx += 1;
				if (idx >= items.length) break;
				results[idx] = await worker(items[idx]!);
			}
		})
	);
	return results;
}

const CUSTOM_SCAN_QUICK_PORTS = [80, 443, 22, 445, 3389, 8080, 8443, 8001, 8008, 4050, 4060, 554, 9100, 62078];

async function scanCustomIpRange(
	parsed: ParsedIpRange,
	options: { timeoutMs: number; excludeMac: string | null; primaryLanIp?: string }
): Promise<DiscoveredLanDevice[]> {
	const ipSet = new Set(parsed.ips);
	const targetIps = parsed.ips.filter((ip) => ip !== options.primaryLanIp);
	const deadlineAt = Date.now() + Math.max(options.timeoutMs, 12_000);

	// 1. Send UDP Pulse Beacon (broadcast + unicast across the range — also warms ARP on directly attached VLANs/NICs)
	//    and concurrently sweep target IPs via fast TCP probes + ICMP ping fallback.
	const beaconPromise = discoverBeaconDevices(Math.min(options.timeoutMs, 2200), DISCOVERY_BEACON_PORT, {
		broadcastIps: parsed.broadcastIps,
		unicastIps: targetIps,
	});
	const netFpPromise = detectCurrentNetworkFingerprint().catch(() => null);

	const liveByIp = new Map<string, { latencyMs?: number }>();
	await runWithConcurrency(targetIps, 48, async (ip) => {
		if (Date.now() > deadlineAt) return;
		const tcp = await tcpProbeAny(ip, CUSTOM_SCAN_QUICK_PORTS, 260);
		if (tcp.online) {
			liveByIp.set(ip, { latencyMs: tcp.latencyMs });
			return;
		}
		if (Date.now() > deadlineAt) return;
		const icmp = await icmpPing(ip, 450);
		if (icmp.online) {
			liveByIp.set(ip, { latencyMs: icmp.latencyMs });
		}
	});

	const [beaconDevices, netFp, arpOutput] = await Promise.all([
		beaconPromise,
		netFpPromise,
		execFileAsync('arp', ['-a'], { timeout: 3000, windowsHide: true })
			.then((res) => res.stdout)
			.catch(() => ''),
	]);

	// Include any L2 ARP entries that fall inside the requested IP range (covers firewalled hosts on secondary NICs/VLANs)
	const arpByIp = new Map<string, string>();
	for (const entry of parseArpTable(arpOutput)) {
		if (!ipSet.has(entry.ip)) continue;
		if (options.excludeMac && entry.macAddress === options.excludeMac) continue;
		arpByIp.set(entry.ip, entry.macAddress);
		if (!liveByIp.has(entry.ip) && entry.ip !== options.primaryLanIp) {
			liveByIp.set(entry.ip, {});
		}
	}

	const merged = new Map<string, DiscoveredLanDevice>();
	const coveredIps = new Set<string>();

	for (const dev of beaconDevices) {
		if (options.excludeMac && dev.macAddress === options.excludeMac) continue;
		if (dev.ip && !ipSet.has(dev.ip)) continue;
		merged.set(dev.macAddress, dev);
		if (dev.ip) coveredIps.add(dev.ip);
	}

	await Promise.all(
		Array.from(merged.values()).map(async (dev) => {
			if (!dev.ip) return;
			const { services } = await probeDeviceServices(dev.ip).catch(() => ({ services: [] }));
			if (services.length > 0) {
				dev.services = services;
			}
		})
	);

	const remainingIps = Array.from(liveByIp.keys())
		.filter((ip) => !coveredIps.has(ip))
		.slice(0, 128);

	const enriched = await runWithConcurrency(remainingIps, 16, async (ip): Promise<DiscoveredLanDevice | null> => {
		const realMac = arpByIp.get(ip);
		const macAddress = realMac || makeSyntheticRoutedMac(ip);
		if (options.excludeMac && macAddress === options.excludeMac) return null;
		const latencyMs = liveByIp.get(ip)?.latencyMs;

		const hasHttp80 = await checkTcpPort(ip, 80, 220);
		if (hasHttp80) {
			const ps3 = await pollPs3Webman(ip, 550);
			if (ps3.webmanActive) {
				return {
					ip,
					macAddress,
					hostname: 'PlayStation 3',
					kind: 'generic',
					deviceTypeHint: 'console',
					osHint: 'playstation',
					osVersionHint: 'PS3 (HEN / webMAN)',
					services: [{ protocol: 'http', port: 80, label: 'webMAN', url: `http://${ip}` }],
					consolePlatformHint: 'ps3',
					nowPlayingHint: ps3.nowPlaying,
					latencyMs,
					source: 'webman',
				};
			}
		}

		const dnsHostname = await resolveHostnameSafe(ip);
		const fp = await fingerprintLanDevice({
			ip,
			macAddress,
			dnsHostname,
			gatewayIp: netFp?.gatewayIp,
		});
		const linkHints = inferConnectionAndIpAssignment({
			ip,
			macAddress,
			hostname: fp.hostname,
			vendorHint: fp.vendorHint,
			deviceTypeHint: fp.deviceTypeHint,
			osVersionHint: fp.osVersionHint,
			gatewayIp: netFp?.gatewayIp,
		});

		return {
			ip,
			macAddress,
			hostname: fp.hostname,
			kind: 'generic',
			deviceTypeHint: fp.deviceTypeHint,
			osHint: fp.osHint,
			osVersionHint: fp.osVersionHint,
			vendorHint: fp.vendorHint,
			...linkHints,
			...(fp.connectionType ? { connectionType: fp.connectionType, connectionConfidence: fp.connectionConfidence } : {}),
			services: fp.services.length > 0 ? fp.services : undefined,
			latencyMs,
			source: realMac ? 'arp' : 'ping',
		};
	});

	for (const dev of enriched) {
		if (!dev) continue;
		merged.set(dev.macAddress, dev);
	}

	return Array.from(merged.values()).sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === 'managed' ? -1 : 1;
		return a.ip.localeCompare(b.ip, undefined, { numeric: true });
	});
}

export async function scanLocalNetwork(options?: { timeoutMs?: number; excludeMac?: string; subnet?: string }): Promise<DiscoveredLanDevice[]> {
	const timeoutMs = options?.timeoutMs ?? 2000;
	const excludeMac = options?.excludeMac ? normalizeMacAddress(options.excludeMac) : null;
	const primaryNet = getPrimaryNetworkInfo();
	const trimmedSubnet = options?.subnet?.trim();
	let customFilterIps: Set<string> | null = null;

	if (trimmedSubnet) {
		const parsed = parseIpRangeInput(trimmedSubnet);
		if (!parsed.ok) {
			throw new Error(parsed.error);
		}
		const primaryParts = primaryNet?.lanIp?.split('.');
		const primarySlash24 = primaryParts && primaryParts.length === 4 ? `${primaryParts[0]}.${primaryParts[1]}.${primaryParts[2]}` : null;
		const isExactLocalSlash24 = Boolean(parsed.isSingleSlash24 && primarySlash24 && parsed.slash24Prefix === primarySlash24);
		if (!isExactLocalSlash24) {
			return scanCustomIpRange(parsed, {
				timeoutMs: Math.max(timeoutMs, 18_000),
				excludeMac,
				primaryLanIp: primaryNet?.lanIp,
			});
		}
		customFilterIps = new Set(parsed.ips);
	}

	const [beaconDevices, psDdpList, ssdpMap, mdnsMap, netFp] = await Promise.all([
		discoverBeaconDevices(Math.min(timeoutMs, 1800)),
		discoverPlayStations(primaryNet?.broadcastIp || '255.255.255.255', Math.min(timeoutMs, 1400)).catch(() => []),
		discoverSsdpDevices(Math.min(timeoutMs, 1000)).catch(() => new Map()),
		discoverMdnsDevices(Math.min(timeoutMs, 950)).catch(() => new Map()),
		detectCurrentNetworkFingerprint().catch(() => null),
		warmSubnetArpCache(true),
	]);
	const psByIp = new Map(psDdpList.map((p) => [p.ip, p]));
	const arpOutput = await execFileAsync('arp', ['-a'], { timeout: 3000, windowsHide: true })
		.then((res) => res.stdout)
		.catch(() => '');

	const merged = new Map<string, DiscoveredLanDevice>();

	for (const dev of beaconDevices) {
		if (excludeMac && dev.macAddress === excludeMac) continue;
		if (customFilterIps && dev.ip && !customFilterIps.has(dev.ip)) continue;
		merged.set(dev.macAddress, dev);
	}

	// Enrich beacon ("With App") devices with open web/service ports so Open-in-Browser works on them too
	await Promise.all(
		Array.from(merged.values()).map(async (dev) => {
			if (!dev.ip) return;
			const { services } = await probeDeviceServices(dev.ip).catch(() => ({ services: [] }));
			if (services.length > 0) {
				dev.services = services;
			}
		})
	);

	const arpEntries = parseArpTable(arpOutput).filter(
		(e) => !merged.has(e.macAddress) && (!excludeMac || e.macAddress !== excludeMac) && (!customFilterIps || customFilterIps.has(e.ip))
	);

	const limited = arpEntries.slice(0, 64);
	const enriched = await Promise.all(
		limited.map(async (entry): Promise<DiscoveredLanDevice> => {
			const psDdp = psByIp.get(entry.ip);
			if (psDdp) {
				return {
					ip: entry.ip,
					macAddress: entry.macAddress,
					hostname: psDdp.name,
					kind: 'generic',
					deviceTypeHint: 'console',
					osHint: 'playstation',
					osVersionHint: psDdp.platform === 'ps5' ? 'PlayStation 5' : 'PlayStation 4',
					consolePlatformHint: psDdp.platform,
					nowPlayingHint: psDdp.nowPlaying,
					source: 'ps-ddp',
				};
			}

			// Fast check for PS3 running HEN + webMAN MOD on HTTP :80
			const hasHttp80 = await checkTcpPort(entry.ip, 80, 220);
			if (hasHttp80) {
				const ps3 = await pollPs3Webman(entry.ip, 550);
				if (ps3.webmanActive) {
					return {
						ip: entry.ip,
						macAddress: entry.macAddress,
						hostname: 'PlayStation 3',
						kind: 'generic',
						deviceTypeHint: 'console',
						osHint: 'playstation',
						osVersionHint: 'PS3 (HEN / webMAN)',
						services: [{ protocol: 'http', port: 80, label: 'webMAN', url: `http://${entry.ip}` }],
						consolePlatformHint: 'ps3',
						nowPlayingHint: ps3.nowPlaying,
						source: 'webman',
					};
				}
			}

			const dnsHostname = await resolveHostnameSafe(entry.ip);
			const fp = await fingerprintLanDevice({
				ip: entry.ip,
				macAddress: entry.macAddress,
				dnsHostname,
				gatewayIp: netFp?.gatewayIp,
				ssdp: ssdpMap.get(entry.ip),
				mdns: mdnsMap.get(entry.ip),
			});
			const linkHints = inferConnectionAndIpAssignment({
				ip: entry.ip,
				macAddress: entry.macAddress,
				hostname: fp.hostname,
				vendorHint: fp.vendorHint,
				deviceTypeHint: fp.deviceTypeHint,
				osVersionHint: fp.osVersionHint,
				gatewayIp: netFp?.gatewayIp,
			});
			return {
				ip: entry.ip,
				macAddress: entry.macAddress,
				hostname: fp.hostname,
				kind: 'generic',
				deviceTypeHint: fp.deviceTypeHint,
				osHint: fp.osHint,
				osVersionHint: fp.osVersionHint,
				vendorHint: fp.vendorHint,
				...linkHints,
				...(fp.connectionType ? { connectionType: fp.connectionType, connectionConfidence: fp.connectionConfidence } : {}),
				services: fp.services.length > 0 ? fp.services : undefined,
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
	ip?: string;
	macAddress?: string;
	ports?: number[];
	forceSweep?: boolean;
}

export interface PingTargetResult {
	deviceId: string;
	ip?: string;
	resolvedIp?: string;
	online: boolean;
	latencyMs?: number;
}

const SUBNET_SWEEP_COOLDOWN_MS = 60_000;
let lastSubnetSweepAt = 0;

async function readArpMap(): Promise<Map<string, string>> {
	const arpOutput = await execFileAsync('arp', ['-a'], { timeout: 2500, windowsHide: true })
		.then((res) => res.stdout)
		.catch(() => '');
	const map = new Map<string, string>();
	for (const entry of parseArpTable(arpOutput)) {
		map.set(entry.macAddress.toUpperCase(), entry.ip);
	}
	return map;
}

/**
 * Sends lightweight 1-byte UDP probes across the local /24 subnet on a single socket
 * so the OS kernel populates its ARP table for active hosts without spawning child processes.
 */
export async function warmSubnetArpCache(force = false): Promise<void> {
	const now = Date.now();
	if (!force && now - lastSubnetSweepAt < SUBNET_SWEEP_COOLDOWN_MS) return;

	const netInfo = getPrimaryNetworkInfo();
	if (!netInfo?.lanIp) return;
	const parts = netInfo.lanIp.split('.');
	if (parts.length !== 4) return;
	const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
	lastSubnetSweepAt = now;

	await new Promise<void>((resolve) => {
		const socket = dgram.createSocket('udp4');
		const payload = Buffer.from([0]);
		const finish = () => {
			try {
				socket.close();
			} catch {}
			resolve();
		};
		socket.on('error', finish);
		socket.bind(0, () => {
			for (let octet = 1; octet <= 254; octet += 1) {
				const host = `${prefix}.${octet}`;
				if (host === netInfo.lanIp) continue;
				try {
					socket.send(payload, 9, host);
				} catch {}
			}
			setTimeout(finish, 380);
		});
	});
}

export async function resolveMacToIpMap(macAddresses: string[], options?: { forceSweep?: boolean }): Promise<Record<string, string>> {
	const wanted = new Set<string>();
	for (const raw of macAddresses) {
		if (!raw || !isValidMacAddress(raw)) continue;
		wanted.add(normalizeMacAddress(raw).toUpperCase());
	}
	if (wanted.size === 0) return {};

	let arp = await readArpMap();
	const resolved: Record<string, string> = {};
	const missing: string[] = [];
	for (const mac of wanted) {
		const foundIp = arp.get(mac);
		if (foundIp) {
			resolved[mac] = foundIp;
		} else {
			missing.push(mac);
		}
	}

	if (missing.length > 0 || options?.forceSweep) {
		await warmSubnetArpCache(Boolean(options?.forceSweep));
		arp = await readArpMap();
		for (const mac of wanted) {
			const foundIp = arp.get(mac);
			if (foundIp) {
				resolved[mac] = foundIp;
			}
		}
	}

	return resolved;
}

async function icmpPing(ip: string, timeoutMs = 800): Promise<{ online: boolean; latencyMs?: number }> {
	const start = Date.now();
	const isWin = os.platform() === 'win32';
	const winWait = Math.max(200, Math.min(2000, Math.round(timeoutMs)));
	const args = isWin ? ['-n', '1', '-w', String(winWait), ip] : ['-c', '1', '-W', '1', ip];
	try {
		const { stdout } = await execFileAsync('ping', args, { timeout: Math.max(1200, winWait + 700), windowsHide: true });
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

async function probeHost(ip: string, ports: number[]): Promise<{ online: boolean; latencyMs?: number }> {
	const [icmp, tcp] = await Promise.all([icmpPing(ip), tcpProbeAny(ip, ports, 450)]);
	if (icmp.online) return { online: true, latencyMs: icmp.latencyMs };
	if (tcp.online) return { online: true, latencyMs: tcp.latencyMs };
	return { online: false };
}

export async function pingTargets(targets: PingTarget[]): Promise<PingTargetResult[]> {
	const defaultPorts = [22, 80, 135, 443, 445, 554, 631, 3389, 5000, 8001, 8008, 8009, 8080, 8123, 8443, 9100, 62078];

	const firstPass = await Promise.all(
		targets.map(async (target): Promise<{ target: PingTarget; result: PingTargetResult }> => {
			if (!target.ip) {
				return { target, result: { deviceId: target.deviceId, online: false } };
			}
			const ports = target.ports && target.ports.length > 0 ? target.ports : defaultPorts;
			const probe = await probeHost(target.ip, ports);
			return {
				target,
				result: {
					deviceId: target.deviceId,
					ip: target.ip,
					online: probe.online,
					latencyMs: probe.latencyMs,
				},
			};
		})
	);

	// DHCP fallback: if any target with a MAC failed on its stored IP (or had no IP), resolve its current IP via ARP
	const unresolvedWithMac = firstPass.filter((entry) => !entry.result.online && entry.target.macAddress && isValidMacAddress(entry.target.macAddress));
	if (unresolvedWithMac.length === 0) {
		return firstPass.map((entry) => entry.result);
	}

	const forceSweep = unresolvedWithMac.some((entry) => Boolean(entry.target.forceSweep));
	const macMap = await resolveMacToIpMap(
		unresolvedWithMac.map((entry) => entry.target.macAddress!),
		{ forceSweep }
	);

	await Promise.all(
		unresolvedWithMac.map(async (entry) => {
			const mac = normalizeMacAddress(entry.target.macAddress!).toUpperCase();
			const candidateIp = macMap[mac];
			if (!candidateIp || candidateIp === entry.target.ip) return;

			const ports = entry.target.ports && entry.target.ports.length > 0 ? entry.target.ports : defaultPorts;
			const probe = await probeHost(candidateIp, ports);
			if (probe.online) {
				entry.result = {
					deviceId: entry.target.deviceId,
					ip: candidateIp,
					resolvedIp: candidateIp,
					online: true,
					latencyMs: probe.latencyMs,
				};
			}
		})
	);

	return firstPass.map((entry) => entry.result);
}
