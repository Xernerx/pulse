/** @format */

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import nodeNet from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface CloudflareTunnelStatus {
	enabled: boolean;
	configured: boolean;
	running: boolean;
	connected: boolean;
	downloading: boolean;
	binaryPath?: string;
	hostname?: string;
	pid?: number;
	lastError?: string;
	startedAt?: string;
}

/**
 * Accepts either a raw Cloudflare tunnel token (`eyJ...`) OR a full pasted CLI command
 * such as `cloudflared.exe service install eyJ...` or `cloudflared tunnel run --token eyJ...`.
 */
export function extractCloudflareTunnelToken(raw?: string | null): string {
	if (!raw) return '';
	const trimmed = raw.trim();
	if (!trimmed) return '';

	// Look for `--token <val>` first
	const flagMatch = /--token\s+["']?([^\s"']+)["']?/i.exec(trimmed);
	if (flagMatch?.[1]) return flagMatch[1].trim();

	// Look for `service install <val>`
	const installMatch = /service\s+install\s+["']?([^\s"']+)["']?/i.exec(trimmed);
	if (installMatch?.[1]) return installMatch[1].trim();

	// Otherwise take the longest base64url-like token (Cloudflare tokens start with `eyJ`)
	const parts = trimmed.split(/\s+/).map((p) => p.replace(/^["']|["']$/g, ''));
	const eyToken = parts.find((p) => p.startsWith('eyJ') && p.length > 40);
	if (eyToken) return eyToken;

	return parts[parts.length - 1] || trimmed;
}

export function getManagedCloudflaredPath(baseDir: string): string {
	const binName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
	return path.join(baseDir, 'bin', binName);
}

export async function findCloudflaredBinary(managedDirs: string[] = []): Promise<string | null> {
	const managedCandidates = managedDirs.map((dir) => getManagedCloudflaredPath(dir));
	const systemCandidates =
		process.platform === 'win32'
			? [
					'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
					'C:\\Program Files\\cloudflared\\cloudflared.exe',
					path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
					path.join(process.env.USERPROFILE || '', 'scoop', 'shims', 'cloudflared.exe'),
				]
			: ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];

	for (const candidate of [...managedCandidates, ...systemCandidates]) {
		if (candidate && fs.existsSync(candidate)) {
			return candidate;
		}
	}

	try {
		const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
		const { stdout } = await execFileAsync(cmd, ['cloudflared'], { timeout: 2500, windowsHide: true });
		const found = stdout
			.split(/\r?\n/)
			.map((line) => line.trim())
			.find((line) => Boolean(line) && fs.existsSync(line));
		return found || null;
	} catch {
		return null;
	}
}

function getCloudflaredDownloadAsset(): { url: string; isTgz: boolean } {
	const base = 'https://github.com/cloudflare/cloudflared/releases/latest/download';
	if (process.platform === 'win32') {
		return { url: `${base}/cloudflared-windows-amd64.exe`, isTgz: false };
	}
	if (process.platform === 'darwin') {
		const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
		return { url: `${base}/cloudflared-darwin-${arch}.tgz`, isTgz: true };
	}
	const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
	return { url: `${base}/cloudflared-linux-${arch}`, isTgz: false };
}

let inFlightDownload: Promise<string> | null = null;

/**
 * Ensures a usable `cloudflared` binary exists, automatically downloading the official
 * Cloudflare release into `installBaseDir/bin/` if not already installed on the machine.
 */
export async function ensureCloudflaredBinary(installBaseDir: string, extraSearchDirs: string[] = []): Promise<string> {
	const existing = await findCloudflaredBinary([installBaseDir, ...extraSearchDirs]);
	if (existing) return existing;

	if (inFlightDownload) return inFlightDownload;

	inFlightDownload = (async () => {
		const targetPath = getManagedCloudflaredPath(installBaseDir);
		const binDir = path.dirname(targetPath);
		fs.mkdirSync(binDir, { recursive: true });

		const { url, isTgz } = getCloudflaredDownloadAsset();
		const res = await fetch(url, {
			redirect: 'follow',
			headers: { 'User-Agent': 'Xernerx-Pulse-Desktop' },
		});
		if (!res.ok) {
			throw new Error(`Failed to download cloudflared (HTTP ${res.status})`);
		}

		const arrayBuf = await res.arrayBuffer();
		const bytes = Buffer.from(arrayBuf);
		if (bytes.length < 1_000_000) {
			throw new Error('Downloaded cloudflared binary looks incomplete');
		}

		if (isTgz) {
			const tgzPath = path.join(os.tmpdir(), `cloudflared-${Date.now()}.tgz`);
			fs.writeFileSync(tgzPath, bytes);
			try {
				await execFileAsync('tar', ['-xzf', tgzPath, '-C', binDir], { timeout: 30_000 });
			} finally {
				try {
					fs.unlinkSync(tgzPath);
				} catch {}
			}
			if (!fs.existsSync(targetPath)) {
				throw new Error('Extracted archive did not contain cloudflared binary');
			}
		} else {
			const tmpPath = `${targetPath}.tmp-${Date.now()}`;
			fs.writeFileSync(tmpPath, bytes);
			if (process.platform !== 'win32') {
				fs.chmodSync(tmpPath, 0o755);
			}
			fs.renameSync(tmpPath, targetPath);
		}

		if (process.platform !== 'win32') {
			fs.chmodSync(targetPath, 0o755);
		}
		return targetPath;
	})().finally(() => {
		inFlightDownload = null;
	});

	return inFlightDownload;
}

function getFreeLocalPort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = nodeNet.createServer();
		srv.unref();
		srv.on('error', reject);
		srv.listen(0, '127.0.0.1', () => {
			const addr = srv.address();
			if (!addr || typeof addr === 'string') {
				srv.close(() => reject(new Error('Could not allocate local port')));
				return;
			}
			const { port } = addr;
			srv.close(() => resolve(port));
		});
	});
}

function probeLocalTcpPort(port: number, timeoutMs = 400): Promise<boolean> {
	return new Promise((resolve) => {
		const sock = new nodeNet.Socket();
		let settled = false;
		const finish = (ok: boolean) => {
			if (settled) return;
			settled = true;
			try {
				sock.destroy();
			} catch {}
			resolve(ok);
		};
		sock.setTimeout(timeoutMs);
		sock.once('connect', () => finish(true));
		sock.once('timeout', () => finish(false));
		sock.once('error', () => finish(false));
		sock.connect(port, '127.0.0.1');
	});
}

/**
 * Manages a persistent `cloudflared tunnel run --token <token>` daemon process for THIS machine,
 * plus on-demand `cloudflared access rdp` local client proxies for connecting to remote PCs.
 */
export function createCloudflareManager(options: { installBaseDir: string; extraSearchDirs?: string[]; onStatusChange?: (status: CloudflareTunnelStatus) => void; onLog?: (msg: string) => void }) {
	let tunnelProc: ChildProcess | null = null;
	let desiredEnabled = false;
	let desiredToken = '';
	let desiredHostname: string | undefined;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	const accessTunnels = new Map<string, { proc: ChildProcess; port: number; hostname: string }>();

	const status: CloudflareTunnelStatus = {
		enabled: false,
		configured: false,
		running: false,
		connected: false,
		downloading: false,
	};

	const emit = () => {
		options.onStatusChange?.({ ...status });
	};

	const log = (msg: string) => {
		options.onLog?.(`[cloudflare] ${msg}`);
	};

	const clearReconnect = () => {
		if (reconnectTimer) {
			clearTimeout(reconnectTimer);
			reconnectTimer = null;
		}
	};

	const stopDaemonProcess = () => {
		clearReconnect();
		if (tunnelProc) {
			const proc = tunnelProc;
			tunnelProc = null;
			try {
				proc.kill();
			} catch {}
		}
		status.running = false;
		status.connected = false;
		status.pid = undefined;
	};

	const launchDaemon = async () => {
		if (!desiredEnabled || !desiredToken) return;
		if (tunnelProc && tunnelProc.exitCode === null && !tunnelProc.killed) return;

		status.lastError = undefined;
		let bin = await findCloudflaredBinary([options.installBaseDir, ...(options.extraSearchDirs || [])]);
		if (!bin) {
			status.downloading = true;
			emit();
			log('cloudflared not found locally; downloading official release...');
			try {
				bin = await ensureCloudflaredBinary(options.installBaseDir, options.extraSearchDirs || []);
				log(`Downloaded cloudflared to ${bin}`);
			} catch (err) {
				status.downloading = false;
				status.running = false;
				status.connected = false;
				status.lastError = err instanceof Error ? err.message : 'Failed to download cloudflared';
				emit();
				return;
			} finally {
				status.downloading = false;
			}
		}

		if (!desiredEnabled || !desiredToken) {
			emit();
			return;
		}

		status.binaryPath = bin;
		const proc = spawn(bin, ['tunnel', '--no-autoupdate', 'run', '--token', desiredToken], {
			stdio: ['ignore', 'pipe', 'pipe'],
			windowsHide: true,
		});
		tunnelProc = proc;
		status.running = true;
		status.connected = false;
		status.pid = proc.pid;
		status.startedAt = new Date().toISOString();
		emit();

		const handleLogChunk = (chunk: Buffer) => {
			const text = chunk.toString('utf8');
			if (/Registered tunnel connection/i.test(text) || /Connection .* registered/i.test(text)) {
				if (!status.connected) {
					status.connected = true;
					status.lastError = undefined;
					log('Cloudflare tunnel connected');
					emit();
				}
			} else if (/ERR\b|failed to|invalid tunnel|Unauthorized/i.test(text)) {
				const errLine = text
					.split(/\r?\n/)
					.map((l) => l.trim())
					.find((l) => /ERR\b|failed to|invalid tunnel|Unauthorized/i.test(l));
				if (errLine) {
					status.lastError = errLine.slice(0, 220);
					emit();
				}
			}
		};

		proc.stdout?.on('data', handleLogChunk);
		proc.stderr?.on('data', handleLogChunk);

		proc.on('error', (err) => {
			if (tunnelProc !== proc) return;
			tunnelProc = null;
			status.running = false;
			status.connected = false;
			status.pid = undefined;
			status.lastError = err.message;
			emit();
		});

		proc.on('exit', (code) => {
			if (tunnelProc !== proc) return;
			tunnelProc = null;
			status.running = false;
			status.connected = false;
			status.pid = undefined;
			if (code && code !== 0 && !status.lastError) {
				status.lastError = `cloudflared exited with code ${code}`;
			}
			emit();
			if (desiredEnabled && desiredToken) {
				clearReconnect();
				reconnectTimer = setTimeout(() => {
					void launchDaemon();
				}, 6000);
			}
		});
	};

	return {
		async sync(config: { enabled: boolean; token?: string; hostname?: string }): Promise<CloudflareTunnelStatus> {
			const cleanToken = extractCloudflareTunnelToken(config.token);
			const nextEnabled = Boolean(config.enabled && cleanToken);
			const tokenChanged = cleanToken !== desiredToken;

			desiredEnabled = nextEnabled;
			desiredToken = cleanToken;
			desiredHostname = config.hostname?.trim() || undefined;

			status.enabled = nextEnabled;
			status.configured = Boolean(cleanToken);
			status.hostname = desiredHostname;

			if (!nextEnabled) {
				stopDaemonProcess();
				status.lastError = undefined;
				emit();
				return { ...status };
			}

			if (tokenChanged && tunnelProc) {
				stopDaemonProcess();
			}

			await launchDaemon();
			return { ...status };
		},

		async openAccessRdpProxy(hostname: string): Promise<{ ok: boolean; port?: number; error?: string }> {
			const normalizedHost = hostname
				.trim()
				.replace(/^(https?|rdp):\/\//i, '')
				.replace(/\/.*$/, '');
			if (!normalizedHost) {
				return { ok: false, error: 'Missing Cloudflare Access hostname' };
			}

			const existing = accessTunnels.get(normalizedHost);
			if (existing && existing.proc.exitCode === null && !existing.proc.killed) {
				if (await probeLocalTcpPort(existing.port, 500)) {
					return { ok: true, port: existing.port };
				}
				try {
					existing.proc.kill();
				} catch {}
				accessTunnels.delete(normalizedHost);
			}

			let bin: string;
			try {
				bin = await ensureCloudflaredBinary(options.installBaseDir, options.extraSearchDirs || []);
			} catch (err) {
				return {
					ok: false,
					error: err instanceof Error ? err.message : 'Failed to prepare cloudflared binary',
				};
			}

			const port = await getFreeLocalPort();
			let stderrTail = '';
			const proc = spawn(bin, ['access', 'rdp', '--hostname', normalizedHost, '--url', `127.0.0.1:${port}`], {
				stdio: ['ignore', 'pipe', 'pipe'],
				windowsHide: true,
			});

			proc.stderr?.on('data', (chunk: Buffer) => {
				stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-400);
			});
			proc.stdout?.on('data', (chunk: Buffer) => {
				stderrTail = `${stderrTail}${chunk.toString('utf8')}`.slice(-400);
			});

			proc.on('exit', () => {
				const cur = accessTunnels.get(normalizedHost);
				if (cur?.proc === proc) {
					accessTunnels.delete(normalizedHost);
				}
			});

			accessTunnels.set(normalizedHost, { proc, port, hostname: normalizedHost });

			const deadline = Date.now() + 8000;
			while (Date.now() < deadline) {
				if (proc.exitCode !== null) {
					accessTunnels.delete(normalizedHost);
					return {
						ok: false,
						error: stderrTail.trim() || `cloudflared exited with code ${proc.exitCode}`,
					};
				}
				if (await probeLocalTcpPort(port, 300)) {
					return { ok: true, port };
				}
				await new Promise((r) => setTimeout(r, 180));
			}

			try {
				proc.kill();
			} catch {}
			accessTunnels.delete(normalizedHost);
			return {
				ok: false,
				error: stderrTail.trim() || 'Timed out waiting for cloudflared RDP tunnel to listen',
			};
		},

		getStatus(): CloudflareTunnelStatus {
			return { ...status };
		},

		stopAll() {
			desiredEnabled = false;
			stopDaemonProcess();
			for (const entry of accessTunnels.values()) {
				try {
					entry.proc.kill();
				} catch {}
			}
			accessTunnels.clear();
			emit();
		},
	};
}
