/** @format */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { collectTelemetry, detectCurrentNetworkFingerprint, detectOsInfo, getPrimaryNetworkInfo, type DeviceAgentStatus } from '@xernerx/pulse-device-core';
import { createWolClient, getDefaultPowerPolicy, type DeviceCapabilities, type DeviceType, type NetworkSite, type PowerPolicy, type UserProfile } from '@xernerx/pulse-shared';
import { DEFAULT_CLOUD_API_URL, DEFAULT_RELAY_WS_URL, getConfigFilePath, isEnrolledConfig, type HeadlessConfig } from './config.js';

const execFileAsync = promisify(execFile);

function findRepoRoot(): string | null {
	const startDirs = [path.dirname(fileURLToPath(import.meta.url)), process.cwd()];
	for (const start of startDirs) {
		let dir = path.resolve(start);
		for (let i = 0; i < 8; i += 1) {
			if (fs.existsSync(path.join(dir, '.git'))) return dir;
			const parent = path.dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
	}
	return null;
}

function readHeadlessPackageVersion(): string {
	try {
		const pkgPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../package.json');
		const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
		return raw.version || '0.1.0';
	} catch {
		return '0.1.0';
	}
}

async function checkHeadlessUpdateStatus(): Promise<{
	version: string;
	localCommit: string | null;
	remoteCommit: string | null;
	updateAvailable: boolean;
	canSelfUpdate: boolean;
	repoRoot: string | null;
}> {
	const version = readHeadlessPackageVersion();
	const repoRoot = findRepoRoot();
	let localCommit: string | null = null;
	let remoteCommit: string | null = null;

	if (repoRoot) {
		try {
			const { stdout } = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, timeout: 5000 });
			localCommit = stdout.trim() || null;
		} catch {}
		try {
			const { stdout } = await execFileAsync('git', ['ls-remote', 'origin', 'refs/heads/main'], { cwd: repoRoot, timeout: 8000 });
			const sha = stdout.trim().split(/\s+/)[0];
			if (sha) remoteCommit = sha.slice(0, 7);
		} catch {}
	}

	if (!remoteCommit) {
		try {
			const res = await fetch('https://api.github.com/repos/Xernerx/pulse/commits/main', {
				headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Xernerx-Pulse-Headless' },
			});
			if (res.ok) {
				const json = (await res.json()) as { sha?: string };
				if (json.sha) remoteCommit = json.sha.slice(0, 7);
			}
		} catch {}
	}

	return {
		version,
		localCommit,
		remoteCommit,
		updateAvailable: Boolean(localCommit && remoteCommit && localCommit !== remoteCommit),
		canSelfUpdate: Boolean(repoRoot),
		repoRoot,
	};
}

async function runHeadlessSelfUpdate(repoRoot: string): Promise<{ fromCommit: string | null; toCommit: string | null }> {
	const fromCommit = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, timeout: 5000 })
		.then((r) => r.stdout.trim() || null)
		.catch(() => null);

	await execFileAsync('git', ['fetch', 'origin', 'main'], { cwd: repoRoot, timeout: 60_000 });
	await execFileAsync('git', ['reset', '--hard', 'origin/main'], { cwd: repoRoot, timeout: 30_000 });

	const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
	try {
		await execFileAsync(pnpmBin, ['install', '--frozen-lockfile'], { cwd: repoRoot, timeout: 180_000 });
	} catch {
		await execFileAsync(pnpmBin, ['install'], { cwd: repoRoot, timeout: 180_000 });
	}

	await execFileAsync(pnpmBin, ['--filter', '@xernerx/pulse-shared', 'build'], { cwd: repoRoot, timeout: 120_000 });
	await execFileAsync(pnpmBin, ['--filter', '@xernerx/pulse-device-core', 'build'], { cwd: repoRoot, timeout: 120_000 });
	await execFileAsync(pnpmBin, ['--filter', '@xernerx/pulse-headless', 'build'], { cwd: repoRoot, timeout: 120_000 });

	const toCommit = await execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, timeout: 5000 })
		.then((r) => r.stdout.trim() || null)
		.catch(() => null);

	return { fromCommit, toCommit };
}

export interface HeadlessWebController {
	getConfig: () => HeadlessConfig;
	getAgentStatus: () => DeviceAgentStatus;
	applyConfig: (next: HeadlessConfig) => void;
	resetConfig: () => void;
	reconnect: () => void;
}

interface SetupSession {
	token: string;
	user: UserProfile;
	apiBaseUrl: string;
	relayWsUrl: string;
	expiresAt: number;
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
	const body = JSON.stringify(payload);
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
	});
	res.end(body);
}

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let total = 0;
		req.on('data', (chunk: Buffer) => {
			total += chunk.length;
			if (total > 256_000) {
				reject(new Error('Request body too large'));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => {
			try {
				const raw = Buffer.concat(chunks).toString('utf8');
				resolve((raw ? JSON.parse(raw) : {}) as T);
			} catch {
				reject(new Error('Invalid JSON payload'));
			}
		});
		req.on('error', reject);
	});
}

function sanitizeConfig(config: HeadlessConfig) {
	return {
		apiBaseUrl: config.apiBaseUrl,
		relayWsUrl: config.relayWsUrl,
		userId: config.userId,
		username: config.username,
		deviceId: config.deviceId,
		siteId: config.siteId,
		siteName: config.siteName,
		name: config.name,
		deviceType: config.deviceType,
		capabilities: config.capabilities,
		powerPolicy: config.powerPolicy,
		hasDeviceToken: Boolean(config.deviceToken),
	};
}

function renderHtml(): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Xernerx Pulse — Headless Node Setup</title>
<style>
:root {
	--bg: #fafafa;
	--fg: #ffffff;
	--well: #f1f1f5;
	--text: #111116;
	--muted: #646474;
	--border: rgba(17, 17, 22, 0.12);
	--accent: #7c6bf0;
	--accent-hover: #6c5ce7;
	--accent-soft: rgba(124, 107, 240, 0.12);
	--green: #16a34a;
	--green-soft: rgba(22, 163, 74, 0.14);
	--orange: #ea580c;
	--orange-soft: rgba(234, 88, 12, 0.14);
	--red: #dc2626;
	--red-soft: rgba(220, 38, 38, 0.12);
}
@media (prefers-color-scheme: dark) {
	:root {
		--bg: #09090b;
		--fg: #121218;
		--well: #181822;
		--text: #f4f4f8;
		--muted: #9898aa;
		--border: rgba(255, 255, 255, 0.11);
		--accent: #8b7cf6;
		--accent-hover: #9f92fa;
		--accent-soft: rgba(139, 124, 246, 0.16);
		--green: #22c55e;
		--green-soft: rgba(34, 197, 94, 0.16);
		--orange: #f97316;
		--orange-soft: rgba(249, 115, 22, 0.16);
		--red: #ef4444;
		--red-soft: rgba(239, 68, 68, 0.15);
	}
}
* { box-sizing: border-box; }
body {
	margin: 0;
	min-height: 100vh;
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
	color: var(--text);
	background:
		radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--accent) 22%, var(--bg)) 0%, var(--bg) 60%);
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 28px 16px 48px;
}
.top-bar {
	position: fixed;
	top: 0;
	left: 0;
	right: 0;
	height: 2px;
	background: linear-gradient(90deg, var(--accent), var(--accent-hover));
}
.wrap {
	width: 100%;
	max-width: 660px;
	display: flex;
	flex-direction: column;
	gap: 16px;
}
.header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 4px 2px;
}
.brand {
	display: flex;
	align-items: center;
	gap: 10px;
}
.brand-mark {
	width: 36px;
	height: 36px;
	border-radius: 12px;
	background: var(--accent-soft);
	border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
	display: flex;
	align-items: center;
	justify-content: center;
	color: var(--accent);
	font-weight: 800;
	font-size: 16px;
}
.brand-sub {
	font-size: 10px;
	font-weight: 800;
	letter-spacing: 0.18em;
	text-transform: uppercase;
	color: var(--accent);
}
.brand-title {
	font-size: 18px;
	font-weight: 800;
	letter-spacing: -0.02em;
}
.pill {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	padding: 5px 12px;
	border-radius: 999px;
	font-size: 11px;
	font-weight: 700;
	border: 1px solid var(--border);
	background: var(--fg);
}
.pill.green { color: var(--green); background: var(--green-soft); border-color: color-mix(in srgb, var(--green) 35%, transparent); }
.pill.orange { color: var(--orange); background: var(--orange-soft); border-color: color-mix(in srgb, var(--orange) 35%, transparent); }
.dot { width: 7px; height: 7px; border-radius: 999px; background: currentColor; }
.card {
	background: color-mix(in srgb, var(--fg) 88%, transparent);
	border: 1px solid var(--border);
	border-radius: 22px;
	padding: 20px;
	backdrop-filter: blur(16px);
	box-shadow: 0 12px 36px rgba(0,0,0,0.08);
}
.card h2 { margin: 0 0 4px; font-size: 15px; font-weight: 800; }
.card p.sub { margin: 0 0 14px; font-size: 12px; color: var(--muted); }
.kv {
	border: 1px solid var(--border);
	background: var(--well);
	border-radius: 14px;
	overflow: hidden;
}
.kv-row {
	display: flex;
	justify-content: space-between;
	align-items: center;
	gap: 12px;
	padding: 9px 14px;
	font-size: 12px;
	border-top: 1px solid var(--border);
}
.kv-row:first-child { border-top: 0; }
.kv-k { color: var(--muted); }
.kv-v { font-weight: 700; text-align: right; word-break: break-all; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
label.field {
	display: block;
	margin-bottom: 12px;
}
label.field span {
	display: block;
	font-size: 11px;
	font-weight: 700;
	color: var(--muted);
	margin-bottom: 5px;
}
input[type="text"], input[type="password"], input[type="url"], select {
	width: 100%;
	height: 40px;
	border-radius: 12px;
	border: 1px solid var(--border);
	background: var(--well);
	color: var(--text);
	padding: 0 12px;
	font-size: 13px;
	outline: none;
}
input:focus, select:focus {
	border-color: var(--accent);
	box-shadow: 0 0 0 3px var(--accent-soft);
}
.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.row > .grow { flex: 1; min-width: 180px; }
.toggle-item {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 11px 14px;
	border-radius: 14px;
	border: 1px solid var(--border);
	background: var(--well);
	margin-bottom: 8px;
}
.toggle-title { font-size: 13px; font-weight: 700; }
.toggle-desc { font-size: 11px; color: var(--muted); margin-top: 2px; }
input[type="checkbox"].switch {
	appearance: none;
	width: 42px;
	height: 24px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--muted) 35%, transparent);
	position: relative;
	cursor: pointer;
	flex-shrink: 0;
	transition: background 0.15s;
}
input[type="checkbox"].switch::after {
	content: "";
	position: absolute;
	top: 3px;
	left: 3px;
	width: 18px;
	height: 18px;
	border-radius: 999px;
	background: #fff;
	transition: transform 0.15s;
}
input[type="checkbox"].switch:checked { background: var(--accent); }
input[type="checkbox"].switch:checked::after { transform: translateX(18px); }
button {
	height: 40px;
	border-radius: 999px;
	border: 1px solid transparent;
	padding: 0 18px;
	font-size: 13px;
	font-weight: 700;
	cursor: pointer;
	transition: all 0.15s;
}
button.primary { background: var(--accent); color: #fff; }
button.primary:hover { background: var(--accent-hover); }
button.secondary { background: var(--well); color: var(--text); border-color: var(--border); }
button.secondary:hover { border-color: var(--accent); }
button.danger { background: var(--red-soft); color: var(--red); border-color: color-mix(in srgb, var(--red) 35%, transparent); }
button:disabled { opacity: 0.5; cursor: not-allowed; }
.banner {
	padding: 10px 14px;
	border-radius: 14px;
	font-size: 12px;
	font-weight: 600;
	margin-bottom: 12px;
}
.banner.err { background: var(--red-soft); color: var(--red); border: 1px solid color-mix(in srgb, var(--red) 30%, transparent); }
.banner.ok { background: var(--green-soft); color: var(--green); border: 1px solid color-mix(in srgb, var(--green) 30%, transparent); }
.muted-link {
	background: none;
	border: 0;
	padding: 0;
	height: auto;
	color: var(--muted);
	font-size: 11px;
	font-weight: 600;
	margin-bottom: 10px;
}
.muted-link:hover { color: var(--text); }
.hidden { display: none !important; }
.foot { text-align: center; font-size: 11px; color: var(--muted); margin-top: 4px; }
</style>
</head>
<body>
<div class="top-bar"></div>
<div class="wrap">
	<div class="header">
		<div class="brand">
			<div class="brand-mark">P</div>
			<div>
				<div class="brand-sub">PULSE HEADLESS</div>
				<div class="brand-title">xernerx</div>
			</div>
		</div>
		<div id="statusPill" class="pill orange"><span class="dot"></span><span id="statusText">Loading...</span></div>
	</div>

	<div id="toast" class="banner hidden"></div>

	<!-- System Snapshot -->
	<div class="card">
		<div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
			<div>
				<h2>This Machine</h2>
				<p class="sub" style="margin-bottom:0;">Detected hardware and network identity for this headless node.</p>
			</div>
			<div class="row" style="gap:8px;">
				<button type="button" id="checkUpdateBtn" class="secondary" style="height:34px;padding:0 13px;font-size:12px;">Check Updates</button>
				<button type="button" id="runUpdateBtn" class="primary hidden" style="height:34px;padding:0 14px;font-size:12px;">Update Now</button>
			</div>
		</div>
		<div class="kv">
			<div class="kv-row"><span class="kv-k">Hostname</span><span id="sysHostname" class="kv-v">-</span></div>
			<div class="kv-row"><span class="kv-k">OS</span><span id="sysOs" class="kv-v">-</span></div>
			<div class="kv-row"><span class="kv-k">LAN IP / MAC</span><span id="sysNet" class="kv-v mono">-</span></div>
			<div class="kv-row hidden" id="telemetryRow"><span class="kv-k">Live CPU / RAM</span><span id="sysTelemetry" class="kv-v mono">-</span></div>
			<div class="kv-row"><span class="kv-k">Version</span><span id="sysVersion" class="kv-v mono">-</span></div>
		</div>
	</div>

	<!-- SETUP STEP 1: SIGN IN -->
	<div id="cardLogin" class="card hidden">
		<h2>1. Connect to Xernerx Cloud</h2>
		<p class="sub">Sign in with your Xernerx Pulse account to enroll this machine — no SSH or manual tokens needed.</p>
		<form id="loginForm">
			<label class="field">
				<span>Username</span>
				<input id="loginUser" type="text" autocomplete="username" required placeholder="Dummi" />
			</label>
			<label class="field">
				<span>Password</span>
				<input id="loginPass" type="password" autocomplete="current-password" required placeholder="••••••••" />
			</label>
			<button type="button" id="toggleAdv" class="muted-link">▸ Advanced: custom Cloud / Relay URL</button>
			<div id="advBox" class="hidden">
				<label class="field">
					<span>Cloud API URL</span>
					<input id="advApi" type="url" value="${DEFAULT_CLOUD_API_URL}" />
				</label>
				<label class="field">
					<span>Relay WebSocket URL</span>
					<input id="advRelay" type="url" value="${DEFAULT_RELAY_WS_URL}" />
				</label>
			</div>
			<div class="row" style="justify-content:flex-end;margin-top:8px;">
				<button id="loginBtn" type="submit" class="primary">Sign in &amp; Continue</button>
			</div>
		</form>
	</div>

	<!-- SETUP STEP 2: ENROLL -->
	<div id="cardEnroll" class="card hidden">
		<h2>2. Configure &amp; Enroll Node</h2>
		<p class="sub" id="enrollSub">Choose site, node name, and permissions for this machine.</p>
		<form id="enrollForm">
			<div class="row">
				<label class="field grow">
					<span>Device Name</span>
					<input id="enrollName" type="text" required />
				</label>
				<label class="field grow">
					<span>Device Type</span>
					<select id="enrollType">
						<option value="server">Server (safe preset)</option>
						<option value="workstation">Workstation</option>
						<option value="desktop">Desktop</option>
						<option value="nas">NAS</option>
						<option value="laptop">Laptop</option>
						<option value="other">Other</option>
					</select>
				</label>
			</div>

			<label class="field">
				<span>Network (Site)</span>
				<div class="row">
					<select id="enrollSite" class="grow"></select>
					<button type="button" id="newSiteBtn" class="secondary">+ New Site</button>
				</div>
			</label>
			<div id="newSiteBox" class="row hidden" style="margin-bottom:12px;">
				<input id="newSiteName" type="text" class="grow" placeholder="e.g. Home LAN" />
				<button type="button" id="createSiteBtn" class="primary">Create</button>
			</div>

			<div class="toggle-item">
				<div>
					<div class="toggle-title">LAN WOL-Bridge &amp; Scanner</div>
					<div class="toggle-desc">Wake &amp; scan other devices on this local network via Cloud</div>
				</div>
				<input id="capBridge" type="checkbox" class="switch" checked />
			</div>

			<div class="toggle-item">
				<div>
					<div class="toggle-title">Remote Power Control</div>
					<div class="toggle-desc">Allow remote power commands from your Xernerx Pulse account</div>
				</div>
				<input id="capPower" type="checkbox" class="switch" />
			</div>

			<div id="enrollPowerPolicy" class="hidden" style="padding-left:12px;">
				<div class="toggle-item">
					<div><div class="toggle-title">Allow Sleep</div><div class="toggle-desc">Off by default for servers</div></div>
					<input id="polSleep" type="checkbox" class="switch" />
				</div>
				<div class="toggle-item">
					<div><div class="toggle-title">Allow Restart</div><div class="toggle-desc">Permit remote reboot</div></div>
					<input id="polRestart" type="checkbox" class="switch" checked />
				</div>
				<div class="toggle-item">
					<div><div class="toggle-title">Allow Shutdown</div><div class="toggle-desc">Off by default for servers</div></div>
					<input id="polShutdown" type="checkbox" class="switch" />
				</div>
			</div>

			<div class="row" style="justify-content:space-between;margin-top:14px;">
				<button type="button" id="backLoginBtn" class="secondary">Back</button>
				<button id="enrollBtn" type="submit" class="primary">Enroll &amp; Connect</button>
			</div>
		</form>
	</div>

	<!-- ENROLLED STATUS & LIVE SETTINGS -->
	<div id="cardEnrolled" class="card hidden">
		<h2>Connected Node</h2>
		<p class="sub">This headless node is enrolled and linked to Xernerx Pulse.</p>
		<div class="kv" style="margin-bottom:14px;">
			<div class="kv-row"><span class="kv-k">Node Name</span><span id="enName" class="kv-v">-</span></div>
			<div class="kv-row"><span class="kv-k">Account / Site</span><span id="enAccount" class="kv-v">-</span></div>
			<div class="kv-row"><span class="kv-k">Relay URL</span><span id="enRelay" class="kv-v mono">-</span></div>
			<div class="kv-row"><span class="kv-k">Device ID</span><span id="enDeviceId" class="kv-v mono">-</span></div>
		</div>

		<div class="toggle-item">
			<div><div class="toggle-title">LAN WOL-Bridge &amp; Scanner</div><div class="toggle-desc">Relay wake &amp; scan requests on this LAN</div></div>
			<input id="setBridge" type="checkbox" class="switch" />
		</div>
		<div class="toggle-item">
			<div><div class="toggle-title">Remote Power Control</div><div class="toggle-desc">Allow remote sleep, restart, or shutdown</div></div>
			<input id="setPower" type="checkbox" class="switch" />
		</div>
		<div id="setPolicyBox" style="padding-left:12px;">
			<div class="toggle-item">
				<div><div class="toggle-title">Allow Sleep</div></div>
				<input id="setSleep" type="checkbox" class="switch" />
			</div>
			<div class="toggle-item">
				<div><div class="toggle-title">Allow Restart</div></div>
				<input id="setRestart" type="checkbox" class="switch" />
			</div>
			<div class="toggle-item">
				<div><div class="toggle-title">Allow Shutdown</div></div>
				<input id="setShutdown" type="checkbox" class="switch" />
			</div>
		</div>

		<div class="row" style="justify-content:space-between;margin-top:14px;">
			<div class="row">
				<button type="button" id="saveSettingsBtn" class="primary">Save Permissions</button>
				<button type="button" id="reconnectBtn" class="secondary">Reconnect</button>
			</div>
			<button type="button" id="resetBtn" class="danger">Unlink Node</button>
		</div>
	</div>

	<div class="foot">Config file: <span id="configPath" class="mono">-</span></div>
</div>

<script>
const $ = (id) => document.getElementById(id);
let state = null;
let setupUser = null;

function showToast(type, text) {
	const el = $('toast');
	el.className = 'banner ' + (type === 'ok' ? 'ok' : 'err');
	el.textContent = text;
	el.classList.remove('hidden');
	setTimeout(() => { if (el.textContent === text) el.classList.add('hidden'); }, 5000);
}

async function api(url, opts = {}) {
	const res = await fetch(url, {
		headers: { 'Content-Type': 'application/json' },
		...opts,
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.error || ('Request failed (' + res.status + ')'));
	return data;
}

function updateStatusView() {
	if (!state) return;
	$('sysHostname').textContent = state.system.hostname || '-';
	$('sysOs').textContent = state.system.osVersion || state.system.os || '-';
	$('sysNet').textContent = (state.system.lanIp || '-') + '  •  ' + (state.system.macAddress || '-');
	$('configPath').textContent = state.configPath || '-';

	if (state.telemetry) {
		$('telemetryRow').classList.remove('hidden');
		const usedG = (state.telemetry.ramUsedMb / 1024).toFixed(1);
		const totG = (state.telemetry.ramTotalMb / 1024).toFixed(0);
		$('sysTelemetry').textContent = 'CPU ' + state.telemetry.cpuPercent + '%  •  RAM ' + state.telemetry.ramPercent + '% (' + usedG + '/' + totG + ' GB)';
	}

	const pill = $('statusPill');
	const text = $('statusText');
	if (!state.enrolled) {
		pill.className = 'pill orange';
		text.textContent = 'Setup Required';
		$('cardEnrolled').classList.add('hidden');
		if (setupUser) {
			$('cardLogin').classList.add('hidden');
			$('cardEnroll').classList.remove('hidden');
		} else {
			$('cardLogin').classList.remove('hidden');
			$('cardEnroll').classList.add('hidden');
		}
		$('advApi').value = state.config.apiBaseUrl || '${DEFAULT_CLOUD_API_URL}';
		$('advRelay').value = state.config.relayWsUrl || '${DEFAULT_RELAY_WS_URL}';
		if (!$('enrollName').value) $('enrollName').value = state.config.name || state.system.hostname || 'pulse-node';
		$('enrollType').value = state.config.deviceType || 'server';
	} else {
		const connected = Boolean(state.agentStatus && state.agentStatus.connected);
		pill.className = connected ? 'pill green' : 'pill orange';
		text.textContent = connected ? 'Relay Connected' : 'Connecting...';
		$('cardLogin').classList.add('hidden');
		$('cardEnroll').classList.add('hidden');
		$('cardEnrolled').classList.remove('hidden');
		$('enName').textContent = state.config.name + ' (' + state.config.deviceType + ')';
		$('enAccount').textContent = (state.config.username || state.config.userId || '-') + '  •  ' + (state.config.siteName || state.config.siteId || '-');
		$('enRelay').textContent = state.config.relayWsUrl;
		$('enDeviceId').textContent = state.config.deviceId || '-';
		$('setBridge').checked = Boolean(state.config.capabilities.wolBridge);
		$('setPower').checked = Boolean(state.config.capabilities.remotePower);
		$('setSleep').checked = Boolean(state.config.powerPolicy.allowSleep);
		$('setRestart').checked = Boolean(state.config.powerPolicy.allowRestart);
		$('setShutdown').checked = Boolean(state.config.powerPolicy.allowShutdown);
		$('setPolicyBox').classList.toggle('hidden', !$('setPower').checked);
	}
}

async function loadStatus() {
	try {
		state = await api('/api/status');
		updateStatusView();
	} catch (err) {
		showToast('err', err.message);
	}
}

$('toggleAdv').addEventListener('click', () => {
	$('advBox').classList.toggle('hidden');
});

$('capPower').addEventListener('change', () => {
	$('enrollPowerPolicy').classList.toggle('hidden', !$('capPower').checked);
});

$('setPower').addEventListener('change', () => {
	$('setPolicyBox').classList.toggle('hidden', !$('setPower').checked);
});

$('enrollType').addEventListener('change', () => {
	const isServer = $('enrollType').value === 'server' || $('enrollType').value === 'nas';
	$('polSleep').checked = !isServer;
	$('polRestart').checked = true;
	$('polShutdown').checked = !isServer;
});

function populateSites(sites) {
	const sel = $('enrollSite');
	sel.innerHTML = '';
	for (const s of sites) {
		const opt = document.createElement('option');
		opt.value = s.id;
		opt.textContent = s.name;
		sel.appendChild(opt);
	}
}

$('loginForm').addEventListener('submit', async (e) => {
	e.preventDefault();
	const btn = $('loginBtn');
	btn.disabled = true;
	btn.textContent = 'Signing in...';
	try {
		const res = await api('/api/setup/login', {
			method: 'POST',
			body: JSON.stringify({
				username: $('loginUser').value.trim(),
				password: $('loginPass').value,
				apiBaseUrl: $('advApi').value.trim(),
				relayWsUrl: $('advRelay').value.trim(),
			}),
		});
		setupUser = res.user;
		populateSites(res.sites || []);
		$('enrollSub').textContent = 'Signed in as ' + (res.user.displayName || res.user.username) + '. Pick a network site and permissions.';
		$('newSiteBox').classList.toggle('hidden', (res.sites || []).length > 0);
		updateStatusView();
	} catch (err) {
		showToast('err', err.message);
	} finally {
		btn.disabled = false;
		btn.textContent = 'Sign in & Continue';
	}
});

$('newSiteBtn').addEventListener('click', () => {
	$('newSiteBox').classList.toggle('hidden');
	$('newSiteName').focus();
});

$('createSiteBtn').addEventListener('click', async () => {
	const name = $('newSiteName').value.trim();
	if (!name) return;
	try {
		const res = await api('/api/setup/sites', {
			method: 'POST',
			body: JSON.stringify({ name }),
		});
		const opt = document.createElement('option');
		opt.value = res.site.id;
		opt.textContent = res.site.name;
		$('enrollSite').appendChild(opt);
		$('enrollSite').value = res.site.id;
		$('newSiteName').value = '';
		$('newSiteBox').classList.add('hidden');
		showToast('ok', 'Site "' + res.site.name + '" created');
	} catch (err) {
		showToast('err', err.message);
	}
});

$('backLoginBtn').addEventListener('click', () => {
	setupUser = null;
	updateStatusView();
});

$('enrollForm').addEventListener('submit', async (e) => {
	e.preventDefault();
	const siteSel = $('enrollSite');
	if (!siteSel.value) {
		showToast('err', 'Create or select a Network (Site) first.');
		return;
	}
	const btn = $('enrollBtn');
	btn.disabled = true;
	btn.textContent = 'Enrolling...';
	try {
		await api('/api/setup/enroll', {
			method: 'POST',
			body: JSON.stringify({
				siteId: siteSel.value,
				siteName: siteSel.options[siteSel.selectedIndex]?.textContent || '',
				name: $('enrollName').value.trim(),
				deviceType: $('enrollType').value,
				capabilities: {
					wolBridge: $('capBridge').checked,
					lanScanner: $('capBridge').checked,
					remotePower: $('capPower').checked,
					autostart: true,
					wolConfigured: true,
				},
				powerPolicy: {
					allowSleep: $('polSleep').checked,
					allowRestart: $('polRestart').checked,
					allowShutdown: $('polShutdown').checked,
				},
			}),
		});
		setupUser = null;
		showToast('ok', 'Node enrolled & connected to Xernerx Pulse!');
		await loadStatus();
	} catch (err) {
		showToast('err', err.message);
	} finally {
		btn.disabled = false;
		btn.textContent = 'Enroll & Connect';
	}
});

$('saveSettingsBtn').addEventListener('click', async () => {
	try {
		await api('/api/settings', {
			method: 'PATCH',
			body: JSON.stringify({
				capabilities: {
					wolBridge: $('setBridge').checked,
					lanScanner: $('setBridge').checked,
					remotePower: $('setPower').checked,
					autostart: true,
					wolConfigured: true,
				},
				powerPolicy: {
					allowSleep: $('setSleep').checked,
					allowRestart: $('setRestart').checked,
					allowShutdown: $('setShutdown').checked,
				},
			}),
		});
		showToast('ok', 'Permissions saved & applied.');
		await loadStatus();
	} catch (err) {
		showToast('err', err.message);
	}
});

$('reconnectBtn').addEventListener('click', async () => {
	try {
		await api('/api/reconnect', { method: 'POST' });
		showToast('ok', 'Reconnecting to Relay...');
		setTimeout(loadStatus, 1000);
	} catch (err) {
		showToast('err', err.message);
	}
});

$('resetBtn').addEventListener('click', async () => {
	if (!confirm('Unlink this headless node from Xernerx Pulse?')) return;
	try {
		await api('/api/reset', { method: 'POST' });
		showToast('ok', 'Node unlinked. Ready for fresh setup.');
		await loadStatus();
	} catch (err) {
		showToast('err', err.message);
	}
});

let updateInfo = null;
async function checkForUpdates(verbose = false) {
	const checkBtn = $('checkUpdateBtn');
	const runBtn = $('runUpdateBtn');
	if (verbose) {
		checkBtn.disabled = true;
		checkBtn.textContent = 'Checking...';
	}
	try {
		updateInfo = await api('/api/update/check');
		const localLabel = 'v' + (updateInfo.version || '0.1.0') + (updateInfo.localCommit ? ' (' + updateInfo.localCommit + ')' : '');
		if (updateInfo.updateAvailable) {
			$('sysVersion').textContent = localLabel + ' → ' + updateInfo.remoteCommit + ' available';
			runBtn.classList.remove('hidden');
			runBtn.textContent = 'Update (' + updateInfo.remoteCommit + ')';
			if (verbose) showToast('ok', 'Update available (' + updateInfo.remoteCommit + ')!');
		} else {
			$('sysVersion').textContent = localLabel + ' • Up to date';
			runBtn.classList.add('hidden');
			if (verbose) showToast('ok', 'Already running the latest version (' + localLabel + ').');
		}
	} catch (err) {
		if (verbose) showToast('err', err.message);
	} finally {
		checkBtn.disabled = false;
		checkBtn.textContent = 'Check Updates';
	}
}

$('checkUpdateBtn').addEventListener('click', () => {
	void checkForUpdates(true);
});

$('runUpdateBtn').addEventListener('click', async () => {
	const btn = $('runUpdateBtn');
	const checkBtn = $('checkUpdateBtn');
	btn.disabled = true;
	checkBtn.disabled = true;
	btn.textContent = 'Updating...';
	showToast('ok', 'Pulling latest code & rebuilding headless node...');
	try {
		const res = await api('/api/update', { method: 'POST' });
		showToast('ok', 'Updated to ' + (res.toCommit || 'latest') + '! Restarting node...');
		btn.textContent = 'Restarting...';
		const waitReload = setInterval(async () => {
			try {
				const ping = await fetch('/api/status');
				if (ping.ok) {
					clearInterval(waitReload);
					window.location.reload();
				}
			} catch {}
		}, 2000);
	} catch (err) {
		showToast('err', err.message);
		btn.disabled = false;
		checkBtn.disabled = false;
		btn.textContent = 'Update Now';
	}
});

loadStatus();
checkForUpdates(false);
setInterval(() => { if (state && state.enrolled) loadStatus(); }, 5000);
</script>
</body>
</html>`;
}

export function startHeadlessWebUi(controller: HeadlessWebController, options: { host: string; port: number }): Promise<http.Server> {
	let setupSession: SetupSession | null = null;
	const html = renderHtml();

	const getActiveSetupSession = (): SetupSession | null => {
		if (!setupSession) return null;
		if (Date.now() > setupSession.expiresAt) {
			setupSession = null;
			return null;
		}
		return setupSession;
	};

	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

		try {
			if (req.method === 'GET' && url.pathname === '/') {
				res.writeHead(200, {
					'Content-Type': 'text/html; charset=utf-8',
					'Cache-Control': 'no-store',
				});
				res.end(html);
				return;
			}

			if (req.method === 'GET' && url.pathname === '/api/status') {
				const config = controller.getConfig();
				const osInfo = detectOsInfo();
				const netInfo = getPrimaryNetworkInfo();
				const telemetry = await collectTelemetry().catch(() => null);
				sendJson(res, 200, {
					enrolled: isEnrolledConfig(config),
					config: sanitizeConfig(config),
					configPath: getConfigFilePath(),
					agentStatus: controller.getAgentStatus(),
					system: {
						hostname: osInfo.hostname,
						os: osInfo.os,
						osVersion: osInfo.osVersion,
						suggestedDeviceType: osInfo.suggestedDeviceType,
						lanIp: netInfo?.lanIp,
						macAddress: netInfo?.macAddress,
						broadcastIp: netInfo?.broadcastIp,
					},
					telemetry,
				});
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/setup/login') {
				const body = await readJsonBody<{ username?: string; password?: string; apiBaseUrl?: string; relayWsUrl?: string }>(req);
				if (!body.username || !body.password) {
					sendJson(res, 400, { error: 'Username and password are required' });
					return;
				}
				const apiBaseUrl = (body.apiBaseUrl || controller.getConfig().apiBaseUrl || DEFAULT_CLOUD_API_URL).replace(/\/+$/, '');
				const relayWsUrl = (body.relayWsUrl || controller.getConfig().relayWsUrl || DEFAULT_RELAY_WS_URL).trim();

				const client = createWolClient({ apiBaseUrl, relayWsUrl });
				const auth = await client.login({ username: body.username.trim(), password: body.password });
				client.setToken(auth.token);
				const { sites } = await client.listSites();

				setupSession = {
					token: auth.token,
					user: auth.user,
					apiBaseUrl,
					relayWsUrl,
					expiresAt: Date.now() + 15 * 60_000,
				};

				sendJson(res, 200, { user: auth.user, sites });
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/setup/sites') {
				const session = getActiveSetupSession();
				if (!session) {
					sendJson(res, 401, { error: 'Setup session expired. Please sign in again.' });
					return;
				}
				const body = await readJsonBody<{ name?: string }>(req);
				if (!body.name?.trim()) {
					sendJson(res, 400, { error: 'Site name is required' });
					return;
				}
				const netInfo = getPrimaryNetworkInfo();
				const client = createWolClient({ apiBaseUrl: session.apiBaseUrl, relayWsUrl: session.relayWsUrl, token: session.token });
				const created: { site: NetworkSite } = await client.createSite({
					name: body.name.trim(),
					broadcastIp: netInfo?.broadcastIp,
				});
				sendJson(res, 201, created);
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/setup/enroll') {
				const session = getActiveSetupSession();
				if (!session) {
					sendJson(res, 401, { error: 'Setup session expired. Please sign in again.' });
					return;
				}
				const body = await readJsonBody<{
					siteId?: string;
					siteName?: string;
					name?: string;
					deviceType?: DeviceType;
					capabilities?: Partial<DeviceCapabilities>;
					powerPolicy?: Partial<PowerPolicy>;
				}>(req);

				if (!body.siteId) {
					sendJson(res, 400, { error: 'siteId is required' });
					return;
				}

				const osInfo = detectOsInfo();
				const netInfo = getPrimaryNetworkInfo();
				if (!netInfo?.macAddress) {
					sendJson(res, 400, { error: 'Could not detect a primary network MAC address on this machine' });
					return;
				}

				const deviceType: DeviceType = body.deviceType || 'server';
				const defaultPolicy = getDefaultPowerPolicy(deviceType);
				const capabilities: DeviceCapabilities = {
					wolBridge: body.capabilities?.wolBridge ?? true,
					lanScanner: body.capabilities?.lanScanner ?? body.capabilities?.wolBridge ?? true,
					remotePower: body.capabilities?.remotePower ?? false,
					autostart: true,
					wolConfigured: true,
				};
				const powerPolicy: PowerPolicy = {
					allowSleep: body.powerPolicy?.allowSleep ?? defaultPolicy.allowSleep,
					allowRestart: body.powerPolicy?.allowRestart ?? defaultPolicy.allowRestart,
					allowShutdown: body.powerPolicy?.allowShutdown ?? defaultPolicy.allowShutdown,
				};

				const networkFingerprint = await detectCurrentNetworkFingerprint(true).catch(() => undefined);
				const client = createWolClient({ apiBaseUrl: session.apiBaseUrl, relayWsUrl: session.relayWsUrl, token: session.token });
				const enrolled = await client.enrollDevice({
					siteId: body.siteId,
					name: (body.name || osInfo.hostname).trim(),
					hostname: osInfo.hostname,
					deviceType,
					os: osInfo.os,
					osVersion: osInfo.osVersion,
					macAddress: netInfo.macAddress,
					lanIp: netInfo.lanIp,
					broadcastIp: netInfo.broadcastIp,
					sshPort: 22,
					rdpPort: 3389,
					capabilities,
					powerPolicy,
					networkFingerprint,
				});

				const nextConfig: HeadlessConfig = {
					apiBaseUrl: session.apiBaseUrl,
					relayWsUrl: enrolled.relayUrl || session.relayWsUrl,
					userId: session.user.id,
					username: session.user.displayName || session.user.username,
					deviceId: enrolled.device.id,
					siteId: enrolled.device.siteId,
					siteName: body.siteName || undefined,
					deviceToken: enrolled.deviceToken,
					name: enrolled.device.name,
					deviceType: enrolled.device.deviceType,
					capabilities,
					powerPolicy,
				};

				setupSession = null;
				controller.applyConfig(nextConfig);
				sendJson(res, 200, { ok: true, config: sanitizeConfig(nextConfig) });
				return;
			}

			if (req.method === 'PATCH' && url.pathname === '/api/settings') {
				const current = controller.getConfig();
				if (!isEnrolledConfig(current)) {
					sendJson(res, 400, { error: 'Node is not enrolled yet' });
					return;
				}
				const body = await readJsonBody<{ capabilities?: Partial<DeviceCapabilities>; powerPolicy?: Partial<PowerPolicy> }>(req);
				const next: HeadlessConfig = {
					...current,
					capabilities: {
						...current.capabilities,
						...(body.capabilities || {}),
					},
					powerPolicy: {
						...current.powerPolicy,
						...(body.powerPolicy || {}),
					},
				};
				controller.applyConfig(next);
				sendJson(res, 200, { ok: true, config: sanitizeConfig(next) });
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/reconnect') {
				controller.reconnect();
				sendJson(res, 200, { ok: true });
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/reset') {
				setupSession = null;
				controller.resetConfig();
				sendJson(res, 200, { ok: true });
				return;
			}

			if (req.method === 'GET' && url.pathname === '/api/update/check') {
				const status = await checkHeadlessUpdateStatus();
				sendJson(res, 200, status);
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/update') {
				const repoRoot = findRepoRoot();
				if (!repoRoot) {
					sendJson(res, 400, { error: 'Self-update requires a git checkout of Xernerx Pulse.' });
					return;
				}
				const result = await runHeadlessSelfUpdate(repoRoot);
				sendJson(res, 200, { ok: true, restarting: true, ...result });
				// Give HTTP response time to flush, then restart cleanly (systemd respawns or detached re-exec)
				setTimeout(() => {
					const underSystemd = Boolean(process.env.INVOCATION_ID || process.env.JOURNAL_STREAM);
					if (!underSystemd) {
						try {
							spawn(process.execPath, process.argv.slice(1), {
								cwd: process.cwd(),
								detached: true,
								stdio: 'ignore',
							}).unref();
						} catch {}
					}
					process.exit(0);
				}, 700);
				return;
			}

			sendJson(res, 404, { error: 'Not found' });
		} catch (err) {
			sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' });
		}
	});

	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(options.port, options.host, () => {
			resolve(server);
		});
	});
}
