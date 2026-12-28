import dgram from 'node:dgram';
import { buildMagicPacket, normalizeMacAddress } from '@xernerx/pulse-shared';
import { getAllPhysicalNetworkInfos } from './telemetry.js';

export interface SendMagicPacketOptions {
	broadcastIp?: string;
	port?: number;
	count?: number;
	intervalMs?: number;
}

function ipv4ToUint32(ip: string): number | null {
	const parts = ip.trim().split('.');
	if (parts.length !== 4) return null;
	let value = 0;
	for (const part of parts) {
		if (!/^\d+$/.test(part)) return null;
		const num = Number(part);
		if (num < 0 || num > 255) return null;
		value = ((value << 8) | num) >>> 0;
	}
	return value;
}

/**
 * Picks the safe broadcast address for a Wake-on-LAN bridge:
 * if `requestedBroadcastIp` belongs to a stale/different subnet (e.g. after switching ISPs
 * from `192.168.1.x` to `192.168.0.x`), automatically overrides it with the bridge's live
 * subnet broadcast (`netInfo.broadcastIp`) so Magic Packets are never dropped by the router.
 */
export function resolveBridgeBroadcastIp(requestedBroadcastIp: string | undefined, netInfo: { lanIp: string; netmask: string; broadcastIp: string } | null | undefined): string {
	const requested = requestedBroadcastIp?.trim();
	const localBroadcast = netInfo?.broadcastIp?.trim();

	if (!localBroadcast) {
		return requested || '255.255.255.255';
	}
	if (!requested || requested === '255.255.255.255') {
		return localBroadcast;
	}

	const reqInt = ipv4ToUint32(requested);
	const lanInt = ipv4ToUint32(netInfo!.lanIp);
	const maskInt = ipv4ToUint32(netInfo!.netmask);
	if (reqInt === null || lanInt === null || maskInt === null) {
		return localBroadcast;
	}

	const sameSubnet = (reqInt & maskInt) >>> 0 === (lanInt & maskInt) >>> 0;
	return sameSubnet ? requested : localBroadcast;
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendBurstOnSocket(packet: Buffer, targets: Array<{ ip: string; port: number }>, sourceIp?: string, count = 3, intervalMs = 80): Promise<number> {
	const socket = dgram.createSocket('udp4');
	let sent = 0;
	try {
		await new Promise<void>((resolve, reject) => {
			socket.once('error', reject);
			const onBound = () => {
				try {
					socket.setBroadcast(true);
					resolve();
				} catch (err) {
					reject(err);
				}
			};
			if (sourceIp) {
				socket.bind(0, sourceIp, onBound);
			} else {
				socket.bind(0, onBound);
			}
		});

		for (let i = 0; i < count; i++) {
			for (const target of targets) {
				await new Promise<void>((resolve) => {
					socket.send(packet, 0, packet.length, target.port, target.ip, (err) => {
						if (!err) sent += 1;
						resolve();
					});
				});
			}
			if (i < count - 1 && intervalMs > 0) {
				await delay(intervalMs);
			}
		}
		return sent;
	} finally {
		try {
			socket.close();
		} catch {
			// ignore close errors
		}
	}
}

/**
 * Sends Wake-on-LAN Magic Packets over UDP broadcast bound explicitly to every active
 * physical LAN interface (so Docker bridges, Tailscale, WSL, or Hyper-V NICs never hijack
 * the broadcast route), targeting both the subnet broadcast and `255.255.255.255` on ports 9 & 7.
 */
export async function sendMagicPacket(
	macAddress: string,
	options: SendMagicPacketOptions = {}
): Promise<{ macAddress: string; broadcastIp: string; port: number; packetsSent: number; interfacesUsed?: string[] }> {
	const normalizedMac = normalizeMacAddress(macAddress);
	const packet = Buffer.from(buildMagicPacket(normalizedMac));
	const requestedBroadcast = options.broadcastIp?.trim();
	const primaryPort = options.port ?? 9;
	const ports = primaryPort === 9 ? [9, 7] : [primaryPort, 9];
	const count = Math.max(1, Math.min(options.count ?? 3, 10));
	const intervalMs = options.intervalMs ?? 80;

	const physicalIfaces = getAllPhysicalNetworkInfos();
	let totalSent = 0;
	const interfacesUsed: string[] = [];
	let primaryBroadcast = requestedBroadcast || physicalIfaces[0]?.broadcastIp || '255.255.255.255';

	if (physicalIfaces.length > 0) {
		primaryBroadcast = resolveBridgeBroadcastIp(requestedBroadcast, physicalIfaces[0]);
		for (const iface of physicalIfaces) {
			const effectiveBroadcast = resolveBridgeBroadcastIp(requestedBroadcast, iface);
			const ips = Array.from(new Set([effectiveBroadcast, iface.broadcastIp, '255.255.255.255'].filter(Boolean)));
			const targets = ips.flatMap((ip) => ports.map((port) => ({ ip, port })));
			try {
				const sent = await sendBurstOnSocket(packet, targets, iface.lanIp, count, intervalMs);
				if (sent > 0) {
					totalSent += sent;
					interfacesUsed.push(`${iface.interfaceName}(${iface.lanIp}->${effectiveBroadcast})`);
				}
			} catch {
				// try next interface
			}
		}
	}

	if (totalSent === 0) {
		const fallbackIps = Array.from(new Set([primaryBroadcast, '255.255.255.255'].filter(Boolean)));
		const targets = fallbackIps.flatMap((ip) => ports.map((port) => ({ ip, port })));
		totalSent = await sendBurstOnSocket(packet, targets, undefined, count, intervalMs);
	}

	if (totalSent === 0) {
		throw new Error(`Failed to send WOL Magic Packet to ${normalizedMac}`);
	}

	return {
		macAddress: normalizedMac,
		broadcastIp: primaryBroadcast,
		port: primaryPort,
		packetsSent: totalSent,
		interfacesUsed,
	};
}
