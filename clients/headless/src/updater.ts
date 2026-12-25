/** @format */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface HeadlessUpdateResult {
	ok: boolean;
	updated: boolean;
	message: string;
	fromCommit?: string;
	toCommit?: string;
}

let updateInProgress = false;

export function resolvePulseRepoDir(): string | null {
	if (process.env.PULSE_REPO_DIR && fs.existsSync(path.join(process.env.PULSE_REPO_DIR, '.git'))) {
		return path.resolve(process.env.PULSE_REPO_DIR);
	}

	const startDirs = [process.cwd(), path.dirname(fileURLToPath(import.meta.url))];
	for (const start of startDirs) {
		let dir = path.resolve(start);
		for (let i = 0; i < 8; i++) {
			if (fs.existsSync(path.join(dir, '.git')) && fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
				return dir;
			}
			const parent = path.dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
	}
	return null;
}

export async function triggerHeadlessSelfUpdate(): Promise<HeadlessUpdateResult> {
	if (updateInProgress) {
		return {
			ok: true,
			updated: false,
			message: 'Update is already running in the background...',
		};
	}

	const repoDir = resolvePulseRepoDir();
	if (!repoDir) {
		return {
			ok: false,
			updated: false,
			message: 'Pulse git repository not found. Set PULSE_REPO_DIR to enable remote self-update.',
		};
	}

	const branch = process.env.PULSE_UPDATE_BRANCH || 'main';
	const customCmd = process.env.PULSE_UPDATE_CMD;

	try {
		const { stdout: fromOut } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoDir, timeout: 4000 });
		const fromCommit = fromOut.trim();

		await execFileAsync('git', ['fetch', 'origin', branch, '--quiet'], { cwd: repoDir, timeout: 15_000 });

		const { stdout: toOut } = await execFileAsync('git', ['rev-parse', '--short', `origin/${branch}`], { cwd: repoDir, timeout: 4000 });
		const toCommit = toOut.trim();

		const { stdout: countOut } = await execFileAsync('git', ['rev-list', '--count', `HEAD..origin/${branch}`], { cwd: repoDir, timeout: 4000 });
		const behindCount = Number.parseInt(countOut.trim(), 10) || 0;

		if (behindCount === 0 && !customCmd) {
			return {
				ok: true,
				updated: false,
				fromCommit,
				toCommit,
				message: `Already up to date (${fromCommit})`,
			};
		}

		updateInProgress = true;
		const pid = process.pid;
		const serviceName = process.env.PULSE_SYSTEMD_SERVICE || 'xernerx-pulse-headless';

		// Run pull + install + build in a detached background shell so it survives service restart.
		// Ending with `kill -TERM <pid>` lets systemd (Restart=always) cleanly respawn the updated process without needing sudo.
		const defaultScript = [
			`cd "${repoDir}"`,
			`git pull --ff-only origin "${branch}"`,
			`pnpm install --frozen-lockfile`,
			`pnpm build:packages`,
			`pnpm --filter @xernerx/pulse-headless build`,
			`(systemctl restart "${serviceName}" 2>/dev/null || sudo -n systemctl restart "${serviceName}" 2>/dev/null || kill -TERM ${pid})`,
		].join(' && ');

		const script = customCmd || defaultScript;
		const logFile = process.env.PULSE_UPDATE_LOG || path.join(repoDir, '.pulse-update.log');
		const outFd = fs.openSync(logFile, 'a');

		const child =
			process.platform === 'win32'
				? spawn('cmd.exe', ['/c', script], { cwd: repoDir, detached: true, stdio: ['ignore', outFd, outFd] })
				: spawn('sh', ['-lc', script], { cwd: repoDir, detached: true, stdio: ['ignore', outFd, outFd] });

		child.unref();
		fs.closeSync(outFd);

		// Clear lock after 3 minutes in case a build error prevented process exit
		setTimeout(() => {
			updateInProgress = false;
		}, 180_000).unref();

		return {
			ok: true,
			updated: true,
			fromCommit,
			toCommit,
			message: `Updating headless node (${fromCommit} → ${toCommit}, ${behindCount} commit${behindCount === 1 ? '' : 's'}) and restarting...`,
		};
	} catch (err) {
		updateInProgress = false;
		return {
			ok: false,
			updated: false,
			message: err instanceof Error ? err.message : 'Failed to check or start headless update',
		};
	}
}
