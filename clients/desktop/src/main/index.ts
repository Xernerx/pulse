import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import nodeNet from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, protocol, safeStorage, shell, Tray } from 'electron';

const execFileAsync = promisify(execFile);
import {
	configureWindowsWol,
	createDeviceAgent,
	detectCurrentNetworkFingerprint,
	detectOsInfo,
	getPrimaryNetworkInfo,
	getWindowsAutostartConfig,
	getWindowsWolStatus,
	pingTargets,
	pollConsoles,
	scanLocalNetwork,
	sendMagicPacket,
	sendPs3WebmanPower,
	setWindowsAutostart,
	wakePlayStation,
	type ConsolePollResult,
	type DeviceAgent,
	type DeviceAgentStatus,
	type PingTarget,
} from '@xernerx/pulse-device-core';
import { createRelayServer } from '@xernerx/pulse-relay-core';
import type { ConsolePlatform, DeviceCapabilities, DeviceType, PowerAction, PowerPolicy, PulseLocalePreference } from '@xernerx/pulse-shared';
import { disableBootAgentConfig, getBootServiceStatus, readBootAgentLiveStatus, setWindowsBootService, syncBootAgentConfig } from './boot-service';

protocol.registerSchemesAsPrivileged([
	{
		scheme: 'app',
		privileges: {
			standard: true,
			secure: true,
			supportFetchAPI: true,
			corsEnabled: true,
		},
	},
]);

export interface DesktopPersistedState {
	apiBaseUrl: string;
	relayWsUrl: string;
	authToken?: string;
	userId?: string;
	username?: string;
	deviceId?: string;
	deviceToken?: string;
	siteId?: string;
	deviceName?: string;
	deviceType?: DeviceType;
	capabilities?: DeviceCapabilities;
	powerPolicy?: PowerPolicy;
	wizardCompleted?: boolean;
	localServerEnabled?: boolean;
	startHidden?: boolean;
	autoSiteSwitch?: boolean;
	roaming?: boolean;
	locale?: PulseLocalePreference;
	actionButtons?: {
		ssh: boolean;
		vscode: boolean;
		rdp: boolean;
	};
}

const DEFAULT_STATE: DesktopPersistedState = {
	apiBaseUrl: process.env.NEXT_PUBLIC_CLOUD_API_URL || 'https://pulse.xernerx.com',
	relayWsUrl: process.env.NEXT_PUBLIC_RELAY_WS_URL || 'wss://relay.pulse.xernerx.com',
	wizardCompleted: false,
	localServerEnabled: false,
	startHidden: true,
	locale: 'auto',
	actionButtons: {
		ssh: false,
		vscode: false,
		rdp: false,
	},
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let activeAgent: DeviceAgent | null = null;
let bootStatusPollTimer: ReturnType<typeof setInterval> | null = null;
let agentStatus: DeviceAgentStatus = {
	connected: false,
	relayWsUrl: DEFAULT_STATE.relayWsUrl,
};
let localRelayServer: Awaited<ReturnType<typeof createRelayServer>> | null = null;
let cachedWolStatus: Awaited<ReturnType<typeof getWindowsWolStatus>> | null = null;
let wolStatusPromise: Promise<Awaited<ReturnType<typeof getWindowsWolStatus>>> | null = null;
let cachedWallpaper: { filePath: string; mtimeMs: number; size: number; dataUrl: string } | null = null;
const activeCloudflaredTunnels = new Map<string, { proc: ChildProcess; port: number; hostname: string }>();

async function findCloudflaredBinary(): Promise<string | null> {
	const candidates =
		process.platform === 'win32'
			? [
					'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
					'C:\\Program Files\\cloudflared\\cloudflared.exe',
					path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
					path.join(process.env.USERPROFILE || '', 'scoop', 'shims', 'cloudflared.exe'),
				]
			: ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];

	for (const candidate of candidates) {
		if (candidate && fs.existsSync(candidate)) {
			return candidate;
		}
	}

	try {
		const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
		const { stdout } = await execFileAsync(cmd, ['cloudflared'], { timeout: 2500, windowsHide: true });
		const found = stdout
			.split(/\r?\n/)
			.map((line) => line.trim())
			.find((line) => Boolean(line) && fs.existsSync(line));
		return found || null;
	} catch {
		return null;
	}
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

async function ensureCloudflaredRdpTunnel(hostname: string): Promise<{ ok: boolean; port?: number; missingCloudflared?: boolean; error?: string }> {
	const normalizedHost = hostname
		.trim()
		.replace(/^(https?|rdp):\/\//i, '')
		.replace(/\/.*$/, '');
	if (!normalizedHost) {
		return { ok: false, error: 'Missing Cloudflare Access hostname' };
	}

	const existing = activeCloudflaredTunnels.get(normalizedHost);
	if (existing && existing.proc.exitCode === null && !existing.proc.killed) {
		if (await probeLocalTcpPort(existing.port, 500)) {
			return { ok: true, port: existing.port };
		}
		try {
			existing.proc.kill();
		} catch {}
		activeCloudflaredTunnels.delete(normalizedHost);
	}

	const bin = await findCloudflaredBinary();
	if (!bin) {
		return {
			ok: false,
			missingCloudflared: true,
			error: 'cloudflared is not installed (install via: winget install Cloudflare.cloudflared)',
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
		const cur = activeCloudflaredTunnels.get(normalizedHost);
		if (cur?.proc === proc) {
			activeCloudflaredTunnels.delete(normalizedHost);
		}
	});

	activeCloudflaredTunnels.set(normalizedHost, { proc, port, hostname: normalizedHost });

	const deadline = Date.now() + 8000;
	while (Date.now() < deadline) {
		if (proc.exitCode !== null) {
			activeCloudflaredTunnels.delete(normalizedHost);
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
	activeCloudflaredTunnels.delete(normalizedHost);
	return {
		ok: false,
		error: stderrTail.trim() || 'Timed out waiting for cloudflared RDP tunnel to listen',
	};
}

function stopAllCloudflaredTunnels() {
	for (const entry of activeCloudflaredTunnels.values()) {
		try {
			entry.proc.kill();
		} catch {}
	}
	activeCloudflaredTunnels.clear();
}

async function resolveDesktopWallpaperCandidates(): Promise<string[]> {
	const candidates: string[] = [];
	if (process.platform === 'win32') {
		try {
			const { stdout } = await execFileAsync('reg.exe', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper'], {
				timeout: 2500,
				windowsHide: true,
			});
			const match = stdout.match(/WallPaper\s+REG_\w+\s+(.+)/i);
			if (match?.[1]?.trim()) {
				candidates.push(match[1].trim());
			}
		} catch {}
		if (process.env.APPDATA) {
			candidates.push(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper'));
		}
		return candidates.filter((c) => Boolean(c) && fs.existsSync(c));
	}

	if (process.platform === 'darwin') {
		try {
			const { stdout } = await execFileAsync('osascript', ['-e', 'tell application "System Events" to get picture of current desktop'], { timeout: 2500 });
			const p = stdout.trim();
			if (p && fs.existsSync(p)) candidates.push(p);
		} catch {}
		return candidates;
	}

	for (const key of ['picture-uri-dark', 'picture-uri']) {
		try {
			const { stdout } = await execFileAsync('gsettings', ['get', 'org.gnome.desktop.background', key], { timeout: 2000 });
			const raw = stdout.trim().replace(/^['"]|['"]$/g, '');
			if (!raw) continue;
			const decoded = raw.startsWith('file://') ? decodeURIComponent(raw.slice(7)) : raw;
			if (decoded && fs.existsSync(decoded)) candidates.push(decoded);
		} catch {}
	}
	return candidates;
}

async function captureDesktopWallpaperDataUrl(): Promise<string | null> {
	const candidates = await resolveDesktopWallpaperCandidates();
	for (const filePath of candidates) {
		try {
			const stat = fs.statSync(filePath);
			if (cachedWallpaper && cachedWallpaper.filePath === filePath && cachedWallpaper.mtimeMs === stat.mtimeMs && cachedWallpaper.size === stat.size) {
				return cachedWallpaper.dataUrl;
			}
			const buf = fs.readFileSync(filePath);
			const img = nativeImage.createFromBuffer(buf);
			if (img.isEmpty()) continue;

			let jpg = img.resize({ width: 520, quality: 'good' }).toJPEG(72);
			if (jpg.length > 105_000) {
				jpg = img.resize({ width: 420, quality: 'good' }).toJPEG(58);
			}
			const dataUrl = `data:image/jpeg;base64,${jpg.toString('base64')}`;
			if (dataUrl.length > 155_000) continue;
			cachedWallpaper = { filePath, mtimeMs: stat.mtimeMs, size: stat.size, dataUrl };
			return dataUrl;
		} catch {
			continue;
		}
	}
	return null;
}

function refreshWolStatusInBackground(): Promise<Awaited<ReturnType<typeof getWindowsWolStatus>>> {
	if (!wolStatusPromise) {
		wolStatusPromise = getWindowsWolStatus()
			.then((status) => {
				cachedWolStatus = status;
				return status;
			})
			.finally(() => {
				wolStatusPromise = null;
			});
	}
	return wolStatusPromise;
}

function getStateFilePath(): string {
	return path.join(app.getPath('userData'), 'xernerx-pulse-state.json');
}

function encryptSecret(value?: string): string | undefined {
	if (!value) return undefined;
	if (safeStorage.isEncryptionAvailable()) {
		return `enc:${safeStorage.encryptString(value).toString('base64')}`;
	}
	return `raw:${value}`;
}

function decryptSecret(value?: string): string | undefined {
	if (!value) return undefined;
	if (value.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
		try {
			return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
		} catch {
			return undefined;
		}
	}
	if (value.startsWith('raw:')) {
		return value.slice(4);
	}
	return value;
}

function loadState(): DesktopPersistedState {
	const filePath = getStateFilePath();
	if (!fs.existsSync(filePath)) return { ...DEFAULT_STATE };

	try {
		const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as DesktopPersistedState;
		const authToken = decryptSecret(raw.authToken);
		const isStaleDevApi = !authToken && raw.apiBaseUrl === 'http://localhost:4000';
		const isStaleDevRelay = !authToken && raw.relayWsUrl === 'ws://localhost:5000';
		return {
			...DEFAULT_STATE,
			...raw,
			apiBaseUrl: isStaleDevApi ? DEFAULT_STATE.apiBaseUrl : raw.apiBaseUrl || DEFAULT_STATE.apiBaseUrl,
			relayWsUrl: isStaleDevRelay ? DEFAULT_STATE.relayWsUrl : raw.relayWsUrl || DEFAULT_STATE.relayWsUrl,
			authToken,
			deviceToken: decryptSecret(raw.deviceToken),
		};
	} catch {
		return { ...DEFAULT_STATE };
	}
}

function saveState(partial: Partial<DesktopPersistedState>): DesktopPersistedState {
	const current = loadState();
	const merged: DesktopPersistedState = { ...current, ...partial };
	const toDisk: DesktopPersistedState = {
		...merged,
		authToken: encryptSecret(merged.authToken),
		deviceToken: encryptSecret(merged.deviceToken),
	};
	fs.mkdirSync(path.dirname(getStateFilePath()), { recursive: true });
	fs.writeFileSync(getStateFilePath(), JSON.stringify(toDisk, null, 2), 'utf8');
	return merged;
}

function createTrayIcon(): Electron.NativeImage {
	const brandPng = path.resolve(__dirname, '../public/brand/icon.png');
	if (fs.existsSync(brandPng)) {
		return nativeImage.createFromPath(brandPng).resize({ width: 32, height: 32 });
	}
	const svg =
		'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
		'<rect width="32" height="32" rx="8" fill="#09090b"/>' +
		'<path d="M10 8 A10 10 0 1 0 22 8" fill="none" stroke="#8b7cf6" stroke-width="2.5" stroke-linecap="round"/>' +
		'<line x1="16" y1="5" x2="16" y2="12" stroke="#8b7cf6" stroke-width="2.5" stroke-linecap="round"/>' +
		'</svg>';
	return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

function stopBootStatusMirror() {
	if (bootStatusPollTimer) {
		clearInterval(bootStatusPollTimer);
		bootStatusPollTimer = null;
	}
}

function startAgentFromState(state: DesktopPersistedState) {
	syncBootAgentConfig(state);

	if (!state.userId || !state.deviceId || !state.siteId || !state.relayWsUrl) {
		stopBootStatusMirror();
		if (activeAgent) {
			activeAgent.stop();
			activeAgent = null;
		}
		return;
	}

	// If the Windows Pre-Login Boot Service is already running, let it own the Relay WebSocket
	// so the two processes never fight over the same deviceId (4009 Superseded).
	const bootLive = readBootAgentLiveStatus();
	if (bootLive.alive) {
		if (activeAgent) {
			activeAgent.stop();
			activeAgent = null;
		}
		agentStatus = {
			connected: bootLive.connected,
			relayWsUrl: bootLive.relayWsUrl || state.relayWsUrl,
			lastHeartbeatAt: bootLive.lastHeartbeatAt,
			lastError: bootLive.lastError,
		};
		mainWindow?.webContents.send('pulse:agentStatus', agentStatus);

		if (!bootStatusPollTimer) {
			bootStatusPollTimer = setInterval(() => {
				const latest = readBootAgentLiveStatus();
				if (!latest.alive) {
					stopBootStatusMirror();
					const freshState = loadState();
					if (freshState.userId && freshState.deviceId && freshState.siteId) {
						startAgentFromState(freshState);
					}
					return;
				}
				const nextStatus: DeviceAgentStatus = {
					connected: latest.connected,
					relayWsUrl: latest.relayWsUrl || agentStatus.relayWsUrl,
					lastHeartbeatAt: latest.lastHeartbeatAt,
					lastError: latest.lastError,
				};
				if (nextStatus.connected !== agentStatus.connected || nextStatus.lastHeartbeatAt !== agentStatus.lastHeartbeatAt) {
					agentStatus = nextStatus;
					mainWindow?.webContents.send('pulse:agentStatus', agentStatus);
				}
			}, 4000);
		}
		return;
	}

	stopBootStatusMirror();

	if (activeAgent) {
		activeAgent.stop();
		activeAgent = null;
	}

	const osInfo = detectOsInfo();
	activeAgent = createDeviceAgent({
		relayWsUrl: state.relayWsUrl,
		userId: state.userId,
		deviceId: state.deviceId,
		siteId: state.siteId,
		name: state.deviceName || osInfo.hostname,
		deviceType: state.deviceType || osInfo.suggestedDeviceType,
		deviceToken: state.deviceToken,
		roaming: Boolean(state.roaming),
		capabilities: state.capabilities || {
			wolBridge: true,
			lanScanner: true,
			remotePower: true,
			autostart: false,
			wolConfigured: false,
		},
		powerPolicy: state.powerPolicy || {
			allowSleep: true,
			allowRestart: true,
			allowShutdown: true,
		},
		onStatusChange: (next) => {
			agentStatus = next;
			mainWindow?.webContents.send('pulse:agentStatus', next);
		},
	});
	activeAgent.start();
}

function registerStaticExportProtocol() {
	const outDir = path.resolve(__dirname, '../out');
	protocol.handle('app', (request) => {
		const reqUrl = new URL(request.url);
		let relPath = decodeURIComponent(reqUrl.pathname);
		if (relPath === '/' || relPath === '') {
			relPath = '/index.html';
		}
		let filePath = path.join(outDir, relPath);
		if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
			const htmlFallback = `${filePath}.html`;
			if (fs.existsSync(htmlFallback)) {
				filePath = htmlFallback;
			} else {
				filePath = path.join(outDir, 'index.html');
			}
		}
		return net.fetch(pathToFileURL(filePath).toString());
	});
}

function getLinuxAutostartFilePath(): string {
	const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
	return path.join(configHome, 'autostart', 'xernerx-pulse.desktop');
}

async function getAutostartConfig(): Promise<{ enabled: boolean; startHidden: boolean }> {
	const savedHidden = loadState().startHidden ?? true;
	if (process.platform === 'win32') {
		const cfg = await getWindowsAutostartConfig();
		return { enabled: cfg.enabled, startHidden: cfg.enabled ? cfg.startHidden : savedHidden };
	}
	if (process.platform === 'darwin') {
		const settings = app.getLoginItemSettings();
		return {
			enabled: Boolean(settings.openAtLogin),
			startHidden: settings.openAtLogin ? Boolean(settings.openAsHidden) : savedHidden,
		};
	}
	const desktopFile = getLinuxAutostartFilePath();
	if (!fs.existsSync(desktopFile)) {
		return { enabled: false, startHidden: savedHidden };
	}
	try {
		const raw = fs.readFileSync(desktopFile, 'utf8');
		return { enabled: true, startHidden: raw.includes('--hidden') };
	} catch {
		return { enabled: true, startHidden: savedHidden };
	}
}

async function applyAutostartConfig(enabled: boolean, startHidden: boolean): Promise<{ ok: boolean; enabled: boolean; startHidden: boolean; error?: string }> {
	saveState({ startHidden });
	if (process.platform === 'win32') {
		return setWindowsAutostart(enabled, process.execPath, { startHidden });
	}
	if (process.platform === 'darwin') {
		app.setLoginItemSettings({
			openAtLogin: enabled,
			openAsHidden: startHidden,
			args: startHidden ? ['--hidden'] : [],
		});
		return { ok: true, enabled, startHidden };
	}
	const desktopFile = getLinuxAutostartFilePath();
	try {
		if (!enabled) {
			if (fs.existsSync(desktopFile)) fs.unlinkSync(desktopFile);
			return { ok: true, enabled: false, startHidden };
		}
		const execBin = process.env.APPIMAGE || process.execPath;
		const execLine = startHidden ? `"${execBin}" --hidden` : `"${execBin}"`;
		fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
		fs.writeFileSync(
			desktopFile,
			[
				'[Desktop Entry]',
				'Type=Application',
				'Version=1.0',
				'Name=Xernerx Pulse',
				'Comment=Wake-on-LAN & Device Mesh',
				`Exec=${execLine}`,
				'Terminal=false',
				'X-GNOME-Autostart-enabled=true',
			].join('\n') + '\n',
			'utf8'
		);
		return { ok: true, enabled: true, startHidden };
	} catch (err) {
		return {
			ok: false,
			enabled: false,
			startHidden,
			error: err instanceof Error ? err.message : 'Failed to update Linux autostart entry',
		};
	}
}

function showMainWindow() {
	if (process.platform === 'darwin') {
		app.dock?.show();
	}
	if (!mainWindow || mainWindow.isDestroyed()) {
		createMainWindow(false);
		return;
	}
	if (mainWindow.isMinimized()) {
		mainWindow.restore();
	}
	mainWindow.show();
	mainWindow.focus();
}

function createMainWindow(startHidden = false) {
	if (startHidden && process.platform === 'darwin') {
		app.dock?.hide();
	}
	const windowIconPath = path.resolve(__dirname, '../public/brand/icon.png');
	mainWindow = new BrowserWindow({
		width: 1240,
		height: 820,
		minWidth: 960,
		minHeight: 640,
		frame: false,
		titleBarStyle: 'hidden',
		autoHideMenuBar: true,
		roundedCorners: true,
		backgroundColor: nativeTheme.shouldUseDarkColors ? '#09090b' : '#fafafa',
		icon: fs.existsSync(windowIconPath) ? windowIconPath : undefined,
		show: !startHidden,
		title: 'Xernerx Pulse',
		webPreferences: {
			preload: path.join(__dirname, 'preload.js'),
			contextIsolation: true,
			nodeIntegration: false,
		},
	});

	mainWindow.setMenuBarVisibility(false);

	mainWindow.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//i.test(url)) {
			void shell.openExternal(url);
		}
		return { action: 'deny' };
	});

	mainWindow.on('maximize', () => {
		mainWindow?.webContents.send('pulse:windowMaximized', true);
	});

	mainWindow.on('unmaximize', () => {
		mainWindow?.webContents.send('pulse:windowMaximized', false);
	});

	if (process.env.ELECTRON_RENDERER_URL) {
		void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
	} else {
		void mainWindow.loadURL('app://pulse/');
	}

	mainWindow.on('close', (event) => {
		if (!isQuitting) {
			event.preventDefault();
			mainWindow?.hide();
		}
	});
}

function createTray() {
	tray = new Tray(createTrayIcon());
	tray.setToolTip('Xernerx Pulse — WOL & Device Mesh');
	const contextMenu = Menu.buildFromTemplate([
		{
			label: 'Open Xernerx Pulse',
			click: () => {
				showMainWindow();
			},
		},
		{ type: 'separator' },
		{
			label: 'Afsluiten',
			click: () => {
				isQuitting = true;
				activeAgent?.stop();
				void localRelayServer?.stop();
				app.quit();
			},
		},
	]);
	tray.setContextMenu(contextMenu);
	tray.on('click', () => {
		showMainWindow();
	});
	tray.on('double-click', () => {
		showMainWindow();
	});
}

function registerIpcHandlers() {
	ipcMain.handle('pulse:windowMinimize', () => {
		mainWindow?.minimize();
	});

	ipcMain.handle('pulse:windowMaximize', () => {
		if (!mainWindow) return false;
		if (mainWindow.isMaximized()) {
			mainWindow.unmaximize();
			return false;
		}
		mainWindow.maximize();
		return true;
	});

	ipcMain.handle('pulse:windowIsMaximized', () => Boolean(mainWindow?.isMaximized()));

	ipcMain.handle('pulse:windowClose', () => {
		mainWindow?.close();
	});

	ipcMain.handle('pulse:loadState', () => loadState());

	ipcMain.handle('pulse:saveState', (_event, partial: Partial<DesktopPersistedState>) => {
		const prev = loadState();
		const next = saveState(partial);
		const agentKeys: Array<keyof DesktopPersistedState> = ['relayWsUrl', 'userId', 'deviceId', 'siteId', 'deviceName', 'deviceType', 'deviceToken', 'capabilities', 'powerPolicy', 'roaming'];
		const agentChanged = agentKeys.some((k) => k in partial && JSON.stringify(prev[k]) !== JSON.stringify(next[k]));
		if (agentChanged) {
			syncBootAgentConfig(next);
		}
		if (next.deviceId && next.siteId && next.userId && ((!activeAgent && !bootStatusPollTimer) || agentChanged)) {
			startAgentFromState(next);
		}
		return next;
	});

	ipcMain.handle('pulse:clearAuth', () => {
		stopBootStatusMirror();
		disableBootAgentConfig();
		activeAgent?.stop();
		activeAgent = null;
		return saveState({
			authToken: undefined,
			userId: undefined,
			username: undefined,
		});
	});

	ipcMain.handle('pulse:getSystemInfo', async (_event, opts?: { includeWol?: boolean }) => {
		const osInfo = detectOsInfo();
		const netInfo = getPrimaryNetworkInfo();
		const [autostartConfig, bootService] = await Promise.all([getAutostartConfig(), getBootServiceStatus()]);

		let wolStatus = cachedWolStatus;
		if (opts?.includeWol) {
			wolStatus = await refreshWolStatusInBackground();
		} else {
			if (!wolStatus) {
				void refreshWolStatusInBackground();
				wolStatus = {
					supported: process.platform === 'win32',
					adapterName: netInfo?.interfaceName,
					macAddress: netInfo?.macAddress,
					lanIp: netInfo?.lanIp,
					broadcastIp: netInfo?.broadcastIp,
					wakeOnMagicPacketEnabled: null,
					fastStartupDisabled: null,
					biosChecklist: [
						'Open UEFI/BIOS during boot (Del / F2)',
						'Enable "Wake on PCI-E" / "Power On By PCI-E" / "Wake on LAN"',
						'Disable "ErP Ready" (S4+S5) so the Ethernet NIC stays powered while off',
					],
				};
			}
		}

		return {
			osInfo,
			netInfo,
			wolStatus,
			autostartEnabled: autostartConfig.enabled,
			startHidden: autostartConfig.startHidden,
			bootServiceSupported: bootService.supported,
			bootServiceEnabled: bootService.installed,
			bootServiceRunning: bootService.running,
			platform: process.platform,
			appVersion: app.getVersion(),
		};
	});

	ipcMain.handle('pulse:configureWindowsWol', async () => {
		const res = await configureWindowsWol();
		cachedWolStatus = res.status;
		return res;
	});

	ipcMain.handle('pulse:getWallpaper', async () => {
		return captureDesktopWallpaperDataUrl();
	});

	ipcMain.handle('pulse:showNotification', (_event, payload: { title: string; body?: string }) => {
		if (!Notification.isSupported()) return { ok: false };
		const iconPath = path.resolve(__dirname, '../public/brand/icon.png');
		const n = new Notification({
			title: payload.title,
			body: payload.body || '',
			icon: fs.existsSync(iconPath) ? iconPath : undefined,
		});
		n.on('click', () => {
			showMainWindow();
		});
		n.show();
		return { ok: true };
	});

	ipcMain.handle('pulse:getNetworkFingerprint', async (_event, forceRefresh?: boolean) => {
		return detectCurrentNetworkFingerprint(Boolean(forceRefresh));
	});

	ipcMain.handle('pulse:setAutostart', async (_event, enabled: boolean, startHidden?: boolean) => {
		const resolvedHidden = typeof startHidden === 'boolean' ? startHidden : (loadState().startHidden ?? true);
		return applyAutostartConfig(enabled, resolvedHidden);
	});

	ipcMain.handle('pulse:setBootService', async (_event, enabled: boolean) => {
		const currentState = loadState();
		const bundledScript = path.join(__dirname, 'boot-agent.js');
		const res = await setWindowsBootService(enabled, currentState, bundledScript, process.execPath);
		if (res.ok) {
			startAgentFromState(loadState());
		}
		return res;
	});

	ipcMain.handle('pulse:getAgentStatus', () => agentStatus);

	ipcMain.handle('pulse:restartAgent', () => {
		const state = loadState();
		startAgentFromState(state);
		return agentStatus;
	});

	ipcMain.handle('pulse:sendLocalWol', async (_event, macAddress: string, broadcastIp?: string) => {
		const netInfo = getPrimaryNetworkInfo();
		return sendMagicPacket(macAddress, {
			broadcastIp: broadcastIp || netInfo?.broadcastIp || '255.255.255.255',
		});
	});

	ipcMain.handle('pulse:scanLocalLan', async () => {
		const netInfo = getPrimaryNetworkInfo();
		return scanLocalNetwork({ excludeMac: netInfo?.macAddress });
	});

	ipcMain.handle('pulse:pingDevices', async (_event, targets: PingTarget[]) => {
		if (!Array.isArray(targets) || targets.length === 0) return [];
		return pingTargets(targets);
	});

	ipcMain.handle('pulse:pollConsoles', async (_event, targets: Array<{ deviceId: string; ip: string; consolePlatform: ConsolePlatform }>): Promise<ConsolePollResult[]> => {
		if (!Array.isArray(targets) || targets.length === 0) return [];
		return pollConsoles(targets);
	});

	ipcMain.handle('pulse:wakeConsole', async (_event, params: { ip: string; consolePlatform: ConsolePlatform; psnCredential?: string }) => {
		if (params.consolePlatform === 'ps3') {
			return { ok: false, error: 'PS3 does not support network Wake-on-LAN' };
		}
		return wakePlayStation(params.ip, params.consolePlatform, params.psnCredential);
	});

	ipcMain.handle('pulse:powerConsole', async (_event, params: { ip: string; consolePlatform: ConsolePlatform; action: PowerAction }) => {
		if (params.consolePlatform === 'ps3') {
			return sendPs3WebmanPower(params.ip, params.action);
		}
		return { ok: false, error: `Remote "${params.action}" is not supported on ${params.consolePlatform.toUpperCase()}` };
	});

	ipcMain.handle('pulse:openExternalUrl', async (_event, url: string) => {
		if (/^https?:\/\//i.test(url)) {
			await shell.openExternal(url);
			return { ok: true };
		}
		return { ok: false };
	});

	ipcMain.handle('pulse:toggleLocalServer', async (_event, enabled: boolean, config?: { port?: number; jwtSecret?: string; internalSecret?: string }) => {
		if (enabled) {
			if (!localRelayServer) {
				localRelayServer = await createRelayServer({
					jwtSecret: config?.jwtSecret || process.env.JWT_SECRET || 'xernerx-pulse-dev-jwt-secret-change-in-production',
					internalSecret: config?.internalSecret || process.env.RELAY_INTERNAL_SECRET || 'xernerx-pulse-dev-internal-secret',
				});
				const port = config?.port ?? 5000;
				await localRelayServer.start(port, '0.0.0.0');
			}
			saveState({ localServerEnabled: true });
			return { running: true, port: config?.port ?? 5000 };
		}

		if (localRelayServer) {
			await localRelayServer.stop();
			localRelayServer = null;
		}
		saveState({ localServerEnabled: false });
		return { running: false };
	});

	ipcMain.handle('pulse:getLocalServerStatus', () => ({
		running: Boolean(localRelayServer),
		port: 5000,
		connectedDevices: localRelayServer?.getConnectedDevices().length ?? 0,
	}));

	ipcMain.handle('pulse:launchSsh', (_event, target: { host: string; user?: string; port?: number }) => {
		const dest = target.user ? `${target.user}@${target.host}` : target.host;
		const portArgs = target.port && target.port !== 22 ? ['-p', String(target.port)] : [];
		if (process.platform === 'win32') {
			spawn('cmd.exe', ['/c', 'start', 'powershell.exe', '-NoExit', '-Command', `ssh ${portArgs.join(' ')} ${dest}`], {
				detached: true,
				stdio: 'ignore',
			}).unref();
		} else {
			void shell.openExternal(`ssh://${dest}:${target.port || 22}`);
		}
		return { ok: true };
	});

	ipcMain.handle('pulse:launchVscode', async (_event, target: { host: string; user?: string }) => {
		const remote = target.user ? `${target.user}@${target.host}` : target.host;
		await shell.openExternal(`vscode://vscode-remote/ssh-remote+${remote}/`);
		return { ok: true };
	});

	ipcMain.handle('pulse:launchRdp', async (_event, target: { host: string; port?: number; mode?: 'lan' | 'direct' | 'cloudflare' }) => {
		const mode = target.mode || 'direct';

		if (mode === 'cloudflare') {
			const tunnel = await ensureCloudflaredRdpTunnel(target.host);
			if (!tunnel.ok || !tunnel.port) {
				return {
					ok: false,
					via: 'cloudflare' as const,
					missingCloudflared: tunnel.missingCloudflared,
					error: tunnel.error || 'Failed to start Cloudflare RDP tunnel',
				};
			}

			if (process.platform === 'win32') {
				spawn('mstsc.exe', [`/v:127.0.0.1:${tunnel.port}`], { detached: true, stdio: 'ignore' }).unref();
				return { ok: true, via: 'cloudflare' as const, localPort: tunnel.port };
			}
			await shell.openExternal(`rdp://full%20address=s:127.0.0.1:${tunnel.port}`);
			return { ok: true, via: 'cloudflare' as const, localPort: tunnel.port };
		}

		const addr = target.port && target.port !== 3389 ? `${target.host}:${target.port}` : target.host;
		if (process.platform === 'win32') {
			spawn('mstsc.exe', [`/v:${addr}`], { detached: true, stdio: 'ignore' }).unref();
			return { ok: true, via: mode };
		}
		await shell.openExternal(`rdp://full%20address=s:${addr}`);
		return { ok: true, via: mode };
	});
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
	app.quit();
} else {
	app.on('second-instance', () => {
		showMainWindow();
	});

	app.whenReady().then(() => {
		Menu.setApplicationMenu(null);
		if (!process.env.ELECTRON_RENDERER_URL) {
			registerStaticExportProtocol();
		}
		registerIpcHandlers();
		createTray();

		const initial = loadState();
		if (initial.deviceId && initial.siteId && initial.userId) {
			startAgentFromState(initial);
		}

		const startedHidden = process.argv.includes('--hidden') || Boolean(app.getLoginItemSettings().wasOpenedAsHidden);
		if (startedHidden) {
			if (process.platform === 'darwin') {
				app.dock?.hide();
			}
		} else {
			createMainWindow(false);
		}
	});
}

app.on('before-quit', () => {
	isQuitting = true;
	stopBootStatusMirror();
	stopAllCloudflaredTunnels();
	activeAgent?.stop();
});
