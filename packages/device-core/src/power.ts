import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { PowerAction, PowerPolicy } from '@xernerx/pulse-shared';

const execFileAsync = promisify(execFile);

export class PowerPolicyDeniedError extends Error {
	statusCode = 403;
	action: PowerAction;

	constructor(action: PowerAction) {
		super(`Power action "${action}" is blocked by this device's local powerPolicy`);
		this.name = 'PowerPolicyDeniedError';
		this.action = action;
	}
}

export function isPowerActionAllowed(action: PowerAction, policy: PowerPolicy): boolean {
	switch (action) {
		case 'sleep':
			return policy.allowSleep;
		case 'restart':
			return policy.allowRestart;
		case 'shutdown':
			return policy.allowShutdown;
	}
}

export interface ExecutePowerOptions {
	dryRun?: boolean;
}

/**
 * Executes a system power command ONLY if permitted by the local powerPolicy.
 */
export async function executePowerAction(action: PowerAction, policy: PowerPolicy, options: ExecutePowerOptions = {}): Promise<{ ok: true; action: PowerAction; dryRun: boolean }> {
	if (!isPowerActionAllowed(action, policy)) {
		throw new PowerPolicyDeniedError(action);
	}

	if (options.dryRun) {
		return { ok: true, action, dryRun: true };
	}

	const platform = os.platform();

	if (platform === 'win32') {
		if (action === 'sleep') {
			await execFileAsync('powershell.exe', [
				'-NoProfile',
				'-NonInteractive',
				'-Command',
				"Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)",
			]);
		} else if (action === 'restart') {
			await execFileAsync('shutdown.exe', ['/r', '/t', '3', '/c', 'Xernerx Pulse remote restart']);
		} else if (action === 'shutdown') {
			await execFileAsync('shutdown.exe', ['/s', '/t', '3', '/c', 'Xernerx Pulse remote shutdown']);
		}
		return { ok: true, action, dryRun: false };
	}

	if (platform === 'darwin') {
		if (action === 'sleep') {
			await execFileAsync('pmset', ['sleepnow']);
		} else if (action === 'restart') {
			await execFileAsync('osascript', ['-e', 'tell app "System Events" to restart']);
		} else if (action === 'shutdown') {
			await execFileAsync('osascript', ['-e', 'tell app "System Events" to shut down']);
		}
		return { ok: true, action, dryRun: false };
	}

	// Linux
	if (action === 'sleep') {
		await execFileAsync('systemctl', ['suspend']);
	} else if (action === 'restart') {
		await execFileAsync('systemctl', ['reboot']);
	} else if (action === 'shutdown') {
		await execFileAsync('systemctl', ['poweroff']);
	}

	return { ok: true, action, dryRun: false };
}
