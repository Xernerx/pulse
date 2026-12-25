import dgram from 'node:dgram';
import { buildMagicPacket, normalizeMacAddress } from '@xernerx/pulse-shared';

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

/**
 * Sends Wake-on-LAN Magic Packets over UDP broadcast (default 3 packets to port 9).
 */
export async function sendMagicPacket(macAddress: string, options: SendMagicPacketOptions = {}): Promise<{ macAddress: string; broadcastIp: string; port: number; packetsSent: number }> {
	const normalizedMac = normalizeMacAddress(macAddress);
	const packet = Buffer.from(buildMagicPacket(normalizedMac));
	const broadcastIp = options.broadcastIp?.trim() || '255.255.255.255';
	const port = options.port ?? 9;
	const count = Math.max(1, Math.min(options.count ?? 3, 10));
	const intervalMs = options.intervalMs ?? 80;

	const socket = dgram.createSocket('udp4');

	try {
		await new Promise<void>((resolve, reject) => {
			socket.once('error', reject);
			socket.bind(0, () => {
				try {
					socket.setBroadcast(true);
					resolve();
				} catch (err) {
					reject(err);
				}
			});
		});

		for (let i = 0; i < count; i++) {
			await new Promise<void>((resolve, reject) => {
				socket.send(packet, 0, packet.length, port, broadcastIp, (err) => {
					if (err) reject(err);
					else resolve();
				});
			});
			if (i < count - 1 && intervalMs > 0) {
				await delay(intervalMs);
			}
		}

		return {
			macAddress: normalizedMac,
			broadcastIp,
			port,
			packetsSent: count,
		};
	} finally {
		try {
			socket.close();
		} catch {
			// ignore close errors
		}
	}
}
