/** @format */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DesktopPersistedState } from '../types';
import type { CloudflareTunnelStatus } from './cloudflare';

const execFileAsync = promisify(execFile);

export const BOOT_TASK_NAME = 'XernerxPulseBootAgent';

function getBootBaseDir(): string {
	return path.join(process.env.ProgramData || 'C:\\ProgramData', 'Xernerx Pulse');
}

export function getBootBinDir(): string {
	return path.join(getBootBaseDir(), 'bin');
}

export function getBootStateDir(): string {
	return path.join(getBootBaseDir(), 'state');
}

export function getBootConfigPath(): string {
	return path.join(getBootStateDir(), 'agent-config.json');
}

export function getBootStatusPath(): string {
	return path.join(getBootStateDir(), 'status.json');
}

export function getBootInstalledMarkerPath(): string {
	return path.join(getBootStateDir(), 'installed.json');
}

export function getBootLogPath(): string {
	return path.join(getBootStateDir(), 'boot-agent.log');
}

export function getBootScriptPath(): string {
	return path.join(getBootBinDir(), 'boot-agent.js');
}

export function getBootLauncherPath(): string {
	return path.join(getBootBinDir(), 'run-boot-agent.cmd');
}

export interface BootAgentLiveStatus {
	alive: boolean;
	pid?: number;
	connected: boolean;
	relayWsUrl: string;
	lastHeartbeatAt?: string;
	lastError?: string;
	updatedAt?: number;
	cloudflare?: CloudflareTunnelStatus;
}

export interface BootServiceStatus {
	supported: boolean;
	installed: boolean;
	running: boolean;
	connected: boolean;
}

export function readBootAgentLiveStatus(): BootAgentLiveStatus {
	if (process.platform !== 'win32') {
		return { alive: false, connected: false, relayWsUrl: '' };
	}
	try {
		const statusPath = getBootStatusPath();
		if (!fs.existsSync(statusPath)) {
			return { alive: false, connected: false, relayWsUrl: '' };
		}
		const parsed = JSON.parse(fs.readFileSync(statusPath, 'utf8')) as {
			pid?: number;
			connected?: boolean;
			relayWsUrl?: string;
			lastHeartbeatAt?: string;
			lastError?: string;
			updatedAt?: number;
			cloudflare?: CloudflareTunnelStatus;
		};
		const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
		const fresh = Date.now() - updatedAt < 18_000;
		return {
			alive: fresh,
			pid: parsed.pid,
			connected: fresh && Boolean(parsed.connected),
			relayWsUrl: parsed.relayWsUrl || '',
			lastHeartbeatAt: parsed.lastHeartbeatAt,
			lastError: parsed.lastError,
			updatedAt,
			cloudflare: fresh ? parsed.cloudflare : undefined,
		};
	} catch {
		return { alive: false, connected: false, relayWsUrl: '' };
	}
}

function hasInstalledMarker(): boolean {
	try {
		const markerPath = getBootInstalledMarkerPath();
		if (!fs.existsSync(markerPath)) return false;
		const parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8').replace(/^\uFEFF/, '')) as { installed?: boolean };
		return Boolean(parsed.installed) && fs.existsSync(getBootScriptPath()) && fs.existsSync(getBootLauncherPath());
	} catch {
		return false;
	}
}

function diagnoseMissingInstall(): string {
	const missing: string[] = [];
	if (!fs.existsSync(getBootInstalledMarkerPath())) missing.push('installed.json');
	if (!fs.existsSync(getBootScriptPath())) missing.push('boot-agent.js');
	if (!fs.existsSync(getBootLauncherPath())) missing.push('run-boot-agent.cmd');
	return missing.length > 0 ? `Scheduled task files missing (${missing.join(', ')})` : 'Scheduled task was not registered';
}

export async function getBootServiceStatus(): Promise<BootServiceStatus> {
	if (process.platform !== 'win32') {
		return { supported: false, installed: false, running: false, connected: false };
	}

	const live = readBootAgentLiveStatus();
	// Note: Windows hides NT AUTHORITY\SYSTEM scheduled tasks from non-elevated `schtasks /Query` calls
	// (returning Access Denied / File Not Found). Check `schtasks` first, then fall back to the
	// ProgramData installed marker written by the elevated installer and live status heartbeat.
	try {
		await execFileAsync('schtasks.exe', ['/Query', '/TN', BOOT_TASK_NAME], {
			timeout: 3500,
			windowsHide: true,
		});
		return {
			supported: true,
			installed: true,
			running: live.alive,
			connected: live.connected,
		};
	} catch {
		const installed = hasInstalledMarker() || live.alive;
		return {
			supported: true,
			installed,
			running: live.alive,
			connected: live.connected,
		};
	}
}

function buildBootConfigPayload(state: DesktopPersistedState, options?: { cloudflareUpdateRequestedAt?: number }) {
	if (!state.userId || !state.deviceId || !state.siteId || !state.relayWsUrl) {
		return { disabled: true };
	}
	let appVersion: string | undefined;
	try {
		const pkgRaw = fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8');
		const parsed = JSON.parse(pkgRaw) as { version?: string };
		appVersion = parsed.version;
	} catch {
		// ignore
	}
	return {
		disabled: false,
		relayWsUrl: state.relayWsUrl,
		userId: state.userId,
		deviceId: state.deviceId,
		siteId: state.siteId,
		name: state.deviceName || os.hostname(),
		deviceType: state.deviceType || 'desktop',
		deviceToken: state.deviceToken,
		appVersion,
		roaming: Boolean(state.roaming),
		capabilities: state.capabilities || {
			wolBridge: true,
			lanScanner: true,
			remotePower: true,
			autostart: true,
			wolConfigured: false,
		},
		powerPolicy: state.powerPolicy || {
			allowSleep: true,
			allowRestart: true,
			allowShutdown: true,
		},
		cloudflareTunnel: state.cloudflareTunnel?.token
			? {
					enabled: Boolean(state.cloudflareTunnel.enabled),
					token: state.cloudflareTunnel.token,
					hostname: state.cloudflareTunnel.hostname,
					...(options?.cloudflareUpdateRequestedAt ? { updateRequestedAt: options.cloudflareUpdateRequestedAt } : {}),
				}
			: { enabled: false },
	};
}

/**
 * Silently updates the Boot Agent's JSON config if the Boot Service state directory exists.
 * Never triggers UAC — the boot-agent hot-reloads changes within ~4 seconds.
 */
export function syncBootAgentConfig(state: DesktopPersistedState, options?: { cloudflareUpdateRequestedAt?: number }): boolean {
	if (process.platform !== 'win32') return false;
	const configPath = getBootConfigPath();
	if (!fs.existsSync(configPath)) return false;
	try {
		fs.writeFileSync(configPath, JSON.stringify(buildBootConfigPayload(state, options), null, 2), 'utf8');
		return true;
	} catch {
		return false;
	}
}

export function disableBootAgentConfig(): void {
	if (process.platform !== 'win32') return;
	const configPath = getBootConfigPath();
	if (!fs.existsSync(configPath)) return;
	try {
		fs.writeFileSync(configPath, JSON.stringify({ disabled: true }), 'utf8');
	} catch {
		// ignore if not writable
	}
}

function psSingleQuote(val: string): string {
	return `'${val.replace(/'/g, "''")}'`;
}

function cleanupFiles(paths: string[]): void {
	for (const p of paths) {
		try {
			if (fs.existsSync(p)) fs.unlinkSync(p);
		} catch {
			// ignore
		}
	}
}

async function runElevatedPs1(scriptBody: string, resultPath: string): Promise<{ ok: boolean; error?: string }> {
	const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const ps1Path = path.join(os.tmpdir(), `xernerx-pulse-boot-elevated-${stamp}.ps1`);
	const wrapped = [
		`$ErrorActionPreference = 'Stop'`,
		`try {`,
		scriptBody,
		`  Set-Content -Path ${psSingleQuote(resultPath)} -Value '{"ok":true}' -Encoding UTF8`,
		`  exit 0`,
		`} catch {`,
		`  $errMsg = $_.Exception.Message`,
		`  if ($_.InvocationInfo -and $_.InvocationInfo.ScriptLineNumber) { $errMsg = "Line $($_.InvocationInfo.ScriptLineNumber): $errMsg" }`,
		`  $errObj = @{ ok = $false; error = $errMsg } | ConvertTo-Json -Compress`,
		`  try { Set-Content -Path ${psSingleQuote(resultPath)} -Value $errObj -Encoding UTF8 } catch {}`,
		`  exit 1`,
		`}`,
	].join('\r\n');

	fs.writeFileSync(ps1Path, wrapped, 'utf8');

	// Use -EncodedCommand + single-string -ArgumentList so ShellExecuteEx (-Verb RunAs) never
	// mangles quotes or spaces in temp paths. If already elevated, run directly without UAC.
	const argListStr = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${ps1Path}"`;
	const launcherScript = [
		`$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)`,
		`$argList = ${psSingleQuote(argListStr)}`,
		`if ($isAdmin) {`,
		`  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ${psSingleQuote(ps1Path)}`,
		`  exit $LASTEXITCODE`,
		`} else {`,
		`  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList $argList`,
		`  if ($null -eq $p) { exit 2 }`,
		`  exit $p.ExitCode`,
		`}`,
	].join('\r\n');
	const encodedLauncher = Buffer.from(launcherScript, 'utf16le').toString('base64');

	try {
		await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedLauncher], {
			timeout: 60_000,
			windowsHide: true,
		});
		if (fs.existsSync(resultPath)) {
			try {
				const parsed = JSON.parse(fs.readFileSync(resultPath, 'utf8').replace(/^\uFEFF/, '')) as { ok?: boolean; error?: string };
				return { ok: Boolean(parsed.ok), error: parsed.error };
			} catch (parseErr) {
				return { ok: false, error: `Invalid installer result: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}` };
			}
		}
		return {
			ok: false,
			error: 'Elevated installer did not finish (no result file written — check UAC prompt or antivirus)',
		};
	} catch (err) {
		if (fs.existsSync(resultPath)) {
			try {
				const parsed = JSON.parse(fs.readFileSync(resultPath, 'utf8').replace(/^\uFEFF/, '')) as { ok?: boolean; error?: string };
				if (parsed.error) return { ok: false, error: parsed.error };
			} catch {
				// fall through
			}
		}
		return {
			ok: false,
			error: err instanceof Error ? err.message : 'UAC elevation cancelled or failed',
		};
	} finally {
		cleanupFiles([ps1Path, resultPath]);
	}
}

/**
 * Installs or removes the Windows Scheduled Task ("XernerxPulseBootAgent") running as SYSTEM at PC boot.
 * Uses a single Windows UAC prompt.
 *
 * Security: `bin\boot-agent.js` is locked to SYSTEM/Administrators only; only the non-executable
 * `state\` directory is writable by Users so the Desktop UI can sync permissions silently.
 */
export async function setWindowsBootService(
	enabled: boolean,
	state: DesktopPersistedState,
	bundledBootAgentPath: string,
	electronExecPath: string
): Promise<{ ok: boolean; status: BootServiceStatus; error?: string }> {
	if (process.platform !== 'win32') {
		return {
			ok: false,
			status: { supported: false, installed: false, running: false, connected: false },
			error: 'Boot service is currently only available on Windows',
		};
	}

	const baseDir = getBootBaseDir();
	const binDir = getBootBinDir();
	const stateDir = getBootStateDir();
	const targetScript = getBootScriptPath();
	const targetLauncher = getBootLauncherPath();
	const targetConfig = getBootConfigPath();
	const targetStatus = getBootStatusPath();
	const targetInstalled = getBootInstalledMarkerPath();
	const targetLog = getBootLogPath();
	const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const resultPath = path.join(os.tmpdir(), `xernerx-pulse-boot-result-${stamp}.json`);

	const stopRunningBootAgentSnippet = [
		`Stop-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -ErrorAction SilentlyContinue`,
		`Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and ($_.CommandLine -like '*boot-agent.js*' -or $_.CommandLine -like '*run-boot-agent.cmd*' -or ($_.Name -like 'cloudflared*' -and $_.CommandLine -like '*Xernerx Pulse*')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
		`Start-Sleep -Milliseconds 800`,
	].join('\r\n');

	if (enabled) {
		if (!state.userId || !state.deviceId || !state.siteId || !state.relayWsUrl) {
			const status = await getBootServiceStatus();
			return {
				ok: false,
				status,
				error: 'Connect Cloud Sync and enroll this PC via Setup Wizard first.',
			};
		}

		// Stage bundled boot-agent.js + launcher .cmd + config JSON + installed marker in temp
		// so elevated PowerShell can copy them cleanly even when Electron runs inside app.asar.
		const stageScript = path.join(os.tmpdir(), `xernerx-pulse-boot-agent-${stamp}.js`);
		const stageLauncher = path.join(os.tmpdir(), `xernerx-pulse-boot-launcher-${stamp}.cmd`);
		const stageConfig = path.join(os.tmpdir(), `xernerx-pulse-boot-config-${stamp}.json`);
		const stageInstalled = path.join(os.tmpdir(), `xernerx-pulse-boot-installed-${stamp}.json`);

		try {
			const scriptContent = fs.readFileSync(bundledBootAgentPath);
			fs.writeFileSync(stageScript, scriptContent);
			const launcherBody = ['@echo off', 'set "ELECTRON_RUN_AS_NODE=1"', `set "PULSE_BOOT_STATE_DIR=${stateDir}"`, `"${electronExecPath}" "${targetScript}" >> "${targetLog}" 2>&1`, ''].join(
				'\r\n'
			);
			fs.writeFileSync(stageLauncher, launcherBody, 'utf8');
			fs.writeFileSync(stageConfig, JSON.stringify(buildBootConfigPayload(state), null, 2), 'utf8');
			fs.writeFileSync(
				stageInstalled,
				JSON.stringify(
					{
						installed: true,
						taskName: BOOT_TASK_NAME,
						electronExecPath,
						installedAt: new Date().toISOString(),
					},
					null,
					2
				),
				'utf8'
			);
		} catch (err) {
			cleanupFiles([stageScript, stageLauncher, stageConfig, stageInstalled]);
			const status = await getBootServiceStatus();
			return {
				ok: false,
				status,
				error: err instanceof Error ? err.message : 'Failed to prepare boot-agent bundle',
			};
		}

		// Use well-known Windows SIDs (*S-1-5-18 SYSTEM, *S-1-5-32-544 Administrators, *S-1-5-32-545 Users, *S-1-5-11 Authenticated Users)
		// so icacls works identically on English, Dutch, and all other Windows locales.
		// IMPORTANT: Never combine `/inheritance:r` with `/T` and `(OI)(CI)` on directories containing files — Windows ignores
		// (OI)(CI) on files, leaving them with an EMPTY DACL (Access Denied even for Administrators!).
		// Instead, set the directory ACL without `/T` and run `icacls <dir>\* /reset /C` so children cleanly inherit it.
		const cmdArg = `/d /c "${targetLauncher}"`;
		const elevatedBody = [
			`New-Item -ItemType Directory -Force -Path ${psSingleQuote(binDir)} | Out-Null`,
			`New-Item -ItemType Directory -Force -Path ${psSingleQuote(stateDir)} | Out-Null`,
			stopRunningBootAgentSnippet,
			`icacls ${psSingleQuote(baseDir)} /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-11:(OI)(CI)RX' | Out-Null`,
			`icacls ${psSingleQuote(binDir)} /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' '*S-1-5-11:(OI)(CI)RX' | Out-Null`,
			`icacls ${psSingleQuote(stateDir)} /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)M' '*S-1-5-11:(OI)(CI)M' | Out-Null`,
			`icacls ${psSingleQuote(path.join(binDir, '*'))} /reset /C 2>$null | Out-Null`,
			`icacls ${psSingleQuote(path.join(stateDir, '*'))} /reset /C 2>$null | Out-Null`,
			`Remove-Item -Force -ErrorAction SilentlyContinue ${psSingleQuote(targetStatus)}, ${psSingleQuote(targetScript)}, ${psSingleQuote(targetLauncher)}, ${psSingleQuote(targetConfig)}, ${psSingleQuote(targetInstalled)}`,
			`Copy-Item -Force -Path ${psSingleQuote(stageScript)} -Destination ${psSingleQuote(targetScript)}`,
			`Copy-Item -Force -Path ${psSingleQuote(stageLauncher)} -Destination ${psSingleQuote(targetLauncher)}`,
			`Copy-Item -Force -Path ${psSingleQuote(stageConfig)} -Destination ${psSingleQuote(targetConfig)}`,
			`Copy-Item -Force -Path ${psSingleQuote(stageInstalled)} -Destination ${psSingleQuote(targetInstalled)}`,
			`icacls ${psSingleQuote(path.join(binDir, '*'))} /reset /C 2>$null | Out-Null`,
			`icacls ${psSingleQuote(path.join(stateDir, '*'))} /reset /C 2>$null | Out-Null`,
			`$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ${psSingleQuote(cmdArg)} -WorkingDirectory ${psSingleQuote(baseDir)}`,
			`$trigger = New-ScheduledTaskTrigger -AtStartup`,
			`$principal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\\SYSTEM' -LogonType ServiceAccount -RunLevel Highest`,
			`$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)`,
			`Register-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Xernerx Pulse pre-login background WOL-Bridge & Remote Power agent' -Force | Out-Null`,
			`$verify = Get-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -ErrorAction Stop`,
			`if (-not $verify) { throw 'Scheduled task verification failed' }`,
			`Start-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)}`,
		].join('\r\n');

		const execRes = await runElevatedPs1(elevatedBody, resultPath);
		cleanupFiles([stageScript, stageLauncher, stageConfig, stageInstalled]);

		if (!execRes.ok) {
			const status = await getBootServiceStatus();
			return {
				ok: false,
				status,
				error: execRes.error || 'Scheduled task installation failed',
			};
		}

		// Wait up to ~4.5s for the newly started boot-agent to write its first live status.json
		let status = await getBootServiceStatus();
		for (let i = 0; i < 9 && !status.running; i += 1) {
			await new Promise((r) => setTimeout(r, 500));
			status = await getBootServiceStatus();
		}

		return {
			ok: status.installed,
			status,
			...(status.installed ? {} : { error: diagnoseMissingInstall() }),
		};
	}

	// Disable & clean up
	const elevatedRemove = [
		stopRunningBootAgentSnippet,
		`Unregister-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -Confirm:$false -ErrorAction SilentlyContinue`,
		`Remove-Item -Force -ErrorAction SilentlyContinue ${psSingleQuote(targetConfig)}, ${psSingleQuote(targetStatus)}, ${psSingleQuote(targetInstalled)}`,
	].join('\r\n');

	const removeRes = await runElevatedPs1(elevatedRemove, resultPath);
	const status = await getBootServiceStatus();
	return {
		ok: removeRes.ok && !status.installed,
		status,
		...(removeRes.ok ? {} : { error: removeRes.error }),
	};
}
