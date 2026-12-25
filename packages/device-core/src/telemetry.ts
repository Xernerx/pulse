import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { promisify } from 'node:util';
import { computeBroadcastIp, isValidMacAddress, normalizeMacAddress, type DeviceOs, type DeviceTelemetry, type DeviceType } from '@xernerx/pulse-shared';

const execFileAsync = promisify(execFile);

export interface DetectedOsInfo {
	os: DeviceOs;
	osVersion: string;
	hostname: string;
	suggestedDeviceType: DeviceType;
}

export interface PrimaryNetworkInfo {
	interfaceName: string;
	lanIp: string;
	netmask: string;
	broadcastIp: string;
	macAddress: string;
}

/**
 * Detects OS type, human-readable version, and smart default deviceType
 * (e.g. Windows Server -> 'server', otherwise 'workstation').
 */
export function detectOsInfo(): DetectedOsInfo {
	const platform = os.platform();
	const hostname = os.hostname();
	const release = os.release();
	const rawVersion = typeof os.version === 'function' ? os.version() : release;

	if (platform === 'win32') {
		const lower = rawVersion.toLowerCase();
		const isServer = lower.includes('server');
		const osVersion = rawVersion || `Windows ${release}`;
		return {
			os: 'windows',
			osVersion,
			hostname,
			suggestedDeviceType: isServer ? 'server' : 'workstation',
		};
	}

	if (platform === 'darwin') {
		return {
			os: 'macos',
			osVersion: rawVersion || `macOS ${release}`,
			hostname,
			suggestedDeviceType: 'workstation',
		};
	}

	if (platform === 'linux') {
		return {
			os: 'linux',
			osVersion: rawVersion || `Linux ${release}`,
			hostname,
			suggestedDeviceType: 'workstation',
		};
	}

	return {
		os: 'unknown',
		osVersion: rawVersion || release,
		hostname,
		suggestedDeviceType: 'other',
	};
}

/**
 * Returns the primary active non-internal IPv4 network interface (prefers Ethernet over Wi-Fi/virtual).
 */
export function getPrimaryNetworkInfo(): PrimaryNetworkInfo | null {
	const interfaces = os.networkInterfaces();
	const candidates: Array<PrimaryNetworkInfo & { score: number }> = [];

	for (const [name, entries] of Object.entries(interfaces)) {
		if (!entries) continue;
		const lower = name.toLowerCase();
		for (const entry of entries) {
			if (entry.family !== 'IPv4' || entry.internal) continue;
			if (!entry.mac || entry.mac === '00:00:00:00:00:00' || !isValidMacAddress(entry.mac)) {
				continue;
			}

			let score = 10;
			if (lower.includes('ethernet') || lower.startsWith('eth') || lower.startsWith('en')) {
				score += 30;
			}
			if (lower.includes('wi-fi') || lower.includes('wifi') || lower.startsWith('wlan')) {
				score += 15;
			}
			if (
				lower.includes('tailscale') ||
				lower.includes('vethernet') ||
				lower.includes('vmware') ||
				lower.includes('virtual') ||
				lower.includes('docker') ||
				lower.includes('wsl') ||
				lower.includes('hyper-v') ||
				lower.includes('zerotier')
			) {
				score -= 25;
			}
			if (entry.address.startsWith('169.254.')) {
				score -= 40;
			}

			candidates.push({
				interfaceName: name,
				lanIp: entry.address,
				netmask: entry.netmask,
				broadcastIp: computeBroadcastIp(entry.address, entry.netmask),
				macAddress: normalizeMacAddress(entry.mac),
				score,
			});
		}
	}

	candidates.sort((a, b) => b.score - a.score);
	if (candidates.length === 0) return null;
	const best = candidates[0]!;
	return {
		interfaceName: best.interfaceName,
		lanIp: best.lanIp,
		netmask: best.netmask,
		broadcastIp: best.broadcastIp,
		macAddress: best.macAddress,
	};
}

let cachedTailscaleIp: { value: string | undefined; expiresAt: number } = {
	value: undefined,
	expiresAt: 0,
};

export async function detectTailscaleIp(): Promise<string | undefined> {
	if (Date.now() < cachedTailscaleIp.expiresAt) {
		return cachedTailscaleIp.value;
	}

	try {
		const { stdout } = await execFileAsync('tailscale', ['ip', '-4'], { timeout: 2000 });
		const ip = stdout.trim().split(/\r?\n/)[0]?.trim();
		const valid = ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : undefined;
		cachedTailscaleIp = { value: valid, expiresAt: Date.now() + 60_000 };
		return valid;
	} catch {
		cachedTailscaleIp = { value: undefined, expiresAt: Date.now() + 60_000 };
		return undefined;
	}
}

export function checkTcpPort(host: string, port: number, timeoutMs = 450): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = new net.Socket();
		let settled = false;

		const finish = (open: boolean) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(open);
		};

		socket.setTimeout(timeoutMs);
		socket.once('connect', () => finish(true));
		socket.once('timeout', () => finish(false));
		socket.once('error', () => finish(false));
		socket.connect(port, host);
	});
}

let previousCpuSnapshot: { idle: number; total: number } | null = null;

function sampleCpuPercent(): number {
	const cpus = os.cpus();
	let idle = 0;
	let total = 0;
	for (const cpu of cpus) {
		idle += cpu.times.idle;
		total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
	}

	if (!previousCpuSnapshot) {
		previousCpuSnapshot = { idle, total };
		return 0;
	}

	const idleDelta = idle - previousCpuSnapshot.idle;
	const totalDelta = total - previousCpuSnapshot.total;
	previousCpuSnapshot = { idle, total };

	if (totalDelta <= 0) return 0;
	const usage = ((totalDelta - idleDelta) / totalDelta) * 100;
	return Math.max(0, Math.min(100, Math.round(usage * 10) / 10));
}

function sampleStorageInfo(): { storagePercent?: number; storageUsedGb?: number; storageTotalGb?: number } {
	try {
		if (typeof fs.statfsSync !== 'function') return {};
		const targetPath = os.platform() === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/';
		const stats = fs.statfsSync(targetPath);
		const totalBytes = Number(stats.blocks) * Number(stats.bsize);
		const freeBytes = Number(stats.bavail) * Number(stats.bsize);
		if (!Number.isFinite(totalBytes) || totalBytes <= 0) return {};
		const usedBytes = Math.max(0, totalBytes - freeBytes);
		const gb = 1024 * 1024 * 1024;
		return {
			storagePercent: Math.max(0, Math.min(100, Math.round((usedBytes / totalBytes) * 1000) / 10)),
			storageUsedGb: Math.round((usedBytes / gb) * 10) / 10,
			storageTotalGb: Math.round((totalBytes / gb) * 10) / 10,
		};
	} catch {
		return {};
	}
}

export async function collectTelemetry(): Promise<DeviceTelemetry> {
	const osInfo = detectOsInfo();
	const netInfo = getPrimaryNetworkInfo();
	const totalMem = os.totalmem();
	const freeMem = os.freemem();
	const usedMem = Math.max(0, totalMem - freeMem);
	const ramPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0;
	const storage = sampleStorageInfo();

	const [tailscaleIp, sshOpen, rdpOpen] = await Promise.all([detectTailscaleIp(), checkTcpPort('127.0.0.1', 22, 350), checkTcpPort('127.0.0.1', 3389, 350)]);

	return {
		cpuPercent: sampleCpuPercent(),
		ramPercent,
		ramUsedMb: Math.round(usedMem / (1024 * 1024)),
		ramTotalMb: Math.round(totalMem / (1024 * 1024)),
		...storage,
		uptimeSeconds: Math.floor(os.uptime()),
		lanIp: netInfo?.lanIp,
		macAddress: netInfo?.macAddress,
		broadcastIp: netInfo?.broadcastIp,
		tailscaleIp,
		sshOpen,
		rdpOpen,
		os: osInfo.os,
		osVersion: osInfo.osVersion,
		timestamp: new Date().toISOString(),
	};
}
