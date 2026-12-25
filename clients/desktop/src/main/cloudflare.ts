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
	updating?: boolean;
	currentVersion?: string;
	latestVersion?: string;
	updateAvailable?: boolean;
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

	const flagMatch = /--token\s+["']?([^\s"']+)["']?/i.exec(trimmed);
	if (flagMatch?.[1]) return flagMatch[1].trim();

	const installMatch = /service\s+install\s+["']?([^\s"']+)["']?/i.exec(trimmed);
	if (installMatch?.[1]) return installMatch[1].trim();

	const parts = trimmed.split(/\s+/).map((p) => p.replace(/^["']|["']$/g, ''));
	const eyToken = parts.find((p) => p.startsWith('eyJ') && p.length > 40);
	if (eyToken) return eyToken;

	return parts[parts.length - 1] || trimmed;
}

export function getManagedCloudflaredPath(baseDir: string): string {
	const binName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
	return path.join(baseDir, 'bin', binName);
}

/**
 * Parses a CalVer version like `2026.12.2` from `cloudflared --version` output or a GitHub tag.
 */
export function parseCloudflaredVersion(raw?: string | null): string | undefined {
	if (!raw) return undefined;
	const match = /\b(20\d{2}\.\d+\.\d+)\b/.exec(raw);
	return match?.[1];
}

/**
 * Returns true if `latest` is strictly newer than `current` (e.g. `2026.12.2` > `2026.7.3`).
 */
export function isNewerCloudflaredVersion(latest?: string | null, current?: string | null): boolean {
	if (!latest || !current) return false;
	const a = latest.split('.').map((n) => Number.parseInt(n, 10) || 0);
	const b = current.split('.').map((n) => Number.parseInt(n, 10) || 0);
	const len = Math.max(a.length, b.length);
	for (let i = 0; i < len; i += 1) {
		const av = a[i] ?? 0;
		const bv = b[i] ?? 0;
		if (av > bv) return true;
		if (av < bv) return false;
	}
	return false;
}

export async function getCloudflaredVersion(binaryPath: string): Promise<string | undefined> {
	if (!binaryPath || !fs.existsSync(binaryPath)) return undefined;
	try {
		const { stdout, stderr } = await execFileAsync(binaryPath, ['--version'], {
			timeout: 3000,
			windowsHide: true,
		});
		return parseCloudflaredVersion(`${stdout || ''} ${stderr || ''}`);
	} catch {
		return undefined;
	}
}

let cachedLatestVersion: { version?: string; fetchedAt: number } = { fetchedAt: 0 };

/**
 * Fetches the latest official cloudflared release version from GitHub via the
 * `/releases/latest` redirect (zero GitHub API rate limits), cached for 1 hour.
 */
export async function fetchLatestCloudflaredVersion(forceRefresh = false): Promise<string | undefined> {
	const now = Date.now();
	if (!forceRefresh && cachedLatestVersion.version && now - cachedLatestVersion.fetchedAt < 60 * 60 * 1000) {
		return cachedLatestVersion.version;
	}

	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 5000);
		const res = await fetch('https://github.com/cloudflare/cloudflared/releases/latest', {
			method: 'HEAD',
			redirect: 'follow',
			signal: controller.signal,
			headers: { 'User-Agent': 'Xernerx-Pulse-Desktop' },
		});
		clearTimeout(timer);
		const ver = parseCloudflaredVersion(res.url);
		if (ver) {
			cachedLatestVersion = { version: ver, fetchedAt: now };
			return ver;
		}
	} catch {
		// Fall through to GitHub JSON API
	}

	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 5000);
		const res = await fetch('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', {
			signal: controller.signal,
			headers: { 'User-Agent': 'Xernerx-Pulse-Desktop', Accept: 'application/vnd.github+json' },
		});
		clearTimeout(timer);
		if (res.ok) {
			const json = (await res.json()) as { tag_name?: string };
			const ver = parseCloudflaredVersion(json.tag_name);
			if (ver) {
				cachedLatestVersion = { version: ver, fetchedAt: now };
				return ver;
			}
		}
	} catch {
		// Non-fatal when offline
	}

	return cachedLatestVersion.version;
}

/**
 * Looks ONLY inside Pulse-managed directories so outdated system-wide `cloudflared`
 * installations (Program Files / WinGet) never override Pulse's up-to-date managed binary.
 */
export function findManagedCloudflaredBinary(managedDirs: string[] = []): string | null {
	for (const dir of managedDirs) {
		const candidate = getManagedCloudflaredPath(dir);
		if (candidate && fs.existsSync(candidate)) {
			return candidate;
		}
	}
	return null;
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

async function replaceFileWithRetry(tmpPath: string, targetPath: string): Promise<void> {
	let lastErr: unknown;
	for (let attempt = 0; attempt < 8; attempt += 1) {
		try {
			if (process.platform === 'win32' && fs.existsSync(targetPath)) {
				try {
					fs.unlinkSync(targetPath);
				} catch {
					// renameSync may still succeed or retry will catch once process handle closes
				}
			}
			fs.renameSync(tmpPath, targetPath);
			return;
		} catch (err) {
			lastErr = err;
			await new Promise((r) => setTimeout(r, 300));
		}
	}
	try {
		fs.unlinkSync(tmpPath);
	} catch {}
	throw lastErr instanceof Error ? lastErr : new Error('Could not replace cloudflared binary (file is in use)');
}

const inFlightDownloads = new Map<string, Promise<string>>();

/**
 * Ensures Pulse's own managed `cloudflared` binary exists in `installBaseDir/bin/`.
 * Pass `forceDownload: true` to download and replace with the latest official GitHub release.
 */
export async function ensureCloudflaredBinary(installBaseDir: string, options?: { forceDownload?: boolean; extraSearchDirs?: string[] }): Promise<string> {
	const targetPath = getManagedCloudflaredPath(installBaseDir);
	if (!options?.forceDownload) {
		const existing = findManagedCloudflaredBinary([installBaseDir, ...(options?.extraSearchDirs || [])]);
		if (existing) return existing;
	}

	const key = `${targetPath}:${options?.forceDownload ? 'force' : 'init'}`;
	const existingFlight = inFlightDownloads.get(key);
	if (existingFlight) return existingFlight;

	const job = (async () => {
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
			await replaceFileWithRetry(tmpPath, targetPath);
		}

		if (process.platform !== 'win32') {
			fs.chmodSync(targetPath, 0o755);
		}
		return targetPath;
	})().finally(() => {
		inFlightDownloads.delete(key);
	});

	inFlightDownloads.set(key, job);
	return job;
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
 * always using Pulse's own managed binary with automatic version checking & updates,
 * plus on-demand `cloudflared access rdp` local client proxies for connecting to remote PCs.
 */
export function createCloudflareManager(options: { installBaseDir: string; extraSearchDirs?: string[]; onStatusChange?: (status: CloudflareTunnelStatus) => void; onLog?: (msg: string) => void }) {
	let tunnelProc: ChildProcess | null = null;
	let desiredEnabled = false;
	let desiredToken = '';
	let desiredHostname: string | undefined;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	let updateInFlight: Promise<CloudflareTunnelStatus> | null = null;
	const accessTunnels = new Map<string, { proc: ChildProcess; port: number; hostname: string }>();

	const status: CloudflareTunnelStatus = {
		enabled: false,
		configured: false,
		running: false,
		connected: false,
		downloading: false,
		updating: false,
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

	const refreshVersionInfo = async (binPath?: string | null, forceLatestFetch = false) => {
		const target = binPath || findManagedCloudflaredBinary([options.installBaseDir, ...(options.extraSearchDirs || [])]);
		const [current, latest] = await Promise.all([target ? getCloudflaredVersion(target) : Promise.resolve(undefined), fetchLatestCloudflaredVersion(forceLatestFetch)]);
		if (current) status.currentVersion = current;
		if (latest) status.latestVersion = latest;
		status.updateAvailable = isNewerCloudflaredVersion(latest, current);
		return { current, latest, updateAvailable: Boolean(status.updateAvailable) };
	};

	// Quiet 24h background auto-update check so long-running PCs stay on the latest green cloudflared
	const periodicUpdateTimer = setInterval(
		() => {
			if (!desiredEnabled || !desiredToken || status.updating || status.downloading) return;
			void (async () => {
				const info = await refreshVersionInfo(status.binaryPath, true);
				if (info.updateAvailable) {
					log(`New cloudflared version detected (${info.current} -> ${info.latest}); auto-updating...`);
					await updateBinary(true);
				}
			})();
		},
		24 * 60 * 60 * 1000
	);
	periodicUpdateTimer.unref?.();

	const launchDaemon = async (skipAutoUpdateCheck = false) => {
		if (!desiredEnabled || !desiredToken) return;
		if (tunnelProc && tunnelProc.exitCode === null && !tunnelProc.killed) return;

		status.lastError = undefined;
		let bin = findManagedCloudflaredBinary([options.installBaseDir]);

		if (!bin) {
			status.downloading = true;
			emit();
			log('Managed cloudflared not found; downloading latest official release...');
			try {
				bin = await ensureCloudflaredBinary(options.installBaseDir, { forceDownload: true });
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
		} else if (!skipAutoUpdateCheck) {
			// Check if our managed binary is outdated before spawning, and auto-upgrade seamlessly
			const versionInfo = await refreshVersionInfo(bin, false);
			if (versionInfo.updateAvailable) {
				status.updating = true;
				status.downloading = true;
				emit();
				log(`Updating managed cloudflared (${versionInfo.current} -> ${versionInfo.latest})...`);
				try {
					bin = await ensureCloudflaredBinary(options.installBaseDir, { forceDownload: true });
					log(`Updated cloudflared to ${versionInfo.latest}`);
				} catch (err) {
					log(`Auto-update skipped (${err instanceof Error ? err.message : String(err)}); launching existing binary`);
				} finally {
					status.updating = false;
					status.downloading = false;
				}
			}
		}

		await refreshVersionInfo(bin, false);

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
					log(`Cloudflare tunnel connected (cloudflared ${status.currentVersion || 'unknown'})`);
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
			if (desiredEnabled && desiredToken && !status.updating) {
				clearReconnect();
				reconnectTimer = setTimeout(() => {
					void launchDaemon(true);
				}, 6000);
			}
		});
	};

	const updateBinary = async (force = false): Promise<CloudflareTunnelStatus> => {
		if (updateInFlight) return updateInFlight;

		updateInFlight = (async () => {
			status.lastError = undefined;
			const currentBin = findManagedCloudflaredBinary([options.installBaseDir]);
			const versionInfo = await refreshVersionInfo(currentBin, true);

			if (!force && currentBin && versionInfo.current && versionInfo.latest && !versionInfo.updateAvailable) {
				emit();
				return { ...status };
			}

			status.updating = true;
			status.downloading = true;
			emit();

			const wasRunning = Boolean(tunnelProc);
			if (wasRunning) {
				stopDaemonProcess();
				// Stop active access proxies so Windows releases file locks on cloudflared.exe
				for (const entry of accessTunnels.values()) {
					try {
						entry.proc.kill();
					} catch {}
				}
				accessTunnels.clear();
				await new Promise((r) => setTimeout(r, 450));
			}

			try {
				const bin = await ensureCloudflaredBinary(options.installBaseDir, { forceDownload: true });
				status.binaryPath = bin;
				await refreshVersionInfo(bin, true);
				log(`cloudflared binary ready (v${status.currentVersion || 'latest'})`);
			} catch (err) {
				status.lastError = err instanceof Error ? err.message : 'Failed to update cloudflared';
			} finally {
				status.updating = false;
				status.downloading = false;
				emit();
			}

			if (desiredEnabled && desiredToken) {
				await launchDaemon(true);
			}
			return { ...status };
		})().finally(() => {
			updateInFlight = null;
		});

		return updateInFlight;
	};

	// Populate initial version info lazily in the background
	void refreshVersionInfo(undefined, false).then(() => emit());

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

		updateBinary,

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
				bin = await ensureCloudflaredBinary(options.installBaseDir, { extraSearchDirs: options.extraSearchDirs || [] });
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
			clearInterval(periodicUpdateTimer);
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
