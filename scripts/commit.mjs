/** @format */

import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const ROOT = process.cwd();
const CHANGESET_DIR = path.join(ROOT, '.changeset');
const WORKSPACE_ROOTS = ['apps', 'packages', 'services', 'clients'];

function run(cmd, args, opts = {}) {
	const res = spawnSync(cmd, args, {
		cwd: ROOT,
		stdio: 'inherit',
		shell: process.platform === 'win32',
		...opts,
	});
	return res.status ?? 0;
}

function discoverWorkspaces() {
	const workspaces = [];
	for (const root of WORKSPACE_ROOTS) {
		const absRoot = path.join(ROOT, root);
		if (!fs.existsSync(absRoot)) continue;
		for (const entry of fs.readdirSync(absRoot, { withFileTypes: true })) {
			if (!entry.isDirectory()) continue;
			const pkgJsonPath = path.join(absRoot, entry.name, 'package.json');
			if (!fs.existsSync(pkgJsonPath)) continue;
			try {
				const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
				if (pkg.name && pkg.version) {
					workspaces.push({
						name: pkg.name,
						relDir: `${root}/${entry.name}`,
						version: pkg.version,
					});
				}
			} catch {
				// ignore malformed package.json
			}
		}
	}
	return workspaces;
}

function detectChangedWorkspaces(workspaces) {
	const changed = new Set();
	try {
		const raw = execSync('git status --porcelain', { cwd: ROOT, stdio: ['pipe', 'pipe', 'ignore'] }).toString();
		for (const line of raw.split(/\r?\n/).filter(Boolean)) {
			const filePath = line.slice(3).trim().replace(/\\/g, '/').replace(/^"|"$/g, '');
			for (const ws of workspaces) {
				if (filePath.startsWith(`${ws.relDir}/`)) {
					changed.add(ws.name);
				}
			}
		}
	} catch {
		// not a git repo yet
	}
	return changed;
}

function stripPrettierHeadersFromChangesets() {
	if (!fs.existsSync(CHANGESET_DIR)) {
		fs.mkdirSync(CHANGESET_DIR, { recursive: true });
	}
	const files = fs.readdirSync(CHANGESET_DIR).filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md');
	for (const file of files) {
		const fp = path.join(CHANGESET_DIR, file);
		const raw = fs.readFileSync(fp, 'utf8');
		if (/^<!--\s*@format\s*-->\s*/.test(raw)) {
			fs.writeFileSync(fp, raw.replace(/^<!--\s*@format\s*-->\s*/, ''), 'utf8');
		}
	}
	return files;
}

function formatBullets(rawVal) {
	return String(rawVal || '')
		.split(';')
		.map((s) => s.trim().replace(/^[-*]\s+/, ''))
		.filter(Boolean)
		.map((s) => `- ${s}`)
		.join('\n');
}

async function main() {
	console.log('[pulse:commit] Formatting repository with Prettier...');
	const fmtStatus = run('pnpm', ['exec', 'prettier', '--write', '.']);
	if (fmtStatus !== 0) {
		console.warn('[pulse:commit] Prettier exited with warnings/errors, continuing...');
	}

	const existingChangesets = stripPrettierHeadersFromChangesets();
	const workspaces = discoverWorkspaces();
	const changed = detectChangedWorkspaces(workspaces);

	if (!process.stdin.isTTY) {
		console.log(`[pulse:commit] Non-interactive shell detected (${existingChangesets.length} changeset(s), ${changed.size} modified workspace(s)).`);
		const statusCode = run('pnpm', ['exec', 'changeset', 'status']);
		process.exit(statusCode);
	}

	const rl = readline.createInterface({ input, output });
	try {
		if (existingChangesets.length > 0) {
			const keep = (await rl.question(`Found ${existingChangesets.length} existing changeset(s) in .changeset/. Keep them? (Y/n): `)).trim().toLowerCase();
			if (keep === '' || keep === 'y' || keep === 'yes') {
				run('pnpm', ['exec', 'changeset', 'status']);
				return;
			}
		}

		console.log('\nWorkspaces:');
		workspaces.forEach((ws, idx) => {
			const tag = changed.has(ws.name) ? ' [modified]' : '';
			console.log(`  ${idx + 1}. ${ws.name} (${ws.relDir} @ v${ws.version})${tag}`);
		});

		const defaultIndexes = workspaces
			.map((ws, idx) => (changed.has(ws.name) ? String(idx + 1) : null))
			.filter(Boolean)
			.join(',');

		const pickRaw = (await rl.question(`\nSelect workspace numbers separated by commas (default: ${defaultIndexes || 'none'}): `)).trim();
		const chosen = (pickRaw || defaultIndexes)
			.split(',')
			.map((n) => Number(n.trim()) - 1)
			.filter((i) => Number.isInteger(i) && i >= 0 && i < workspaces.length);

		if (chosen.length === 0) {
			console.log('[pulse:commit] No workspaces selected. Skipping changeset creation.');
			return;
		}

		for (const idx of chosen) {
			const ws = workspaces[idx];
			const bumpRaw = (await rl.question(`\n[${ws.name}] Bump type (patch/minor/major, default patch): `)).trim().toLowerCase();
			const bumpType = bumpRaw === 'minor' || bumpRaw === 'major' ? bumpRaw : 'patch';

			const title = (await rl.question(`[${ws.name}] Release title (## Title): `)).trim();
			if (!title) continue;

			const shortDesc = (await rl.question(`[${ws.name}] Short description: `)).trim();
			const addedRaw = await rl.question(`[${ws.name}] ### Added (optional, separate with ";"): `);
			const changedRaw = await rl.question(`[${ws.name}] ### Changed (optional, separate with ";"): `);
			const deletedRaw = await rl.question(`[${ws.name}] ### Deleted (optional, separate with ";"): `);

			const sections = [`## ${title}`];
			if (shortDesc) sections.push(shortDesc);
			const addedBullets = formatBullets(addedRaw);
			const changedBullets = formatBullets(changedRaw);
			const deletedBullets = formatBullets(deletedRaw);
			if (addedBullets) sections.push(`### Added\n\n${addedBullets}`);
			if (changedBullets) sections.push(`### Changed\n\n${changedBullets}`);
			if (deletedBullets) sections.push(`### Deleted\n\n${deletedBullets}`);

			const safeSlug = ws.name
				.replace(/^@/, '')
				.replace(/[^a-z0-9-]+/gi, '-')
				.toLowerCase();
			const fileName = `${safeSlug}-${Date.now().toString(36)}.md`;
			const filePath = path.join(CHANGESET_DIR, fileName);
			const fileContent = `---\n'${ws.name}': ${bumpType}\n---\n\n${sections.join('\n\n')}\n`;
			fs.writeFileSync(filePath, fileContent, 'utf8');
			console.log(`✔ Created .changeset/${fileName} for ${ws.name} (${bumpType})`);
		}

		run('pnpm', ['exec', 'changeset', 'status']);
	} finally {
		rl.close();
	}
}

main().catch((err) => {
	console.error('[pulse:commit] Error:', err);
	process.exit(1);
});
