import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { promisify } from 'node:util';
import {
	computeBroadcastIp,
	isValidMacAddress,
	normalizeMacAddress,
	type DeviceOs,
	type DeviceTelemetry,
	type DeviceType,
	type IpAssignmentMode,
	type NetworkConnectionType,
	type NetworkFingerprint,
	type StorageVolume,
} from '@xernerx/pulse-shared';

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
		let prettyName: string | undefined;
		try {
			const osRelease = fs.readFileSync('/etc/os-release', 'utf8');
			const match = /^PRETTY_NAME="?([^"\r\n]+)"?/m.exec(osRelease);
			prettyName = match?.[1]?.trim();
		} catch {
			// ignore
		}
		return {
			os: 'linux',
			osVersion: prettyName || rawVersion || `Linux ${release}`,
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

export function isVirtualInterfaceName(name: string): boolean {
	const lower = name.toLowerCase();
	return (
		lower.includes('tailscale') ||
		lower.includes('vethernet') ||
		lower.includes('vmware') ||
		lower.includes('virtual') ||
		lower.includes('docker') ||
		lower.includes('wsl') ||
		lower.includes('hyper-v') ||
		lower.includes('zerotier') ||
		lower.includes('podman') ||
		lower.includes('flannel') ||
		lower.includes('virbr') ||
		lower.startsWith('br-') ||
		lower.startsWith('veth') ||
		lower.startsWith('cni') ||
		lower.startsWith('utun') ||
		lower.startsWith('tun') ||
		lower.startsWith('tap') ||
		lower.startsWith('wg')
	);
}

function collectScoredNetworkInfos(): Array<PrimaryNetworkInfo & { score: number; virtual: boolean }> {
	const interfaces = os.networkInterfaces();
	const candidates: Array<PrimaryNetworkInfo & { score: number; virtual: boolean }> = [];

	for (const [name, entries] of Object.entries(interfaces)) {
		if (!entries) continue;
		const lower = name.toLowerCase();
		const virtual = isVirtualInterfaceName(name);
		for (const entry of entries) {
			if (entry.family !== 'IPv4' || entry.internal) continue;
			if (!entry.mac || entry.mac === '00:00:00:00:00:00' || !isValidMacAddress(entry.mac)) {
				continue;
			}

			let score = 10;
			if (!virtual && (lower.includes('ethernet') || lower.startsWith('eth') || lower.startsWith('en'))) {
				score += 30;
			}
			if (!virtual && (lower.includes('wi-fi') || lower.includes('wifi') || lower.startsWith('wlan') || lower.startsWith('wl'))) {
				score += 15;
			}
			if (virtual) {
				score -= 40;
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
				virtual,
			});
		}
	}

	candidates.sort((a, b) => b.score - a.score);
	return candidates;
}

/**
 * Returns all active non-virtual physical IPv4 network interfaces (Ethernet / Wi-Fi),
 * excluding Docker bridges, veth pairs, Tailscale, WSL, Hyper-V, etc.
 */
export function getAllPhysicalNetworkInfos(): PrimaryNetworkInfo[] {
	const scored = collectScoredNetworkInfos();
	const physical = scored.filter((c) => !c.virtual && !c.lanIp.startsWith('169.254.'));
	const list = physical.length > 0 ? physical : scored.slice(0, 1);
	return list.map(({ interfaceName, lanIp, netmask, broadcastIp, macAddress }) => ({
		interfaceName,
		lanIp,
		netmask,
		broadcastIp,
		macAddress,
	}));
}

/**
 * Returns the primary active non-internal IPv4 network interface (prefers Ethernet over Wi-Fi/virtual).
 */
export function getPrimaryNetworkInfo(): PrimaryNetworkInfo | null {
	const candidates = collectScoredNetworkInfos();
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

function statVolume(mountLabel: string, targetPath: string): StorageVolume | null {
	try {
		if (typeof fs.statfsSync !== 'function') return null;
		const stats = fs.statfsSync(targetPath);
		const totalBytes = Number(stats.blocks) * Number(stats.bsize);
		const freeBytes = Number(stats.bavail) * Number(stats.bsize);
		if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
		const gb = 1024 * 1024 * 1024;
		const totalGb = Math.round((totalBytes / gb) * 10) / 10;
		// Skip tiny virtual/EFI partitions (< 1 GB)
		if (totalGb < 1) return null;
		const usedBytes = Math.max(0, totalBytes - freeBytes);
		const usedGb = Math.round((usedBytes / gb) * 10) / 10;
		const percent = Math.max(0, Math.min(100, Math.round((usedBytes / totalBytes) * 1000) / 10));
		return {
			mount: mountLabel,
			usedGb,
			totalGb,
			percent,
		};
	} catch {
		return null;
	}
}

function sampleStorageInfo(): {
	storagePercent?: number;
	storageUsedGb?: number;
	storageTotalGb?: number;
	storageVolumes?: StorageVolume[];
} {
	if (typeof fs.statfsSync !== 'function') return {};
	const volumes: StorageVolume[] = [];
	const platform = os.platform();

	if (platform === 'win32') {
		for (let code = 67; code <= 90; code += 1) {
			const letter = String.fromCharCode(code);
			const vol = statVolume(`${letter}:`, `${letter}:\\`);
			if (vol) volumes.push(vol);
		}
	} else if (platform === 'darwin') {
		const rootVol = statVolume('/', '/');
		if (rootVol) volumes.push(rootVol);
		try {
			const entries = fs.readdirSync('/Volumes', { withFileTypes: true });
			for (const entry of entries) {
				if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
				const full = `/Volumes/${entry.name}`;
				const vol = statVolume(entry.name, full);
				if (vol && (!rootVol || Math.abs(vol.totalGb - rootVol.totalGb) > 0.5 || Math.abs(vol.usedGb - rootVol.usedGb) > 0.5)) {
					volumes.push(vol);
				}
			}
		} catch {
			// ignore
		}
	} else {
		// Linux: inspect /proc/mounts for real block devices, deduplicated by device path
		const seenDevices = new Set<string>();
		const seenMounts = new Set<string>();
		try {
			const raw = fs.readFileSync('/proc/mounts', 'utf8');
			for (const line of raw.split('\n')) {
				const parts = line.trim().split(/\s+/);
				if (parts.length < 3) continue;
				const [dev, rawMount, fsType] = parts;
				if (!dev || !rawMount || !fsType) continue;
				if (!dev.startsWith('/dev/')) continue;
				if (dev.startsWith('/dev/loop')) continue;
				if (/^(squashfs|tmpfs|devtmpfs|overlay|proc|sysfs|cgroup2?|iso9660|vfat)$/i.test(fsType)) continue;
				const mount = rawMount.replace(/\\040/g, ' ');
				if (mount.startsWith('/boot') || mount.startsWith('/snap') || mount.startsWith('/var/lib/docker') || mount.startsWith('/run')) continue;
				if (seenDevices.has(dev) || seenMounts.has(mount)) continue;
				const vol = statVolume(mount, mount);
				if (vol) {
					seenDevices.add(dev);
					seenMounts.add(mount);
					volumes.push(vol);
				}
			}
		} catch {
			// fallback to root mount
		}
		if (volumes.length === 0) {
			const rootVol = statVolume('/', '/');
			if (rootVol) volumes.push(rootVol);
		}
	}

	if (volumes.length === 0) return {};

	const capped = volumes.slice(0, 12);
	const totalGb = Math.round(capped.reduce((acc, v) => acc + v.totalGb, 0) * 10) / 10;
	const usedGb = Math.round(capped.reduce((acc, v) => acc + v.usedGb, 0) * 10) / 10;
	const percent = totalGb > 0 ? Math.max(0, Math.min(100, Math.round((usedGb / totalGb) * 1000) / 10)) : 0;

	return {
		storagePercent: percent,
		storageUsedGb: usedGb,
		storageTotalGb: totalGb,
		storageVolumes: capped,
	};
}

let cachedFingerprint: { value: NetworkFingerprint; expiresAt: number } | null = null;

function computeSubnetCidr(ip?: string, netmask?: string): string | undefined {
	if (!ip || !netmask) return undefined;
	const ipParts = ip.split('.').map(Number);
	const maskParts = netmask.split('.').map(Number);
	if (ipParts.length !== 4 || maskParts.length !== 4) return undefined;
	if (ipParts.some((n) => Number.isNaN(n)) || maskParts.some((n) => Number.isNaN(n))) return undefined;
	const net = ipParts.map((p, i) => p & maskParts[i]!);
	let bits = 0;
	for (const m of maskParts) {
		let v = m;
		while (v > 0) {
			bits += v & 1;
			v >>= 1;
		}
	}
	return `${net.join('.')}/${bits}`;
}

async function detectGatewayWindows(): Promise<{ gatewayIp?: string; gatewayMac?: string }> {
	try {
		const { stdout: routeOut } = await execFileAsync('route.exe', ['print', '0.0.0.0'], { timeout: 2500, windowsHide: true });
		const match = routeOut.match(/0\.0\.0\.0\s+0\.0\.0\.0\s+(\d{1,3}(?:\.\d{1,3}){3})/);
		const gatewayIp = match?.[1];
		if (!gatewayIp) return {};

		const { stdout: arpOut } = await execFileAsync('arp.exe', ['-a', gatewayIp], { timeout: 2000, windowsHide: true });
		const macMatch = arpOut.match(new RegExp(`${gatewayIp.replace(/\./g, '\\.')}\\s+([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})`, 'i'));
		const rawMac = macMatch?.[1];
		return {
			gatewayIp,
			gatewayMac: rawMac && isValidMacAddress(rawMac) ? normalizeMacAddress(rawMac) : undefined,
		};
	} catch {
		return {};
	}
}

async function detectSsidWindows(): Promise<string | undefined> {
	try {
		const { stdout } = await execFileAsync('netsh.exe', ['wlan', 'show', 'interfaces'], { timeout: 2000, windowsHide: true });
		const match = stdout.match(/^\s*SSID\s*:\s*(.+)$/im);
		const ssid = match?.[1]?.trim();
		return ssid && ssid.length > 0 ? ssid : undefined;
	} catch {
		return undefined;
	}
}

function detectGatewayLinux(): { gatewayIp?: string; gatewayMac?: string } {
	try {
		const routeRaw = fs.readFileSync('/proc/net/route', 'utf8');
		let gatewayIp: string | undefined;
		for (const line of routeRaw.split('\n').slice(1)) {
			const cols = line.trim().split(/\s+/);
			if (cols.length >= 3 && cols[1] === '00000000' && cols[2] && cols[2].length === 8) {
				const hex = cols[2];
				const octets = [parseInt(hex.slice(6, 8), 16), parseInt(hex.slice(4, 6), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(0, 2), 16)];
				if (octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
					gatewayIp = octets.join('.');
					break;
				}
			}
		}
		if (!gatewayIp) return {};

		const arpRaw = fs.readFileSync('/proc/net/arp', 'utf8');
		for (const line of arpRaw.split('\n').slice(1)) {
			const cols = line.trim().split(/\s+/);
			if (cols[0] === gatewayIp && cols[3] && isValidMacAddress(cols[3])) {
				return { gatewayIp, gatewayMac: normalizeMacAddress(cols[3]) };
			}
		}
		return { gatewayIp };
	} catch {
		return {};
	}
}

async function detectSsidLinux(): Promise<string | undefined> {
	try {
		const { stdout } = await execFileAsync('iwgetid', ['-r'], { timeout: 1500 });
		const ssid = stdout.trim();
		return ssid || undefined;
	} catch {
		return undefined;
	}
}

async function detectGatewayMacOs(): Promise<{ gatewayIp?: string; gatewayMac?: string }> {
	try {
		const { stdout: routeOut } = await execFileAsync('route', ['-n', 'get', 'default'], { timeout: 2000 });
		const gwMatch = routeOut.match(/gateway:\s*(\d{1,3}(?:\.\d{1,3}){3})/i);
		const gatewayIp = gwMatch?.[1];
		if (!gatewayIp) return {};
		const { stdout: arpOut } = await execFileAsync('arp', ['-n', gatewayIp], { timeout: 2000 });
		const macMatch = arpOut.match(/at\s+([0-9a-f]{1,2}(?::[0-9a-f]{1,2}){5})/i);
		const rawMac = macMatch?.[1]
			?.split(':')
			.map((p) => p.padStart(2, '0'))
			.join(':');
		return {
			gatewayIp,
			gatewayMac: rawMac && isValidMacAddress(rawMac) ? normalizeMacAddress(rawMac) : undefined,
		};
	} catch {
		return {};
	}
}

export interface LocalNetworkLinkInfo {
	connectionType: NetworkConnectionType;
	ipAssignment: IpAssignmentMode;
	dhcpServerIp?: string;
}

let cachedLinkInfo: { value: LocalNetworkLinkInfo; expiresAt: number } | null = null;

function inferConnectionTypeFromIfaceName(interfaceName?: string): NetworkConnectionType {
	if (!interfaceName) return 'unknown';
	const lower = interfaceName.toLowerCase();
	if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan') || lower.includes('wireless') || /^wl/.test(lower)) {
		return 'wifi';
	}
	if (lower.includes('ethernet') || /^eth\d*/.test(lower) || /^enp\d*/.test(lower) || /^eno\d*/.test(lower) || /^ens\d*/.test(lower)) {
		return 'ethernet';
	}
	return 'unknown';
}

export function getCachedLocalNetworkLinkInfo(): LocalNetworkLinkInfo {
	if (cachedLinkInfo) return cachedLinkInfo.value;
	const netInfo = getPrimaryNetworkInfo();
	return {
		connectionType: inferConnectionTypeFromIfaceName(netInfo?.interfaceName),
		ipAssignment: 'unknown',
	};
}

export async function detectLocalNetworkLinkInfo(forceRefresh = false): Promise<LocalNetworkLinkInfo> {
	if (!forceRefresh && cachedLinkInfo && Date.now() < cachedLinkInfo.expiresAt) {
		return cachedLinkInfo.value;
	}

	const netInfo = getPrimaryNetworkInfo();
	const fallbackConn = inferConnectionTypeFromIfaceName(netInfo?.interfaceName);
	let connectionType: NetworkConnectionType = fallbackConn;
	let ipAssignment: IpAssignmentMode = 'unknown';
	let dhcpServerIp: string | undefined;

	const platform = os.platform();
	if (netInfo) {
		if (platform === 'win32') {
			try {
				const psCmd =
					`$ip = Get-NetIPAddress -IPAddress '${netInfo.lanIp}' -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
					`if ($ip) { ` +
					`$ad = Get-NetAdapter -InterfaceIndex $ip.InterfaceIndex -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
					`$cfg = Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "InterfaceIndex=$($ip.InterfaceIndex)" -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
					`[pscustomobject]@{ prefixOrigin = [string]$ip.PrefixOrigin; dhcpEnabled = [bool]$cfg.DHCPEnabled; dhcpServer = [string]$cfg.DHCPServer; media = [string]$ad.PhysicalMediaType; name = [string]$ad.Name } | ConvertTo-Json -Compress ` +
					`}`;
				const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
					timeout: 3500,
					windowsHide: true,
				});
				const trimmed = stdout.trim();
				if (trimmed.startsWith('{')) {
					const parsed = JSON.parse(trimmed) as {
						prefixOrigin?: string;
						dhcpEnabled?: boolean;
						dhcpServer?: string;
						media?: string;
						name?: string;
					};
					const mediaStr = `${parsed.media || ''} ${parsed.name || ''}`.toLowerCase();
					if (mediaStr.includes('802.11') || mediaStr.includes('wireless') || mediaStr.includes('wi-fi') || mediaStr.includes('wifi')) {
						connectionType = 'wifi';
					} else if (mediaStr.includes('802.3') || mediaStr.includes('ethernet')) {
						connectionType = 'ethernet';
					}
					if (parsed.prefixOrigin?.toLowerCase() === 'dhcp' || parsed.dhcpEnabled === true) {
						ipAssignment = 'dhcp';
					} else if (parsed.prefixOrigin?.toLowerCase() === 'manual' || parsed.dhcpEnabled === false) {
						ipAssignment = 'static';
					}
					if (parsed.dhcpServer && /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.dhcpServer.trim()) && parsed.dhcpServer.trim() !== '255.255.255.255') {
						dhcpServerIp = parsed.dhcpServer.trim();
					}
				}
			} catch {
				// keep fallback
			}
		} else if (platform === 'linux') {
			try {
				if (fs.existsSync(`/sys/class/net/${netInfo.interfaceName}/wireless`)) {
					connectionType = 'wifi';
				} else if (fs.existsSync(`/sys/class/net/${netInfo.interfaceName}`)) {
					connectionType = 'ethernet';
				}
			} catch {}
			try {
				const { stdout } = await execFileAsync('ip', ['-4', 'addr', 'show', 'dev', netInfo.interfaceName], { timeout: 1500 });
				if (/\bdynamic\b/i.test(stdout)) {
					ipAssignment = 'dhcp';
				} else if (stdout.includes(netInfo.lanIp)) {
					ipAssignment = 'static';
				}
			} catch {}
		} else if (platform === 'darwin') {
			try {
				const { stdout } = await execFileAsync('networksetup', ['-listallhardwareports'], { timeout: 1500 });
				const blocks = stdout.split(/\n\s*\n/);
				for (const block of blocks) {
					if (block.includes(`Device: ${netInfo.interfaceName}`)) {
						if (/wi-fi|airport/i.test(block)) connectionType = 'wifi';
						else if (/ethernet|thunderbolt|usb.*lan/i.test(block)) connectionType = 'ethernet';
						break;
					}
				}
			} catch {}
			try {
				const { stdout } = await execFileAsync('ipconfig', ['getpacket', netInfo.interfaceName], { timeout: 1500 });
				if (/yiaddr\s*=/.test(stdout)) {
					ipAssignment = 'dhcp';
					const srvMatch = /server_identifier[^=]*=\s*(\d{1,3}(?:\.\d{1,3}){3})/.exec(stdout);
					if (srvMatch?.[1]) dhcpServerIp = srvMatch[1];
				} else {
					ipAssignment = 'static';
				}
			} catch {
				ipAssignment = 'static';
			}
		}
	}

	const value: LocalNetworkLinkInfo = {
		connectionType,
		ipAssignment,
		...(dhcpServerIp ? { dhcpServerIp } : {}),
	};
	cachedLinkInfo = { value, expiresAt: Date.now() + 60_000 };
	return value;
}

export async function detectCurrentNetworkFingerprint(forceRefresh = false): Promise<NetworkFingerprint> {
	if (!forceRefresh && cachedFingerprint && Date.now() < cachedFingerprint.expiresAt) {
		return cachedFingerprint.value;
	}

	const netInfo = getPrimaryNetworkInfo();
	const subnetCidr = computeSubnetCidr(netInfo?.lanIp, netInfo?.netmask);
	const platform = os.platform();

	let gatewayIp: string | undefined;
	let gatewayMac: string | undefined;
	let ssid: string | undefined;

	const linkInfoPromise = detectLocalNetworkLinkInfo(forceRefresh).catch(() => getCachedLocalNetworkLinkInfo());

	if (platform === 'win32') {
		const [gw, wifiSsid] = await Promise.all([detectGatewayWindows(), detectSsidWindows()]);
		gatewayIp = gw.gatewayIp;
		gatewayMac = gw.gatewayMac;
		ssid = wifiSsid;
	} else if (platform === 'linux') {
		const gw = detectGatewayLinux();
		gatewayIp = gw.gatewayIp;
		gatewayMac = gw.gatewayMac;
		ssid = await detectSsidLinux();
	} else if (platform === 'darwin') {
		const gw = await detectGatewayMacOs();
		gatewayIp = gw.gatewayIp;
		gatewayMac = gw.gatewayMac;
	}

	const linkInfo = await linkInfoPromise;

	const value: NetworkFingerprint = {
		...(gatewayMac ? { gatewayMac } : {}),
		...(gatewayIp ? { gatewayIp } : {}),
		...(ssid ? { ssid } : {}),
		...(subnetCidr ? { subnetCidr } : {}),
		...(linkInfo.connectionType !== 'unknown' ? { connectionType: linkInfo.connectionType } : {}),
		...(linkInfo.ipAssignment !== 'unknown' ? { ipAssignment: linkInfo.ipAssignment } : {}),
		...(linkInfo.dhcpServerIp ? { dhcpServerIp: linkInfo.dhcpServerIp } : {}),
	};

	cachedFingerprint = { value, expiresAt: Date.now() + 10_000 };
	return value;
}

export async function collectTelemetry(): Promise<DeviceTelemetry> {
	const osInfo = detectOsInfo();
	const netInfo = getPrimaryNetworkInfo();
	const totalMem = os.totalmem();
	const freeMem = os.freemem();
	const usedMem = Math.max(0, totalMem - freeMem);
	const ramPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0;
	const storage = sampleStorageInfo();

	const [tailscaleIp, sshOpen, rdpOpen, fp] = await Promise.all([detectTailscaleIp(), checkTcpPort('127.0.0.1', 22, 350), checkTcpPort('127.0.0.1', 3389, 350), detectCurrentNetworkFingerprint()]);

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
		gatewayMac: fp.gatewayMac,
		ssid: fp.ssid,
		subnetCidr: fp.subnetCidr,
		sshOpen,
		rdpOpen,
		os: osInfo.os,
		osVersion: osInfo.osVersion,
		timestamp: new Date().toISOString(),
	};
}
