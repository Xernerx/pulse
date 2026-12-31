/** @format */

import dgram from 'node:dgram';
import type { ConsolePlatform, ConsoleState, DeviceTelemetry, PowerAction } from '@xernerx/pulse-shared';
import { checkTcpPort } from './telemetry.js';

export interface PlayStationDdpInfo {
	ip: string;
	platform: 'ps4' | 'ps5';
	state: ConsoleState;
	name: string;
	hostId?: string;
	systemVersion?: string;
	nowPlaying?: string;
	nowPlayingId?: string;
}

export interface Ps3WebmanInfo {
	ip: string;
	reachable: boolean;
	webmanActive: boolean;
	state: ConsoleState;
	cpuTempC?: number;
	gpuTempC?: number;
	fanPercent?: number;
	storageUsedGb?: number;
	storageTotalGb?: number;
	storagePercent?: number;
	nowPlaying?: string;
	rawSummary?: string;
}

export interface ConsolePollResult {
	deviceId: string;
	ip: string;
	consolePlatform: ConsolePlatform;
	online: boolean;
	consoleState: ConsoleState;
	telemetry?: DeviceTelemetry;
}

const DDP_PORTS: Record<'ps4' | 'ps5', { port: number; version: string }> = {
	ps4: { port: 987, version: '00020020' },
	ps5: { port: 9302, version: '00030010' },
};

/**
 * Parses Sony PlayStation Device Discovery Protocol (DDP) UDP responses (PS4 & PS5).
 * Status 200 = Awake, 620 = Standby (Rest Mode).
 */
export function parsePlayStationDdpResponse(raw: string, ip: string, fallbackPlatform: 'ps4' | 'ps5' = 'ps4'): PlayStationDdpInfo | null {
	const lines = raw.split(/\r?\n/).map((l) => l.trim());
	const statusLine = lines[0] || '';
	const statusMatch = statusLine.match(/^HTTP\/1\.1\s+(\d{3})/i);
	if (!statusMatch) return null;

	const code = Number(statusMatch[1]);
	const state: ConsoleState = code === 200 ? 'awake' : code === 620 ? 'standby' : 'off';

	const headers: Record<string, string> = {};
	for (const line of lines.slice(1)) {
		const idx = line.indexOf(':');
		if (idx <= 0) continue;
		const key = line.slice(0, idx).trim().toLowerCase();
		const val = line.slice(idx + 1).trim();
		if (key) headers[key] = val;
	}

	const hostType = (headers['host-type'] || '').toLowerCase();
	const platform: 'ps4' | 'ps5' = hostType.includes('ps5') ? 'ps5' : hostType.includes('ps4') ? 'ps4' : fallbackPlatform;
	const name = headers['host-name'] || (platform === 'ps5' ? 'PlayStation 5' : 'PlayStation 4');

	return {
		ip,
		platform,
		state,
		name,
		hostId: headers['host-id'],
		systemVersion: headers['system-version'],
		nowPlaying: headers['running-app-name'] || undefined,
		nowPlayingId: headers['running-app-titleid'] || undefined,
	};
}

/**
 * Parses PS3 webMAN MOD `/cpursx.ps3` HTML/plain response for CELL/RSX temps,
 * fan speed, free/total HDD storage, and currently mounted/running game or XMB.
 */
export function parsePs3WebmanCpursx(html: string, ip: string): Ps3WebmanInfo {
	const stripped = html
		.replace(/<script[\s\S]*?<\/script>/gi, ' ')
		.replace(/<style[\s\S]*?<\/style>/gi, ' ')
		.replace(/<br\s*\/?>/gi, ' | ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&deg;/gi, '°')
		.replace(/&#176;/gi, '°')
		.replace(/&nbsp;/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();

	const cpuMatch = stripped.match(/CPU\s*[:=]\s*(\d{2,3})\s*°?\s*C/i);
	const rsxMatch = stripped.match(/RSX\s*[:=]\s*(\d{2,3})\s*°?\s*C/i);
	const fanMatch = stripped.match(/FAN(?:\s+SPEED)?\s*[:=]\s*(\d{1,3})\s*%/i);

	// webMAN formats HDD free space like "HDD: 142.8 GB" or "142.8 GB free" or "HDD: 142.80 GB / 465.76 GB"
	let storageUsedGb: number | undefined;
	let storageTotalGb: number | undefined;
	let storagePercent: number | undefined;

	const hddPair = stripped.match(/HDD[^0-9]*([\d.]+)\s*GB\s*\/\s*([\d.]+)\s*GB/i);
	if (hddPair) {
		const first = Number(hddPair[1]);
		const total = Number(hddPair[2]);
		if (Number.isFinite(first) && Number.isFinite(total) && total > 0) {
			// webMAN displays FREE / TOTAL or USED / TOTAL; if "free" appears nearby treat first as free
			const isFree = /free/i.test(stripped.slice(Math.max(0, (hddPair.index || 0) - 20), (hddPair.index || 0) + hddPair[0].length + 20));
			storageTotalGb = Math.round(total * 10) / 10;
			storageUsedGb = Math.round((isFree ? Math.max(0, total - first) : first) * 10) / 10;
			storagePercent = Math.max(0, Math.min(100, Math.round((storageUsedGb / storageTotalGb) * 1000) / 10));
		}
	}

	// Detect currently running game / XMB in webMAN header (e.g. "BLES01807 Grand Theft Auto V" or "XMB")
	let nowPlaying: string | undefined;
	const gameTitleMatch = html.match(/<h2[^>]*>([^<]{2,120})<\/h2>/i) || html.match(/title="([^"]{2,100})"\s*href="\/play\.ps3"/i);
	if (gameTitleMatch?.[1]) {
		const cleaned = gameTitleMatch[1].replace(/\s+/g, ' ').trim();
		if (cleaned && !/webman/i.test(cleaned)) {
			nowPlaying = cleaned;
		}
	} else if (/\bXMB\b/.test(stripped)) {
		nowPlaying = 'XMB';
	}

	const hasWebmanBrand = /\bwebman(?:\s+mod)?\b/i.test(stripped);
	const hasPs3Endpoints = /href=["']\/(?:restart|shutdown|refresh|setup|mount|play|cpursx)\.ps3/i.test(html);
	const hasDualTemps = Boolean(cpuMatch && rsxMatch);
	const isWebman = Boolean(
		hasDualTemps ||
			(rsxMatch && (fanMatch || hasWebmanBrand)) ||
			(hasWebmanBrand && (hasPs3Endpoints || Boolean(cpuMatch) || Boolean(fanMatch))) ||
			hasPs3Endpoints
	);

	return {
		ip,
		reachable: true,
		webmanActive: isWebman,
		state: 'awake',
		cpuTempC: cpuMatch ? Number(cpuMatch[1]) : undefined,
		gpuTempC: rsxMatch ? Number(rsxMatch[1]) : undefined,
		fanPercent: fanMatch ? Number(fanMatch[1]) : undefined,
		storageUsedGb,
		storageTotalGb,
		storagePercent,
		nowPlaying,
		rawSummary: stripped.slice(0, 200),
	};
}

function sendDdpSearch(targetIp: string, platform: 'ps4' | 'ps5', timeoutMs: number, broadcast: boolean): Promise<PlayStationDdpInfo[]> {
	return new Promise((resolve) => {
		const spec = DDP_PORTS[platform];
		const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
		const found = new Map<string, PlayStationDdpInfo>();
		let settled = false;

		const finish = () => {
			if (settled) return;
			settled = true;
			try {
				socket.close();
			} catch {}
			resolve(Array.from(found.values()));
		};

		const timer = setTimeout(finish, timeoutMs);

		socket.on('error', () => {
			clearTimeout(timer);
			finish();
		});

		socket.on('message', (msg, rinfo) => {
			const parsed = parsePlayStationDdpResponse(msg.toString('utf8'), rinfo.address, platform);
			if (parsed) {
				found.set(parsed.ip, parsed);
				if (!broadcast) {
					clearTimeout(timer);
					finish();
				}
			}
		});

		socket.bind(0, () => {
			try {
				if (broadcast) {
					socket.setBroadcast(true);
				}
				const payload = Buffer.from(`SRCH * HTTP/1.1\r\ndevice-discovery-protocol-version:${spec.version}\r\n\r\n`, 'utf8');
				socket.send(payload, 0, payload.length, spec.port, targetIp);
			} catch {
				clearTimeout(timer);
				finish();
			}
		});
	});
}

/**
 * Broadcasts Sony DDP discovery on LAN for both PS4 (UDP 987) and PS5 (UDP 9302).
 */
export async function discoverPlayStations(broadcastIp = '255.255.255.255', timeoutMs = 1400): Promise<PlayStationDdpInfo[]> {
	const [ps4s, ps5s] = await Promise.all([sendDdpSearch(broadcastIp, 'ps4', timeoutMs, true), sendDdpSearch(broadcastIp, 'ps5', timeoutMs, true)]);
	const byIp = new Map<string, PlayStationDdpInfo>();
	for (const item of [...ps4s, ...ps5s]) {
		byIp.set(item.ip, item);
	}
	return Array.from(byIp.values());
}

/**
 * Unicast Sony DDP query for a single PS4 or PS5.
 */
export async function pollPlayStationDdp(ip: string, platform: 'ps4' | 'ps5' = 'ps4', timeoutMs = 1200): Promise<PlayStationDdpInfo | null> {
	const results = await sendDdpSearch(ip, platform, timeoutMs, false);
	return results[0] ?? null;
}

/**
 * Sends a Sony DDP WAKEUP packet to wake a PS4 or PS5 from Rest Mode.
 * Requires the console's paired `user-credential` hex token (PS4 Second Screen / PS5 credential).
 */
export async function wakePlayStation(ip: string, platform: 'ps4' | 'ps5' = 'ps4', psnCredential?: string): Promise<{ ok: boolean; message?: string; error?: string }> {
	const cred = psnCredential?.trim();
	if (!cred) {
		return {
			ok: false,
			error:
				platform === 'ps4'
					? 'PS4 Wake requires a paired Second Screen credential in Device settings (Rest Mode + Stay Connected must be enabled on PS4).'
					: 'PS5 Wake requires a paired PSN user-credential in Device settings.',
		};
	}

	const spec = DDP_PORTS[platform];
	const payload = Buffer.from(
		['WAKEUP * HTTP/1.1', 'client-type:a', 'auth-type:C', 'model:w', 'app-type:r', `user-credential:${cred}`, `device-discovery-protocol-version:${spec.version}`, '', ''].join('\r\n'),
		'utf8'
	);

	return new Promise((resolve) => {
		const socket = dgram.createSocket('udp4');
		let settled = false;
		const finish = (res: { ok: boolean; message?: string; error?: string }) => {
			if (settled) return;
			settled = true;
			try {
				socket.close();
			} catch {}
			resolve(res);
		};

		const timer = setTimeout(() => {
			// Many PS4/PS5 units wake immediately without replying to WAKEUP
			finish({ ok: true, message: `Sent ${platform.toUpperCase()} DDP WAKEUP packet to ${ip}` });
		}, 1200);

		socket.on('error', (err) => {
			clearTimeout(timer);
			finish({ ok: false, error: err.message });
		});

		socket.on('message', (msg) => {
			clearTimeout(timer);
			const text = msg.toString('utf8');
			if (/HTTP\/1\.1\s+200/i.test(text)) {
				finish({ ok: true, message: `${platform.toUpperCase()} accepted WAKEUP (${ip})` });
			} else if (/HTTP\/1\.1\s+620/i.test(text)) {
				finish({ ok: true, message: `${platform.toUpperCase()} is waking from Rest Mode (${ip})` });
			} else {
				finish({ ok: false, error: `Unexpected ${platform.toUpperCase()} response: ${text.split(/\r?\n/)[0] || 'unknown'}` });
			}
		});

		socket.send(payload, 0, payload.length, spec.port, ip, (err) => {
			if (err) {
				clearTimeout(timer);
				finish({ ok: false, error: err.message });
			}
		});
	});
}

/**
 * Polls a PS3 running HEN + webMAN MOD over its local HTTP endpoint (`http://<ip>/cpursx.ps3`).
 * If HEN is not yet enabled, falls back to checking if the PS3 is reachable on LAN.
 */
export async function pollPs3Webman(ip: string, timeoutMs = 1300): Promise<Ps3WebmanInfo> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), timeoutMs);
	try {
		const res = await fetch(`http://${ip}/cpursx.ps3`, { signal: ctrl.signal });
		clearTimeout(timer);
		if (res.ok) {
			const html = await res.text();
			return parsePs3WebmanCpursx(html, ip);
		}
	} catch {
		clearTimeout(timer);
	}

	// Fallback: check if PS3 is powered on (even before HEN is enabled, FTP/web/UPnP or TCP probe)
	const [p80, p21] = await Promise.all([checkTcpPort(ip, 80, 450), checkTcpPort(ip, 21, 450)]);
	if (p80 || p21) {
		return {
			ip,
			reachable: true,
			webmanActive: false,
			state: 'awake',
		};
	}

	return {
		ip,
		reachable: false,
		webmanActive: false,
		state: 'off',
	};
}

/**
 * Executes Restart or Shutdown on a PS3 running HEN + webMAN MOD (`GET /restart.ps3` or `/shutdown.ps3`).
 */
export async function sendPs3WebmanPower(ip: string, action: PowerAction): Promise<{ ok: boolean; message?: string; error?: string }> {
	if (action === 'sleep') {
		return { ok: false, error: 'PS3 does not support Sleep / Rest Mode — use Restart or Shutdown instead.' };
	}

	const endpoint = action === 'restart' ? '/restart.ps3' : '/shutdown.ps3';
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 3000);
	try {
		const res = await fetch(`http://${ip}${endpoint}`, { signal: ctrl.signal });
		clearTimeout(timer);
		if (!res.ok) {
			return { ok: false, error: `webMAN MOD returned HTTP ${res.status} for ${endpoint}` };
		}
		return { ok: true, message: `Sent webMAN ${action} command to PS3 (${ip})` };
	} catch (err) {
		clearTimeout(timer);
		return {
			ok: false,
			error: err instanceof Error ? `PS3 webMAN MOD unreachable (${err.message}). Make sure HEN is enabled.` : 'PS3 webMAN MOD unreachable',
		};
	}
}

/**
 * Polls one or more configured PlayStation consoles (PS3 webMAN / PS4 DDP / PS5 DDP)
 * and returns normalized Pulse telemetry objects.
 */
export async function pollConsoles(targets: Array<{ deviceId: string; ip: string; consolePlatform: ConsolePlatform }>): Promise<ConsolePollResult[]> {
	return Promise.all(
		targets.map(async (target): Promise<ConsolePollResult> => {
			const now = new Date().toISOString();

			if (target.consolePlatform === 'ps3') {
				const info = await pollPs3Webman(target.ip);
				return {
					deviceId: target.deviceId,
					ip: target.ip,
					consolePlatform: 'ps3',
					online: info.reachable && info.state === 'awake',
					consoleState: info.state,
					telemetry: info.reachable
						? {
								cpuPercent: 0,
								ramPercent: 0,
								ramUsedMb: 0,
								ramTotalMb: 0,
								uptimeSeconds: 0,
								lanIp: target.ip,
								os: 'playstation',
								osVersion: info.webmanActive ? 'PS3 (HEN / webMAN)' : 'PlayStation 3',
								consoleState: info.state,
								nowPlaying: info.nowPlaying,
								cpuTempC: info.cpuTempC,
								gpuTempC: info.gpuTempC,
								fanPercent: info.fanPercent,
								webmanActive: info.webmanActive,
								storagePercent: info.storagePercent,
								storageUsedGb: info.storageUsedGb,
								storageTotalGb: info.storageTotalGb,
								timestamp: now,
							}
						: undefined,
				};
			}

			const ddp = await pollPlayStationDdp(target.ip, target.consolePlatform);
			if (!ddp) {
				return {
					deviceId: target.deviceId,
					ip: target.ip,
					consolePlatform: target.consolePlatform,
					online: false,
					consoleState: 'off',
				};
			}

			return {
				deviceId: target.deviceId,
				ip: target.ip,
				consolePlatform: ddp.platform,
				online: ddp.state === 'awake',
				consoleState: ddp.state,
				telemetry: {
					cpuPercent: 0,
					ramPercent: 0,
					ramUsedMb: 0,
					ramTotalMb: 0,
					uptimeSeconds: 0,
					lanIp: target.ip,
					os: 'playstation',
					osVersion: ddp.platform === 'ps5' ? 'PlayStation 5' : 'PlayStation 4',
					consoleState: ddp.state,
					nowPlaying: ddp.nowPlaying,
					nowPlayingId: ddp.nowPlayingId,
					timestamp: now,
				},
			};
		})
	);
}
