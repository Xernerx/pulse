/** @format */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DesktopPersistedState } from '../types';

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
		};
	} catch {
		return { alive: false, connected: false, relayWsUrl: '' };
	}
}

export async function getBootServiceStatus(): Promise<BootServiceStatus> {
	if (process.platform !== 'win32') {
		return { supported: false, installed: false, running: false, connected: false };
	}

	const live = readBootAgentLiveStatus();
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
		return {
			supported: true,
			installed: false,
			running: live.alive,
			connected: live.connected,
		};
	}
}

function buildBootConfigPayload(state: DesktopPersistedState) {
	if (!state.userId || !state.deviceId || !state.siteId || !state.relayWsUrl) {
		return { disabled: true };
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
	};
}

/**
 * Silently updates the Boot Agent's JSON config if the Boot Service state directory exists.
 * Never triggers UAC — the boot-agent hot-reloads changes within ~4 seconds.
 */
export function syncBootAgentConfig(state: DesktopPersistedState): boolean {
	if (process.platform !== 'win32') return false;
	const configPath = getBootConfigPath();
	if (!fs.existsSync(configPath)) return false;
	try {
		fs.writeFileSync(configPath, JSON.stringify(buildBootConfigPayload(state), null, 2), 'utf8');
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

/**
 * Installs or removes the Windows Scheduled Task ("XernerxPulseBootAgent") running as SYSTEM at PC boot.
 * Uses a single Windows UAC prompt.
 *
 * Security: `bin\boot-agent.js` is locked to SYSTEM/Administrators only; only the non-executable
 * `state\agent-config.json` directory is writable by Users so the Desktop UI can sync permissions silently.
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
	const targetConfig = getBootConfigPath();
	const targetStatus = getBootStatusPath();

	if (enabled) {
		if (!state.userId || !state.deviceId || !state.siteId || !state.relayWsUrl) {
			const status = await getBootServiceStatus();
			return {
				ok: false,
				status,
				error: 'Connect Cloud Sync and enroll this PC via Setup Wizard first.',
			};
		}

		// Stage bundled boot-agent.js + launcher .cmd + config JSON in temp so elevated PowerShell
		// can copy them cleanly even when Electron runs packaged inside app.asar.
		const targetLauncher = getBootLauncherPath();
		const stamp = Date.now();
		const stageScript = path.join(os.tmpdir(), `xernerx-pulse-boot-agent-${stamp}.js`);
		const stageLauncher = path.join(os.tmpdir(), `xernerx-pulse-boot-launcher-${stamp}.cmd`);
		const stageConfig = path.join(os.tmpdir(), `xernerx-pulse-boot-config-${stamp}.json`);
		try {
			const scriptContent = fs.readFileSync(bundledBootAgentPath);
			fs.writeFileSync(stageScript, scriptContent);
			const launcherBody = ['@echo off', 'set ELECTRON_RUN_AS_NODE=1', `"${electronExecPath}" "${targetScript}"`, ''].join('\r\n');
			fs.writeFileSync(stageLauncher, launcherBody, 'utf8');
			fs.writeFileSync(stageConfig, JSON.stringify(buildBootConfigPayload(state), null, 2), 'utf8');
		} catch (err) {
			const status = await getBootServiceStatus();
			return {
				ok: false,
				status,
				error: err instanceof Error ? err.message : 'Failed to prepare boot-agent bundle',
			};
		}

		// Use well-known Windows SIDs (*S-1-5-18 SYSTEM, *S-1-5-32-544 Administrators, *S-1-5-32-545 Users)
		// so icacls works identically on English, Dutch, and all other Windows locales.
		const elevatedScript = [
			`$ErrorActionPreference = 'Stop'`,
			`New-Item -ItemType Directory -Force -Path ${psSingleQuote(binDir)} | Out-Null`,
			`New-Item -ItemType Directory -Force -Path ${psSingleQuote(stateDir)} | Out-Null`,
			`Stop-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -ErrorAction SilentlyContinue`,
			`Copy-Item -Force -Path ${psSingleQuote(stageScript)} -Destination ${psSingleQuote(targetScript)}`,
			`Copy-Item -Force -Path ${psSingleQuote(stageLauncher)} -Destination ${psSingleQuote(targetLauncher)}`,
			`Copy-Item -Force -Path ${psSingleQuote(stageConfig)} -Destination ${psSingleQuote(targetConfig)}`,
			`Remove-Item -Force -ErrorAction SilentlyContinue ${psSingleQuote(stageScript)}, ${psSingleQuote(stageLauncher)}, ${psSingleQuote(stageConfig)}`,
			`icacls ${psSingleQuote(binDir)} /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null`,
			`icacls ${psSingleQuote(stateDir)} /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)M' | Out-Null`,
			`$action = New-ScheduledTaskAction -Execute ${psSingleQuote(targetLauncher)} -WorkingDirectory ${psSingleQuote(baseDir)}`,
			`$trigger = New-ScheduledTaskTrigger -AtStartup`,
			`$principal = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\\SYSTEM' -LogonType ServiceAccount -RunLevel Highest`,
			`$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)`,
			`Register-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Xernerx Pulse pre-login background WOL-Bridge & Remote Power agent' -Force | Out-Null`,
			`Start-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)}`,
		].join('; ');

		const encoded = Buffer.from(elevatedScript, 'utf16le').toString('base64');
		const launcher = `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'`;

		try {
			await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', launcher], { timeout: 60_000 });
			// Give the boot agent a brief moment to write status.json
			await new Promise((r) => setTimeout(r, 1500));
			const status = await getBootServiceStatus();
			return { ok: status.installed, status, ...(status.installed ? {} : { error: 'Scheduled task was not registered' }) };
		} catch (err) {
			try {
				if (fs.existsSync(stageScript)) fs.unlinkSync(stageScript);
				if (fs.existsSync(stageLauncher)) fs.unlinkSync(stageLauncher);
				if (fs.existsSync(stageConfig)) fs.unlinkSync(stageConfig);
			} catch {}
			const status = await getBootServiceStatus();
			return {
				ok: false,
				status,
				error: err instanceof Error ? err.message : 'UAC elevation cancelled or failed',
			};
		}
	}

	// Disable & clean up
	const elevatedRemove = [
		`Stop-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -ErrorAction SilentlyContinue`,
		`Unregister-ScheduledTask -TaskName ${psSingleQuote(BOOT_TASK_NAME)} -Confirm:$false -ErrorAction SilentlyContinue`,
		`Remove-Item -Force -ErrorAction SilentlyContinue ${psSingleQuote(targetConfig)}, ${psSingleQuote(targetStatus)}`,
	].join('; ');

	const encoded = Buffer.from(elevatedRemove, 'utf16le').toString('base64');
	const launcher = `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'`;

	try {
		await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', launcher], { timeout: 60_000 });
		const status = await getBootServiceStatus();
		return { ok: !status.installed, status };
	} catch (err) {
		const status = await getBootServiceStatus();
		return {
			ok: false,
			status,
			error: err instanceof Error ? err.message : 'UAC elevation cancelled or failed',
		};
	}
}
