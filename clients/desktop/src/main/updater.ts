/** @format */

import { BrowserWindow, app, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export type DesktopUpdateStatus = 'checking' | 'waiting-for-assets' | 'downloading' | 'ready' | 'installing' | 'up-to-date' | 'error';

export interface DesktopUpdateCheckResult {
	outdated: boolean;
	currentVersion: string;
	latestVersion: string | null;
	tagName: string | null;
	publishedAt: string | null;
	downloadUrl: string | null;
	fileName: string | null;
	size: number | null;
	downloaded: boolean;
	downloading: boolean;
	progress: number;
	status: DesktopUpdateStatus;
}

export interface DesktopUpdateProgress {
	status: DesktopUpdateStatus;
	progress: number;
	downloadedBytes?: number;
	totalBytes?: number;
	version?: string | null;
	message?: string;
	error?: string;
	downloaded?: boolean;
}

export interface UpdaterContext {
	getWin: () => BrowserWindow | null;
	getApiBaseUrl: () => string;
	isWindowHidden: () => boolean;
	onStartupUpdateFound?: (info: DesktopUpdateCheckResult) => Promise<void> | void;
	onUpdateStateChange?: (info: DesktopUpdateCheckResult) => void;
	sendStatus: (message: string) => void;
	sendError: (message: string) => void;
	log: (message: string) => void;
	prepareQuit: () => Promise<void> | void;
}

const DEFAULT_API_BASE = 'https://pulse.xernerx.com';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/Xernerx/pulse/releases?per_page=50';
const MIN_VALID_BINARY_BYTES = 1024 * 1024; // 1 MB sanity threshold
const NORMAL_POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const ASSET_WAIT_POLL_INTERVAL_MS = 60 * 1000; // 60 seconds when tag exists but CI is still uploading binaries

let cachedUpdateInfo: DesktopUpdateCheckResult | null = null;
let activeStagePromise: Promise<string | null> | null = null;
let activeInstallPromise: Promise<boolean> | null = null;
let backgroundPollTimer: ReturnType<typeof setTimeout> | null = null;
let showForegroundTaskbarProgress = false;

function cleanVersionString(raw: string | null | undefined): string {
	if (!raw) return '';
	return raw
		.trim()
		.replace(/^Desktop\s+/i, '')
		.replace(/^desktop@/i, '')
		.replace(/^v/i, '');
}

export function isRemoteVersionNewer(currentRaw: string, remoteRaw: string | null | undefined): boolean {
	const current = cleanVersionString(currentRaw);
	const remote = cleanVersionString(remoteRaw);
	if (!current || !remote || current === remote) return false;

	const [currentBase, currentPre = ''] = current.split('-', 2);
	const [remoteBase, remotePre = ''] = remote.split('-', 2);

	const currentParts = currentBase.split('.').map((n) => Number.parseInt(n, 10) || 0);
	const remoteParts = remoteBase.split('.').map((n) => Number.parseInt(n, 10) || 0);

	const maxLen = Math.max(currentParts.length, remoteParts.length, 3);
	for (let i = 0; i < maxLen; i += 1) {
		const c = currentParts[i] ?? 0;
		const r = remoteParts[i] ?? 0;
		if (r > c) return true;
		if (r < c) return false;
	}

	if (currentPre && !remotePre) return true;
	if (!currentPre && remotePre) return false;
	return false;
}

function getCandidateApiBases(configuredBase?: string): string[] {
	const candidates: string[] = [];
	const trimmed = configuredBase?.trim().replace(/\/+$/, '');
	if (trimmed && /^https?:\/\//i.test(trimmed)) {
		candidates.push(trimmed);
	}
	candidates.push(DEFAULT_API_BASE);
	return Array.from(new Set(candidates));
}

function resolveStagedInstallerPath(info: { fileName?: string | null; latestVersion?: string | null }): string {
	const ext = process.platform === 'win32' ? 'exe' : process.platform === 'darwin' ? 'dmg' : 'AppImage';
	const tempDir = app.getPath('temp');
	const explicitName = info.fileName || cachedUpdateInfo?.fileName || null;
	if (explicitName) {
		const safeExplicit = explicitName.replace(/[^a-zA-Z0-9._ -]/g, '_');
		return path.join(tempDir, safeExplicit);
	}

	const ver = cleanVersionString(info.latestVersion || cachedUpdateInfo?.latestVersion) || 'latest';
	const dashCandidate = path.join(tempDir, `Xernerx-Pulse-${ver}-setup.${ext}`.replace(/[^a-zA-Z0-9._ -]/g, '_'));
	const dotCandidate = path.join(tempDir, `Xernerx.Pulse-${ver}-setup.${ext}`.replace(/[^a-zA-Z0-9._ -]/g, '_'));
	if (fs.existsSync(dashCandidate)) return dashCandidate;
	if (fs.existsSync(dotCandidate)) return dotCandidate;
	return dashCandidate;
}

function getUpdateAttemptMarkerPath(): string {
	return path.join(app.getPath('temp'), 'xernerx-pulse-update-attempt.json');
}

function recordUpdateAttempt(fromVersion: string, toVersion?: string | null) {
	try {
		fs.writeFileSync(
			getUpdateAttemptMarkerPath(),
			JSON.stringify({
				fromVersion: cleanVersionString(fromVersion),
				toVersion: cleanVersionString(toVersion),
				timestamp: Date.now(),
			}),
			'utf8'
		);
	} catch {}
}

function shouldSkipAutoUpdate(currentVersion: string, targetVersion?: string | null): boolean {
	try {
		const markerPath = getUpdateAttemptMarkerPath();
		if (!fs.existsSync(markerPath)) return false;
		const raw = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as {
			fromVersion?: string;
			toVersion?: string;
			timestamp?: number;
		};
		const cleanCurrent = cleanVersionString(currentVersion);
		if (!raw.fromVersion || raw.fromVersion !== cleanCurrent) {
			fs.unlinkSync(markerPath);
			return false;
		}
		const ageMs = Date.now() - (raw.timestamp || 0);
		if (ageMs >= 0 && ageMs < 2 * 60 * 1000) {
			if (!targetVersion || !raw.toVersion || cleanVersionString(targetVersion) === raw.toVersion) {
				return true;
			}
		}
		fs.unlinkSync(markerPath);
		return false;
	} catch {
		return false;
	}
}

function isStagedBinaryValid(filePath: string, expectedSize?: number | null): boolean {
	try {
		if (!fs.existsSync(filePath)) return false;
		const stat = fs.statSync(filePath);
		if (!stat.isFile() || stat.size < MIN_VALID_BINARY_BYTES) return false;
		if (typeof expectedSize === 'number' && expectedSize > 0 && stat.size !== expectedSize) {
			return false;
		}
		return true;
	} catch {
		return false;
	}
}

function cleanupOldStagedInstallers(currentVersion: string, keepFilePath?: string) {
	try {
		const tempDir = app.getPath('temp');
		const entries = fs.readdirSync(tempDir);
		for (const entry of entries) {
			if (!/^Xernerx[\s._-]*Pulse-.*-setup\.(?:exe|dmg|AppImage)(?:\.part)?$/i.test(entry)) continue;
			const fullPath = path.join(tempDir, entry);
			if (keepFilePath && path.resolve(fullPath) === path.resolve(keepFilePath)) continue;
			const match = entry.match(/^Xernerx[\s._-]*Pulse-(.+?)-setup\./i);
			const fileVer = match?.[1] ? cleanVersionString(match[1]) : '';
			if (entry.endsWith('.part') || !fileVer || fileVer === currentVersion || !isRemoteVersionNewer(currentVersion, fileVer)) {
				try {
					fs.unlinkSync(fullPath);
				} catch {}
			}
		}
	} catch {}
}

function findBestStagedInstallerOnDisk(currentVersion: string): { path: string; version: string } | null {
	try {
		const tempDir = app.getPath('temp');
		const ext = process.platform === 'win32' ? 'exe' : process.platform === 'darwin' ? 'dmg' : 'AppImage';
		const pattern = new RegExp(`^Xernerx[\\s._-]*Pulse-(.+?)-setup\\.${ext}$`, 'i');
		const entries = fs.readdirSync(tempDir);
		let best: { path: string; version: string } | null = null;
		for (const entry of entries) {
			const match = entry.match(pattern);
			if (!match?.[1]) continue;
			const fileVer = cleanVersionString(match[1]);
			if (!isRemoteVersionNewer(currentVersion, fileVer)) continue;
			const fullPath = path.join(tempDir, entry);
			if (!isStagedBinaryValid(fullPath)) continue;
			if (!best || isRemoteVersionNewer(best.version, fileVer)) {
				best = { path: fullPath, version: fileVer };
			}
		}
		return best;
	} catch {
		return null;
	}
}

function broadcastUpdateProgress(ctx: UpdaterContext, payload: DesktopUpdateProgress, updateStatusText = false) {
	if (updateStatusText && payload.message) {
		ctx.sendStatus(payload.message);
	}
	for (const bw of BrowserWindow.getAllWindows()) {
		if (!bw || bw.isDestroyed()) continue;
		try {
			bw.webContents.send('pulse:updateProgress', payload);
		} catch {}
	}
	const win = ctx.getWin();
	if (win && !win.isDestroyed()) {
		try {
			if (payload.status === 'downloading' && showForegroundTaskbarProgress) {
				win.setProgressBar(Math.max(0.02, Math.min(0.99, (payload.progress || 1) / 100)));
			} else if (payload.status === 'installing') {
				win.setProgressBar(1, { mode: 'indeterminate' });
			} else if (payload.status === 'error' && showForegroundTaskbarProgress) {
				win.setProgressBar(1, { mode: 'error' });
				setTimeout(() => {
					if (!win.isDestroyed()) win.setProgressBar(-1);
				}, 3000);
			} else if (payload.status === 'up-to-date' || payload.status === 'ready') {
				win.setProgressBar(-1);
			}
		} catch {}
	}
}

function buildCheckResult(
	currentVersion: string,
	rawVersion: string | null | undefined,
	tagName: string | null | undefined,
	publishedAt: string | null | undefined,
	asset: { name?: string; url?: string; browser_download_url?: string; size?: number; version?: string } | null | undefined
): DesktopUpdateCheckResult {
	const resolvedDownloadUrl = asset?.url || asset?.browser_download_url || null;
	let latestVersion = cleanVersionString(asset?.version || rawVersion);
	if (!latestVersion && asset?.name) {
		const match = String(asset.name).match(/Xernerx[\s._-]*Pulse-(.+?)-setup\.(?:exe|dmg|AppImage)$/i);
		if (match?.[1]) latestVersion = cleanVersionString(match[1]);
	}
	if (!latestVersion && tagName) {
		latestVersion = cleanVersionString(tagName);
	}

	const outdated = isRemoteVersionNewer(currentVersion, latestVersion);
	const expectedSize = typeof asset?.size === 'number' ? asset.size : null;
	const stagedPath = resolveStagedInstallerPath({ fileName: asset?.name || null, latestVersion: latestVersion || null });
	const alreadyDownloaded = outdated && Boolean(resolvedDownloadUrl) && isStagedBinaryValid(stagedPath, expectedSize);
	const isDownloadingNow = Boolean(activeStagePromise) && !alreadyDownloaded;

	const status: DesktopUpdateStatus = !outdated
		? 'up-to-date'
		: alreadyDownloaded
			? 'ready'
			: !resolvedDownloadUrl
				? 'waiting-for-assets'
				: isDownloadingNow
					? 'downloading'
					: 'checking';

	return {
		outdated,
		currentVersion,
		latestVersion: latestVersion || null,
		tagName: tagName || null,
		publishedAt: publishedAt || null,
		downloadUrl: resolvedDownloadUrl,
		fileName: asset?.name || null,
		size: expectedSize,
		downloaded: alreadyDownloaded,
		downloading: isDownloadingNow,
		progress: alreadyDownloaded ? 100 : cachedUpdateInfo?.progress || 0,
		status,
	};
}

export function getCachedUpdateInfo(): DesktopUpdateCheckResult {
	const currentVersion = cleanVersionString(app.getVersion());
	if (cachedUpdateInfo) {
		return { ...cachedUpdateInfo };
	}
	return {
		outdated: false,
		currentVersion,
		latestVersion: currentVersion,
		tagName: null,
		publishedAt: null,
		downloadUrl: null,
		fileName: null,
		size: null,
		downloaded: false,
		downloading: false,
		progress: 0,
		status: 'up-to-date',
	};
}

export async function checkDesktopRelease(options?: { apiBaseUrl?: string; timeoutMs?: number; log?: (msg: string) => void }): Promise<DesktopUpdateCheckResult> {
	const currentVersion = cleanVersionString(app.getVersion());
	const timeoutMs = options?.timeoutMs ?? 8000;
	const bases = getCandidateApiBases(options?.apiBaseUrl);

	for (const base of bases) {
		try {
			const res = await fetch(`${base}/api/releases/latest`, {
				signal: AbortSignal.timeout(timeoutMs),
				headers: { Accept: 'application/json' },
			});
			if (!res.ok) continue;

			const data = (await res.json()) as {
				desktop?: {
					tag?: string | null;
					version?: string | null;
					publishedAt?: string | null;
					assets?: {
						windows?: { name: string; url: string; size?: number; version?: string } | null;
						macos?: { name: string; url: string; size?: number; version?: string } | null;
						linux?: { name: string; url: string; size?: number; version?: string } | null;
					};
				} | null;
			};

			const desktop = data?.desktop;
			if (!desktop) continue;

			const asset = process.platform === 'win32' ? desktop.assets?.windows : process.platform === 'darwin' ? desktop.assets?.macos : desktop.assets?.linux;
			const result = buildCheckResult(currentVersion, desktop.version, desktop.tag, desktop.publishedAt, asset);
			cachedUpdateInfo = result;
			options?.log?.(
				`UPDATE CHECK (${base}): current=${currentVersion} latest=${result.latestVersion || 'unknown'} outdated=${result.outdated} assetReady=${Boolean(result.downloadUrl)} staged=${result.downloaded}`
			);
			return result;
		} catch (err) {
			options?.log?.(`UPDATE CHECK FAILED (${base}): ${(err as Error).message}`);
		}
	}

	// Direct GitHub Releases API fallback (filters strictly for desktop@* tags)
	try {
		const ghRes = await fetch(GITHUB_RELEASES_API, {
			signal: AbortSignal.timeout(timeoutMs),
			headers: {
				Accept: 'application/vnd.github+json',
				'User-Agent': 'Xernerx-Pulse-Desktop',
			},
		});

		if (ghRes.ok) {
			const releases = (await ghRes.json()) as Array<{
				tag_name: string;
				name?: string;
				draft?: boolean;
				prerelease?: boolean;
				published_at?: string;
				assets?: Array<{ name: string; browser_download_url: string; size?: number }>;
			}>;

			const desktopReleases = (Array.isArray(releases) ? releases : [])
				.filter((r) => !r.draft && !r.prerelease && /^desktop@/i.test(r.tag_name))
				.sort((a, b) => {
					const verA = cleanVersionString(a.tag_name);
					const verB = cleanVersionString(b.tag_name);
					if (isRemoteVersionNewer(verA, verB)) return 1;
					if (isRemoteVersionNewer(verB, verA)) return -1;
					return new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime();
				});

			const ext = process.platform === 'win32' ? '.exe' : process.platform === 'darwin' ? '.dmg' : '.appimage';
			const targetRelease = desktopReleases.find((r) => (r.assets || []).some((a) => String(a.name || '').toLowerCase().endsWith(ext))) ?? desktopReleases[0];

			if (targetRelease) {
				const asset = (targetRelease.assets || []).find((a) => String(a.name || '').toLowerCase().endsWith(ext));
				const result = buildCheckResult(currentVersion, targetRelease.tag_name, targetRelease.tag_name, targetRelease.published_at, asset);
				cachedUpdateInfo = result;
				options?.log?.(
					`UPDATE CHECK (github fallback): current=${currentVersion} latest=${result.latestVersion || 'unknown'} outdated=${result.outdated} staged=${result.downloaded}`
				);
				return result;
			}
		}
	} catch (err) {
		options?.log?.(`UPDATE CHECK FAILED (github fallback): ${(err as Error).message}`);
	}

	return getCachedUpdateInfo();
}

/**
 * Streams the update installer to a `.part` temporary file, verifies byte size,
 * and atomically renames it to the final staged installer path.
 */
export async function stageUpdateBinary(
	ctx: UpdaterContext,
	targetInfo?: DesktopUpdateCheckResult,
	options?: { showSplashStatus?: boolean; foreground?: boolean }
): Promise<string | null> {
	if (options?.foreground) {
		showForegroundTaskbarProgress = true;
	}
	if (activeStagePromise) return activeStagePromise;

	activeStagePromise = (async () => {
		const showStatus = Boolean(options?.showSplashStatus);
		try {
			const info = targetInfo?.downloadUrl ? targetInfo : await checkDesktopRelease({ apiBaseUrl: ctx.getApiBaseUrl(), log: ctx.log });
			if (!info.outdated || !info.downloadUrl) {
				return null;
			}

			const tempPath = resolveStagedInstallerPath(info);
			if (isStagedBinaryValid(tempPath, info.size)) {
				cachedUpdateInfo = {
					...info,
					downloaded: true,
					downloading: false,
					progress: 100,
					status: 'ready',
				};
				ctx.onUpdateStateChange?.(cachedUpdateInfo);
				broadcastUpdateProgress(
					ctx,
					{
						status: 'ready',
						progress: 100,
						downloaded: true,
						version: info.latestVersion,
						message: `Update v${info.latestVersion || 'latest'} ready to install`,
					},
					showStatus
				);
				return tempPath;
			}

			const partPath = `${tempPath}.part`;
			try {
				if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
			} catch {}

			cachedUpdateInfo = {
				...info,
				downloaded: false,
				downloading: true,
				progress: 1,
				status: 'downloading',
			};
			ctx.onUpdateStateChange?.(cachedUpdateInfo);

			broadcastUpdateProgress(
				ctx,
				{
					status: 'downloading',
					progress: 1,
					downloaded: false,
					version: info.latestVersion,
					message: `Downloading update ${info.latestVersion ? `v${info.latestVersion} ` : ''}(1%)…`,
				},
				showStatus
			);

			const res = await fetch(info.downloadUrl, {
				headers: { 'User-Agent': 'Xernerx-Pulse-Desktop' },
			});
			if (!res.ok || !res.body) {
				throw new Error(`Download failed with HTTP ${res.status}`);
			}

			const totalBytes = Number(res.headers.get('content-length')) || info.size || 0;
			let downloadedBytes = 0;
			let lastReportedPercent = 1;

			const fileStream = fs.createWriteStream(partPath);
			const reader = res.body.getReader();

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				if (value) {
					downloadedBytes += value.byteLength;
					fileStream.write(Buffer.from(value));
					if (totalBytes > 0) {
						const pct = Math.min(99, Math.max(1, Math.round((downloadedBytes / totalBytes) * 100)));
						if (pct !== lastReportedPercent) {
							lastReportedPercent = pct;
							if (cachedUpdateInfo) cachedUpdateInfo.progress = pct;
							broadcastUpdateProgress(
								ctx,
								{
									status: 'downloading',
									progress: pct,
									downloadedBytes,
									totalBytes,
									downloaded: false,
									version: info.latestVersion,
									message: `Downloading update ${info.latestVersion ? `v${info.latestVersion} ` : ''}(${pct}%)…`,
								},
								showStatus
							);
						}
					}
				}
			}

			await new Promise<void>((resolve, reject) => {
				fileStream.end(() => resolve());
				fileStream.on('error', reject);
			});

			if (downloadedBytes < MIN_VALID_BINARY_BYTES || (totalBytes > 0 && downloadedBytes !== totalBytes)) {
				try {
					fs.unlinkSync(partPath);
				} catch {}
				throw new Error(`Incomplete download (${downloadedBytes} of ${totalBytes} bytes)`);
			}

			try {
				if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
			} catch {}
			fs.renameSync(partPath, tempPath);

			cleanupOldStagedInstallers(info.currentVersion, tempPath);

			cachedUpdateInfo = {
				...info,
				downloaded: true,
				downloading: false,
				progress: 100,
				status: 'ready',
			};
			ctx.onUpdateStateChange?.(cachedUpdateInfo);

			ctx.log(`UPDATE STAGED READY: ${tempPath} (${downloadedBytes} bytes)`);
			broadcastUpdateProgress(
				ctx,
				{
					status: 'ready',
					progress: 100,
					downloadedBytes,
					totalBytes: totalBytes || downloadedBytes,
					downloaded: true,
					version: info.latestVersion,
					message: `Update v${info.latestVersion || 'latest'} ready to install`,
				},
				showStatus
			);

			return tempPath;
		} catch (error) {
			const message = (error as Error).message || 'Failed to download update';
			ctx.log(`UPDATE STAGE WARNING: ${message}`);
			if (cachedUpdateInfo) {
				cachedUpdateInfo.downloading = false;
				cachedUpdateInfo.status = 'error';
				ctx.onUpdateStateChange?.(cachedUpdateInfo);
			}
			if (options?.foreground) {
				ctx.sendError(message);
				broadcastUpdateProgress(
					ctx,
					{
						status: 'error',
						progress: 0,
						error: message,
					},
					showStatus
				);
			}
			return null;
		} finally {
			activeStagePromise = null;
			showForegroundTaskbarProgress = false;
		}
	})();

	return activeStagePromise;
}

/**
 * Silently installs a verified staged update binary and relaunches Xernerx Pulse without wizard prompts.
 */
export async function applyStagedUpdate(
	ctx: UpdaterContext,
	stagedPath: string,
	version?: string | null,
	options?: { relaunchHidden?: boolean }
): Promise<boolean> {
	if (!fs.existsSync(stagedPath)) return false;

	const targetVersion = version || cachedUpdateInfo?.latestVersion || null;
	const relaunchHidden = Boolean(options?.relaunchHidden);
	recordUpdateAttempt(app.getVersion(), targetVersion);

	broadcastUpdateProgress(
		ctx,
		{
			status: 'installing',
			progress: 100,
			downloaded: true,
			version: targetVersion,
			message: `Installing update ${targetVersion ? `v${targetVersion} ` : ''}& restarting…`,
		},
		true
	);

	ctx.log(`APPLYING STAGED UPDATE: ${stagedPath} (relaunchHidden=${relaunchHidden})`);
	await ctx.prepareQuit();

	await new Promise((r) => setTimeout(r, 400));

	const relaunchArgs = relaunchHidden ? ['--relaunch', '--updated', '--hidden'] : ['--relaunch', '--updated'];

	if (process.platform === 'win32') {
		const tempDir = app.getPath('temp');
		const scriptPath = path.join(tempDir, 'xernerx-pulse-apply-update.ps1');
		const vbsPath = path.join(tempDir, 'xernerx-pulse-apply-update.vbs');
		const installDir = path.dirname(process.execPath);
		const logFile = path.join(app.getPath('userData'), 'pulse-updater.log');
		const psQuote = (val: string) => `'${String(val).replace(/'/g, "''")}'`;
		const psRelaunchArgs = relaunchArgs.map(psQuote).join(', ');

		const psScript = [
			'$ErrorActionPreference = "SilentlyContinue"',
			`$installer = ${psQuote(stagedPath)}`,
			`$appExe = ${psQuote(process.execPath)}`,
			`$installDir = ${psQuote(installDir)}`,
			`$parentPid = ${process.pid}`,
			`$logFile = ${psQuote(logFile)}`,
			'function Write-Log($msg) {',
			'    try {',
			'        $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")',
			'        Add-Content -Path $logFile -Value "[$ts] $msg" -Encoding UTF8',
			'    } catch {}',
			'}',
			'Write-Log "UPDATER HELPER: Waiting for PID $parentPid to exit..."',
			'if ($parentPid -gt 0) {',
			'    Wait-Process -Id $parentPid -Timeout 10 -ErrorAction SilentlyContinue',
			'}',
			'Start-Sleep -Milliseconds 600',
			'try {',
			'    $remaining = Get-CimInstance Win32_Process | Where-Object { $_.Path -and $_.Path.StartsWith($installDir, [System.StringComparison]::OrdinalIgnoreCase) }',
			'    foreach ($p in $remaining) {',
			'        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue',
			'    }',
			'} catch {}',
			'Start-Sleep -Milliseconds 400',
			'$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
			'$isPerMachine = $false',
			'if ($env:ProgramFiles -and $installDir.StartsWith($env:ProgramFiles, [System.StringComparison]::OrdinalIgnoreCase)) {',
			'    $isPerMachine = $true',
			'}',
			'$modeFlag = if ($isPerMachine) { "/allusers" } else { "/currentuser" }',
			'$nsisArgString = "/S $modeFlag --updated /D=$installDir"',
			'Write-Log ("UPDATER HELPER: Running installer " + $installer + " (" + $nsisArgString + ") perMachine=" + $isPerMachine + " isAdmin=" + $isAdmin)',
			'try {',
			'    if ($isPerMachine -and -not $isAdmin) {',
			'        $proc = Start-Process -FilePath $installer -ArgumentList $nsisArgString -Verb RunAs -Wait -PassThru -ErrorAction Stop',
			'    } else {',
			'        $proc = Start-Process -FilePath $installer -ArgumentList $nsisArgString -Wait -PassThru -ErrorAction Stop',
			'    }',
			'    Write-Log ("UPDATER HELPER: Installer finished with exitCode=" + $proc.ExitCode)',
			'} catch {',
			'    Write-Log ("UPDATER HELPER ERROR: " + $_.Exception.Message)',
			'}',
			'if (Test-Path $appExe) {',
			'    Write-Log ("UPDATER HELPER: Relaunching " + $appExe)',
			`    Start-Process -FilePath $appExe -ArgumentList @(${psRelaunchArgs})`,
			'}',
		].join('\r\n');

		const systemRoot = process.env.SystemRoot || 'C:\\Windows';
		const psExe = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
		const wscriptExe = path.join(systemRoot, 'System32', 'wscript.exe');
		const vbsCmd = `""${psExe}"" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""${scriptPath}""`;
		const vbsScript = `CreateObject("WScript.Shell").Run "${vbsCmd}", 0, False\r\n`;

		try {
			fs.writeFileSync(scriptPath, psScript, 'utf8');
			fs.writeFileSync(vbsPath, vbsScript, 'utf8');
		} catch (err) {
			ctx.log(`FAILED TO WRITE UPDATER SCRIPT: ${(err as Error).message}`);
		}

		// Spawn wscript.exe (GUI subsystem) so detached PowerShell never flashes a console window.
		const child = spawn(wscriptExe, ['//B', '//NoLogo', vbsPath], {
			detached: true,
			stdio: 'ignore',
			windowsHide: true,
		});
		child.unref();
		app.exit(0);
		return true;
	}

	if (process.platform === 'linux') {
		try {
			fs.chmodSync(stagedPath, 0o755);
		} catch {}

		const currentAppImage = process.env.APPIMAGE;
		if (currentAppImage) {
			try {
				fs.copyFileSync(stagedPath, currentAppImage);
				fs.chmodSync(currentAppImage, 0o755);
				try {
					fs.unlinkSync(stagedPath);
				} catch {}
				const child = spawn(currentAppImage, relaunchArgs, {
					detached: true,
					stdio: 'ignore',
				});
				child.unref();
				app.exit(0);
				return true;
			} catch (err) {
				ctx.log(`LINUX APPIMAGE REPLACE FALLBACK: ${(err as Error).message}`);
			}
		}

		const child = spawn(stagedPath, relaunchArgs, {
			detached: true,
			stdio: 'ignore',
		});
		child.unref();
		app.exit(0);
		return true;
	}

	if (process.platform === 'darwin') {
		const mountPoint = `/Volumes/XernerxPulseUpdate-${Date.now()}`;
		const argsJoined = relaunchArgs.join(' ');
		const script = [
			'sleep 1',
			`if hdiutil attach "$PULSE_INSTALLER" -nobrowse -quiet -mountpoint "${mountPoint}"; then`,
			`  APP_BUNDLE=$(find "${mountPoint}" -maxdepth 1 -name "*.app" | head -n 1)`,
			'  if [ -n "$APP_BUNDLE" ] && rm -rf "/Applications/Xernerx Pulse.app" && ditto "$APP_BUNDLE" "/Applications/Xernerx Pulse.app"; then',
			`    hdiutil detach "${mountPoint}" -quiet || true`,
			'    rm -f "$PULSE_INSTALLER" || true',
			`    open -a "/Applications/Xernerx Pulse.app" --args ${argsJoined}`,
			'    exit 0',
			'  fi',
			`  hdiutil detach "${mountPoint}" -quiet || true`,
			'fi',
			'open "$PULSE_INSTALLER"',
		].join('\n');

		const child = spawn('sh', ['-c', script], {
			detached: true,
			stdio: 'ignore',
			env: {
				...process.env,
				PULSE_INSTALLER: stagedPath,
			},
		});
		child.unref();
		app.exit(0);
		return true;
	}

	await shell.openPath(stagedPath);
	app.exit(0);
	return true;
}

export function hasStagedUpdate(): { ready: boolean; path: string | null; version: string | null } {
	const currentVersion = cleanVersionString(app.getVersion());
	if (cachedUpdateInfo?.outdated) {
		const stagedPath = resolveStagedInstallerPath(cachedUpdateInfo);
		if (isStagedBinaryValid(stagedPath, cachedUpdateInfo.size)) {
			return { ready: true, path: stagedPath, version: cachedUpdateInfo.latestVersion };
		}
	}
	const onDisk = findBestStagedInstallerOnDisk(currentVersion);
	if (onDisk) {
		return { ready: true, path: onDisk.path, version: onDisk.version };
	}
	return { ready: false, path: null, version: null };
}

export async function maybeApplyStagedUpdateWhileHidden(ctx: UpdaterContext): Promise<boolean> {
	if (!app.isPackaged || activeInstallPromise || !ctx.isWindowHidden()) return false;
	const staged = hasStagedUpdate();
	if (!staged.ready || !staged.path) return false;
	const currentVersion = cleanVersionString(app.getVersion());
	if (shouldSkipAutoUpdate(currentVersion, staged.version)) return false;
	ctx.log(`SILENT TRAY UPDATE: Applying staged v${staged.version || 'latest'} while window is hidden...`);
	return applyStagedUpdate(ctx, staged.path, staged.version, { relaunchHidden: true });
}

export async function downloadAndInstallUpdate(ctx: UpdaterContext, targetInfo?: DesktopUpdateCheckResult): Promise<boolean> {
	if (activeInstallPromise) return activeInstallPromise;

	activeInstallPromise = (async () => {
		try {
			const info = targetInfo?.downloadUrl ? targetInfo : await checkDesktopRelease({ apiBaseUrl: ctx.getApiBaseUrl(), log: ctx.log });
			if (!info.downloadUrl) {
				broadcastUpdateProgress(ctx, {
					status: 'error',
					progress: 0,
					error: 'No installer package found for your operating system.',
				});
				return false;
			}

			const stagedPath = await stageUpdateBinary(ctx, info, { foreground: true, showSplashStatus: true });
			if (!stagedPath) {
				return false;
			}

			return await applyStagedUpdate(ctx, stagedPath, info.latestVersion, { relaunchHidden: ctx.isWindowHidden() });
		} catch (error) {
			const message = (error as Error).message || 'Failed to install update';
			ctx.sendError(message);
			broadcastUpdateProgress(ctx, {
				status: 'error',
				progress: 0,
				error: message,
			});
			return false;
		} finally {
			activeInstallPromise = null;
		}
	})();

	return activeInstallPromise;
}

export function startBackgroundUpdatePoller(ctx: UpdaterContext) {
	if (backgroundPollTimer) {
		clearTimeout(backgroundPollTimer);
		backgroundPollTimer = null;
	}

	const runCycle = async () => {
		let nextDelay = NORMAL_POLL_INTERVAL_MS;
		try {
			const info = await checkDesktopRelease({ apiBaseUrl: ctx.getApiBaseUrl(), log: ctx.log });
			ctx.onUpdateStateChange?.(info);
			if (info.outdated) {
				if (!info.downloadUrl) {
					ctx.log(`UPDATE POLLER: Tag ${info.tagName || info.latestVersion} detected, waiting for OS binary asset...`);
					nextDelay = ASSET_WAIT_POLL_INTERVAL_MS;
				} else {
					let stagedPath: string | null = info.downloaded ? resolveStagedInstallerPath(info) : null;
					if (!stagedPath) {
						stagedPath = await stageUpdateBinary(ctx, info, { foreground: false, showSplashStatus: false });
						if (!stagedPath) {
							nextDelay = ASSET_WAIT_POLL_INTERVAL_MS;
						}
					} else {
						broadcastUpdateProgress(ctx, {
							status: 'ready',
							progress: 100,
							downloaded: true,
							version: info.latestVersion,
						});
					}

					// If Pulse is running silently in the system tray (window hidden), apply & relaunch automatically
					// so unattended WOL-bridge PCs stay updated without any manual interaction.
					if (stagedPath && app.isPackaged && ctx.isWindowHidden() && !shouldSkipAutoUpdate(info.currentVersion, info.latestVersion)) {
						ctx.log(`UPDATE POLLER: Applying staged update v${info.latestVersion} silently while running in tray...`);
						await applyStagedUpdate(ctx, stagedPath, info.latestVersion, { relaunchHidden: true });
						return;
					}
				}
			}
		} catch (err) {
			ctx.log(`BACKGROUND UPDATE POLL ERROR: ${(err as Error).message}`);
		} finally {
			backgroundPollTimer = setTimeout(runCycle, nextDelay);
		}
	};

	backgroundPollTimer = setTimeout(runCycle, 4000);
}

/**
 * Discord / Crea-Accent Studio-style startup updater:
 * - Cleans up old staged installers after booting into an updated version.
 * - Immediately applies an already-staged update on disk (or downloads & applies a newly available release)
 *   before opening the main window, with zero user clicks required.
 * - Returns `true` if an update installation was triggered (meaning the current process is exiting).
 */
export async function runStartupUpdater(ctx: UpdaterContext, options?: { startedHidden?: boolean }): Promise<boolean> {
	const currentVersion = cleanVersionString(app.getVersion());
	const startedHidden = Boolean(options?.startedHidden);
	cleanupOldStagedInstallers(currentVersion);

	if (!app.isPackaged) {
		startBackgroundUpdatePoller(ctx);
		return false;
	}

	if (process.argv.includes('--updated')) {
		startBackgroundUpdatePoller(ctx);
		return false;
	}

	// Fast path: if a verified newer installer was already pre-downloaded during a previous session, apply immediately.
	const preStaged = findBestStagedInstallerOnDisk(currentVersion);
	if (preStaged && !shouldSkipAutoUpdate(currentVersion, preStaged.version)) {
		ctx.log(`STARTUP PRE-STAGED UPDATE READY: v${currentVersion} -> v${preStaged.version}`);
		const preInfo: DesktopUpdateCheckResult = {
			outdated: true,
			currentVersion,
			latestVersion: preStaged.version,
			tagName: `desktop@${preStaged.version}`,
			publishedAt: null,
			downloadUrl: null,
			fileName: path.basename(preStaged.path),
			size: null,
			downloaded: true,
			downloading: false,
			progress: 100,
			status: 'ready',
		};
		cachedUpdateInfo = preInfo;
		if (!startedHidden) {
			await ctx.onStartupUpdateFound?.(preInfo);
		}
		const applied = await applyStagedUpdate(ctx, preStaged.path, preStaged.version, { relaunchHidden: startedHidden });
		if (applied) return true;
	}

	try {
		const info = await checkDesktopRelease({ apiBaseUrl: ctx.getApiBaseUrl(), timeoutMs: 4500, log: ctx.log });
		ctx.onUpdateStateChange?.(info);
		if (info.outdated && info.downloadUrl) {
			if (shouldSkipAutoUpdate(currentVersion, info.latestVersion)) {
				ctx.log(
					`STARTUP UPDATE SKIPPED: Recent update attempt from v${currentVersion} -> v${info.latestVersion} did not complete; skipping auto-apply on startup to avoid restart loop.`
				);
				startBackgroundUpdatePoller(ctx);
				return false;
			}
			ctx.log(`STARTUP UPDATE AVAILABLE: v${currentVersion} -> v${info.latestVersion}`);
			if (!startedHidden) {
				await ctx.onStartupUpdateFound?.(info);
			}
			const stagedPath = await stageUpdateBinary(ctx, info, { foreground: !startedHidden, showSplashStatus: !startedHidden });
			if (stagedPath) {
				const applied = await applyStagedUpdate(ctx, stagedPath, info.latestVersion, { relaunchHidden: startedHidden });
				if (applied) return true;
			}
		}
	} catch (error) {
		ctx.log(`STARTUP UPDATE CHECK INFO: ${(error as Error).message}`);
	}

	startBackgroundUpdatePoller(ctx);
	return false;
}
