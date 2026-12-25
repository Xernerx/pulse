import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.exe' : 'pnpm';

const COLORS = {
	reset: '\x1b[0m',
	yellow: '\x1b[33m',
	cyan: '\x1b[36m',
	green: '\x1b[32m',
	magenta: '\x1b[35m',
	blue: '\x1b[34m',
};

function runSyncLike(cmd, args) {
	return new Promise((resolve, reject) => {
		const p = spawn(cmd, args, {
			cwd: repoRoot,
			stdio: 'inherit',
		});
		p.on('exit', (code) => {
			if (code === 0) resolve();
			else reject(new Error(`${cmd} ${args.join(' ')} failed with exit code ${code}`));
		});
		p.on('error', reject);
	});
}

function prefixStream(stream, label, color) {
	let buffer = '';
	stream.on('data', (chunk) => {
		buffer += chunk.toString();
		const lines = buffer.split(/\r?\n/);
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			if (line.length > 0) {
				process.stdout.write(`${color}[${label}]${COLORS.reset} ${line}\n`);
			}
		}
	});
}

async function main() {
	const args = new Set(process.argv.slice(2));
	const skipMobile = args.has('--no-mobile');
	const skipDesktop = args.has('--no-desktop');

	// Ensure workspace packages are built before starting apps
	const requiredDists = [path.join(repoRoot, 'packages/shared/dist/index.js'), path.join(repoRoot, 'packages/device-core/dist/index.js'), path.join(repoRoot, 'packages/relay-core/dist/index.js')];
	if (requiredDists.some((p) => !fs.existsSync(p))) {
		console.log(`${COLORS.cyan}[pulse]${COLORS.reset} Building shared packages first...`);
		await runSyncLike(pnpmCmd, ['build:packages']);
	}

	// Friendly reminder if apps/cloud/.env.local is missing
	const envLocalPath = path.join(repoRoot, 'apps/cloud/.env.local');
	if (!fs.existsSync(envLocalPath)) {
		console.log(
			`${COLORS.yellow}[pulse] Let op: apps/cloud/.env.local bestaat nog niet.${COLORS.reset}\n` +
				`        Kopieer apps/cloud/.env.example naar apps/cloud/.env.local en vul je MONGODB_URI in om te kunnen inloggen.\n`
		);
	}

	const services = [
		{ name: 'relay', color: COLORS.green, args: ['--filter', '@xernerx/pulse-relay', 'dev'] },
		{ name: 'cloud', color: COLORS.cyan, args: ['--filter', '@xernerx/pulse-cloud', 'dev'] },
	];

	if (!skipDesktop) {
		services.push({
			name: 'desktop',
			color: COLORS.magenta,
			args: ['--filter', '@xernerx/pulse-desktop', 'dev'],
		});
	}
	if (!skipMobile) {
		services.push({
			name: 'mobile',
			color: COLORS.blue,
			args: ['--filter', '@xernerx/pulse-mobile', 'start'],
		});
	}

	console.log(`${COLORS.cyan}[pulse]${COLORS.reset} Starting: ${services.map((s) => s.name).join(', ')} (Ctrl+C om alles te stoppen)\n`);

	const children = services.map((svc) => {
		const child = spawn(pnpmCmd, svc.args, {
			cwd: repoRoot,
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		if (child.stdout) prefixStream(child.stdout, svc.name, svc.color);
		if (child.stderr) prefixStream(child.stderr, svc.name, svc.color);
		child.on('exit', (code) => {
			if (code && code !== 0) {
				console.log(`${svc.color}[${svc.name}]${COLORS.reset} exited with code ${code}`);
			}
		});
		return child;
	});

	const shutdown = () => {
		console.log(`\n${COLORS.cyan}[pulse]${COLORS.reset} Stopping all services...`);
		for (const child of children) {
			try {
				child.kill();
			} catch {}
		}
		process.exit(0);
	};

	process.on('SIGINT', shutdown);
	process.on('SIGTERM', shutdown);
}

main().catch((err) => {
	console.error('[pulse] Dev launcher failed:', err);
	process.exit(1);
});
