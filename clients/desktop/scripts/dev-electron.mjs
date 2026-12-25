import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.exe' : 'pnpm';

function runOnce(cmd, args, cwd) {
	return new Promise((resolve, reject) => {
		const child = spawn(cmd, args, {
			cwd,
			stdio: 'inherit',
		});
		child.on('exit', (code) => {
			if (code === 0) resolve();
			else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
		});
		child.on('error', reject);
	});
}

async function waitForUrl(url, timeoutMs = 45_000) {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		const ok = await new Promise((resolve) => {
			const req = http.get(url, (res) => {
				res.resume();
				resolve(true);
			});
			req.on('error', () => resolve(false));
			req.setTimeout(1000, () => {
				req.destroy();
				resolve(false);
			});
		});
		if (ok) return;
		await new Promise((r) => setTimeout(r, 400));
	}
	throw new Error(`Timed out waiting for Next.js renderer dev server at ${url}`);
}

async function main() {
	// 1. Build Electron main + preload bundles
	await runOnce(pnpmCmd, ['build:electron'], desktopRoot);

	// 2. Start Next.js renderer dev server on port 4001
	const nextProc = spawn(pnpmCmd, ['exec', 'next', 'dev', '-p', '4001'], {
		cwd: desktopRoot,
		stdio: 'inherit',
	});

	const devUrl = 'http://localhost:4001';
	await waitForUrl(devUrl);

	// 3. Launch Electron pointed at the live Next.js server
	const electronProc = spawn(pnpmCmd, ['exec', 'electron', '.'], {
		cwd: desktopRoot,
		stdio: 'inherit',
		env: {
			...process.env,
			ELECTRON_RENDERER_URL: devUrl,
		},
	});

	const cleanup = () => {
		try {
			nextProc.kill();
		} catch {}
		try {
			electronProc.kill();
		} catch {}
	};

	electronProc.on('exit', (code) => {
		cleanup();
		process.exit(code ?? 0);
	});

	process.on('SIGINT', () => {
		cleanup();
		process.exit(0);
	});
	process.on('SIGTERM', () => {
		cleanup();
		process.exit(0);
	});
}

main().catch((err) => {
	console.error('[desktop-dev] Failed to launch:', err);
	process.exit(1);
});
