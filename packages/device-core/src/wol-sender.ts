import dgram from 'node:dgram';
import { buildMagicPacket, normalizeMacAddress } from '@xernerx/pulse-shared';

export interface SendMagicPacketOptions {
	broadcastIp?: string;
	port?: number;
	count?: number;
	intervalMs?: number;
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
