import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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
	resolveBridgeBroadcastIp,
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
import { createCloudflareManager, extractCloudflareTunnelToken, type CloudflareTunnelStatus } from './cloudflare';
import {
	applyStagedUpdate,
	checkDesktopRelease,
	downloadAndInstallUpdate,
	getCachedUpdateInfo,
	hasStagedUpdate,
	maybeApplyStagedUpdateWhileHidden,
	runStartupUpdater,
	stageUpdateBinary,
	type DesktopUpdateCheckResult,
	type UpdaterContext,
} from './updater';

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
	cloudflareTunnel?: {
		enabled: boolean;
		token?: string;
		hostname?: string;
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
let updaterSplash: BrowserWindow | null = null;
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
let cloudflareManager: ReturnType<typeof createCloudflareManager> | null = null;

function logUpdater(message: string) {
	try {
		const logFile = path.join(app.getPath('userData'), 'pulse-updater.log');
		fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
	} catch {}
	if (!app.isPackaged) {
		console.log(`[pulse-updater] ${message}`);
	}
}

async function showUpdaterSplash(): Promise<void> {
	if (updaterSplash && !updaterSplash.isDestroyed()) return;
	const windowIconPath = path.resolve(__dirname, '../public/brand/icon.png');
	const splashHtmlPath = path.resolve(__dirname, '../public/brand/updater.html');
	if (!fs.existsSync(splashHtmlPath)) return;

	updaterSplash = new BrowserWindow({
		width: 420,
		height: 260,
		center: true,
		frame: false,
		transparent: true,
		resizable: false,
		alwaysOnTop: true,
		skipTaskbar: true,
		backgroundColor: '#00000000',
		icon: fs.existsSync(windowIconPath) ? windowIconPath : undefined,
		webPreferences: {
			preload: path.join(__dirname, 'preload.js'),
			contextIsolation: true,
			nodeIntegration: false,
		},
	});

	await new Promise<void>((resolve) => {
		if (!updaterSplash || updaterSplash.isDestroyed()) return resolve();
		const timeout = setTimeout(() => resolve(), 2500);
		updaterSplash.webContents.once('did-finish-load', () => {
			clearTimeout(timeout);
			resolve();
		});
		void updaterSplash.loadFile(splashHtmlPath).catch(() => {
			clearTimeout(timeout);
			resolve();
		});
	});
}

function closeUpdaterSplash() {
	if (updaterSplash && !updaterSplash.isDestroyed()) {
		updaterSplash.destroy();
	}
	updaterSplash = null;
}

const updaterContext: UpdaterContext = {
	getWin: () => mainWindow,
	getApiBaseUrl: () => loadState().apiBaseUrl || DEFAULT_STATE.apiBaseUrl,
	isWindowHidden: () => !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible(),
	onStartupUpdateFound: async () => {
		await showUpdaterSplash();
	},
	onUpdateStateChange: (info) => {
		refreshTrayMenu(info);
	},
	sendStatus: (message) => {
		logUpdater(`STATUS: ${message}`);
		if (updaterSplash && !updaterSplash.isDestroyed()) {
			updaterSplash.webContents.send('pulse:startupStatus', message);
		}
	},
	sendError: (message) => {
		logUpdater(`ERROR: ${message}`);
		if (updaterSplash && !updaterSplash.isDestroyed()) {
			updaterSplash.webContents.send('pulse:startupError', message);
		}
	},
	log: logUpdater,
	prepareQuit: async () => {
		isQuitting = true;
		stopBootStatusMirror();
		try {
			cloudflareManager?.stopAll();
		} catch {}
		try {
			activeAgent?.stop();
			activeAgent = null;
		} catch {}
		try {
			if (localRelayServer) {
				await localRelayServer.stop();
				localRelayServer = null;
			}
		} catch {}
		try {
			if (tray) {
				tray.destroy();
				tray = null;
			}
		} catch {}
		try {
			app.releaseSingleInstanceLock();
		} catch {}
	},
};

function getCloudflareManager() {
	if (!cloudflareManager) {
		const programDataBase = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Xernerx Pulse');
		cloudflareManager = createCloudflareManager({
			installBaseDir: app.getPath('userData'),
			extraSearchDirs: process.platform === 'win32' ? [programDataBase] : [],
			onStatusChange: (next) => {
				mainWindow?.webContents.send('pulse:cloudflareStatus', getEffectiveCloudflareStatus(next));
			},
		});
	}
	return cloudflareManager;
}

function getEffectiveCloudflareStatus(localOverride?: CloudflareTunnelStatus) {
	const state = loadState();
	const bootLive = readBootAgentLiveStatus();
	const localBase = localOverride ?? getCloudflareManager().getStatus();
	if (bootLive.alive && bootLive.cloudflare && (bootLive.cloudflare.enabled || bootLive.cloudflare.running)) {
		const currentVersion = bootLive.cloudflare.currentVersion || localBase.currentVersion;
		const latestVersion = bootLive.cloudflare.latestVersion || localBase.latestVersion;
		const updateAvailable = bootLive.cloudflare.currentVersion ? bootLive.cloudflare.updateAvailable : localBase.updateAvailable;
		return {
			...bootLive.cloudflare,
			currentVersion,
			latestVersion,
			updateAvailable,
			configured: Boolean(state.cloudflareTunnel?.token) || bootLive.cloudflare.configured,
			hostname: state.cloudflareTunnel?.hostname || bootLive.cloudflare.hostname,
			managedByBootService: true,
		};
	}
	return {
		...localBase,
		configured: Boolean(state.cloudflareTunnel?.token) || localBase.configured,
		hostname: state.cloudflareTunnel?.hostname || localBase.hostname,
		managedByBootService: false,
	};
}

async function syncCloudflareFromState(state: DesktopPersistedState) {
	const bootLive = readBootAgentLiveStatus();
	const mgr = getCloudflareManager();
	if (bootLive.alive && state.cloudflareTunnel?.enabled && state.cloudflareTunnel?.token) {
		// Pre-login Boot Service owns the tunnel daemon; keep Desktop daemon stopped to avoid duplicate connections
		await mgr.sync({ enabled: false, hostname: state.cloudflareTunnel.hostname });
		const effective = getEffectiveCloudflareStatus();
		mainWindow?.webContents.send('pulse:cloudflareStatus', effective);
		return effective;
	}
	const next = await mgr.sync({
		enabled: Boolean(state.cloudflareTunnel?.enabled),
		token: state.cloudflareTunnel?.token,
		hostname: state.cloudflareTunnel?.hostname,
	});
	const effective = getEffectiveCloudflareStatus(next);
	mainWindow?.webContents.send('pulse:cloudflareStatus', effective);
	return effective;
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
			cloudflareTunnel: raw.cloudflareTunnel
				? {
						enabled: Boolean(raw.cloudflareTunnel.enabled),
						token: decryptSecret(raw.cloudflareTunnel.token),
						hostname: raw.cloudflareTunnel.hostname,
					}
				: undefined,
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
		cloudflareTunnel: merged.cloudflareTunnel
			? {
					enabled: Boolean(merged.cloudflareTunnel.enabled),
					token: encryptSecret(merged.cloudflareTunnel.token),
					hostname: merged.cloudflareTunnel.hostname,
				}
			: undefined,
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
		'<circle cx="16" cy="16" r="15.5" fill="#09090b"/>' +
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
				if (latest.cloudflare) {
					mainWindow?.webContents.send('pulse:cloudflareStatus', getEffectiveCloudflareStatus());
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
		appVersion: app.getVersion(),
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
			// If an update was already downloaded in the background, silently apply & relaunch in tray now.
			void maybeApplyStagedUpdateWhileHidden(updaterContext);
		}
	});
}

function refreshTrayMenu(updateInfo?: DesktopUpdateCheckResult) {
	if (!tray) return;
	const info = updateInfo ?? getCachedUpdateInfo();
	const items: Electron.MenuItemConstructorOptions[] = [
		{
			label: 'Open Xernerx Pulse',
			click: () => {
				showMainWindow();
			},
		},
	];

	if (info.outdated && info.downloaded && info.latestVersion) {
		items.push({
			label: `Update v${info.latestVersion} installeren & herstarten`,
			click: () => {
				const staged = hasStagedUpdate();
				if (staged.ready && staged.path) {
					void applyStagedUpdate(updaterContext, staged.path, staged.version, { relaunchHidden: updaterContext.isWindowHidden() });
				} else {
					void downloadAndInstallUpdate(updaterContext, info);
				}
			},
		});
	} else {
		items.push({
			label: 'Controleren op updates',
			click: () => {
				void checkDesktopRelease({ apiBaseUrl: updaterContext.getApiBaseUrl(), log: logUpdater }).then((res) => {
					refreshTrayMenu(res);
					if (res.outdated && res.downloadUrl && !res.downloaded && !res.downloading) {
						void stageUpdateBinary(updaterContext, res, { foreground: false, showSplashStatus: false });
					}
				});
			},
		});
	}

	items.push(
		{ type: 'separator' },
		{
			label: 'Afsluiten',
			click: () => {
				isQuitting = true;
				activeAgent?.stop();
				void localRelayServer?.stop();
				app.quit();
			},
		}
	);

	tray.setContextMenu(Menu.buildFromTemplate(items));
}

function createTray() {
	tray = new Tray(createTrayIcon());
	tray.setToolTip('Xernerx Pulse — WOL & Device Mesh');
	refreshTrayMenu();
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

	ipcMain.handle('pulse:loadState', () => {
		const st = loadState();
		return {
			...st,
			cloudflareTunnel: st.cloudflareTunnel
				? {
						enabled: Boolean(st.cloudflareTunnel.enabled),
						hostname: st.cloudflareTunnel.hostname,
					}
				: undefined,
		};
	});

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

	let cachedHasVscode: boolean | null = null;

	function detectVscodeInstalled(): boolean {
		if (cachedHasVscode !== null) return cachedHasVscode;
		const candidates: string[] = [];
		if (process.platform === 'win32') {
			if (process.env.LOCALAPPDATA) {
				candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'));
			}
			if (process.env.ProgramFiles) {
				candidates.push(path.join(process.env.ProgramFiles, 'Microsoft VS Code', 'Code.exe'));
			}
			if (process.env['ProgramFiles(x86)']) {
				candidates.push(path.join(process.env['ProgramFiles(x86)'], 'Microsoft VS Code', 'Code.exe'));
			}
		} else if (process.platform === 'darwin') {
			candidates.push('/Applications/Visual Studio Code.app', path.join(os.homedir(), 'Applications', 'Visual Studio Code.app'));
		} else {
			candidates.push('/usr/bin/code', '/usr/local/bin/code', '/usr/share/code/code', '/snap/bin/code', '/var/lib/flatpak/exports/bin/com.visualstudio.code');
		}

		if (candidates.some((p) => fs.existsSync(p))) {
			cachedHasVscode = true;
			return true;
		}

		const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
		const binNames = process.platform === 'win32' ? ['code.cmd', 'Code.exe'] : ['code'];
		for (const dir of pathDirs) {
			for (const bin of binNames) {
				if (fs.existsSync(path.join(dir, bin))) {
					cachedHasVscode = true;
					return true;
				}
			}
		}

		cachedHasVscode = false;
		return false;
	}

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
			hasVscode: detectVscodeInstalled(),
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
			const freshState = loadState();
			startAgentFromState(freshState);
			void syncCloudflareFromState(freshState);
		}
		return res;
	});

	ipcMain.handle('pulse:getCloudflareStatus', () => getEffectiveCloudflareStatus());

	ipcMain.handle('pulse:configureCloudflareTunnel', async (_event, input: { enabled: boolean; token?: string; hostname?: string; clearToken?: boolean }) => {
		const prev = loadState();
		const incomingToken = input.clearToken ? undefined : input.token !== undefined ? extractCloudflareTunnelToken(input.token) || undefined : prev.cloudflareTunnel?.token;
		const nextHostname =
			input.hostname !== undefined
				? input.hostname
						.trim()
						.replace(/^(https?|rdp):\/\//i, '')
						.replace(/\/.*$/, '') || undefined
				: prev.cloudflareTunnel?.hostname;
		const nextEnabled = Boolean(input.enabled && incomingToken);

		const updated = saveState({
			cloudflareTunnel: incomingToken || nextHostname ? { enabled: nextEnabled, token: incomingToken, hostname: nextHostname } : undefined,
		});
		syncBootAgentConfig(updated);
		return syncCloudflareFromState(updated);
	});

	ipcMain.handle('pulse:updateCloudflareBinary', async () => {
		const currentState = loadState();
		const bootLive = readBootAgentLiveStatus();
		if (bootLive.alive && bootLive.cloudflare && (bootLive.cloudflare.enabled || bootLive.cloudflare.running)) {
			syncBootAgentConfig(currentState, { cloudflareUpdateRequestedAt: Date.now() });
		}
		const updatedStatus = await getCloudflareManager().updateBinary(false);
		const effective = getEffectiveCloudflareStatus(updatedStatus);
		mainWindow?.webContents.send('pulse:cloudflareStatus', effective);
		return effective;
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
			broadcastIp: resolveBridgeBroadcastIp(broadcastIp, netInfo),
		});
	});

	ipcMain.handle('pulse:scanLocalLan', async (_event, options?: { subnet?: string }) => {
		const netInfo = getPrimaryNetworkInfo();
		const subnet = typeof options?.subnet === 'string' && options.subnet.trim() ? options.subnet.trim() : undefined;
		return scanLocalNetwork({
			excludeMac: netInfo?.macAddress,
			...(subnet ? { subnet, timeoutMs: 22_000 } : {}),
		});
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

	ipcMain.handle('pulse:probePanelHost', async (_event, ip: string, port = 4060) => {
		if (!ip || typeof ip !== 'string') return false;
		return new Promise<boolean>((resolve) => {
			let settled = false;
			const finish = (ok: boolean) => {
				if (settled) return;
				settled = true;
				resolve(ok);
			};
			const req = http.get(
				{
					hostname: ip.trim(),
					port: Number(port) || 4060,
					path: '/',
					timeout: 800,
					headers: { 'User-Agent': 'XernerxPulse/1.0' },
				},
				(res) => {
					const headerStr = JSON.stringify(res.headers || {});
					let body = '';
					res.setEncoding('utf8');
					res.on('data', (chunk: string) => {
						body += chunk;
						if (body.length >= 4096) res.destroy();
					});
					const inspect = () => {
						const okStatus = (res.statusCode ?? 500) < 500;
						const looksLikePanel = /xernerx[\s-]*panel|xernerx\s+panel/i.test(`${headerStr} ${body}`);
						finish(okStatus && looksLikePanel);
					};
					res.on('end', inspect);
					res.on('close', inspect);
				}
			);
			req.on('timeout', () => {
				req.destroy();
				finish(false);
			});
			req.on('error', () => finish(false));
		});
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
			const tunnel = await getCloudflareManager().openAccessRdpProxy(target.host);
			if (!tunnel.ok || !tunnel.port) {
				return {
					ok: false,
					via: 'cloudflare' as const,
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

	ipcMain.handle('pulse:openExplorer', async (_event, target: { host?: string; mount?: string; isLocal?: boolean }) => {
		const rawMount = (target.mount || '').trim();
		const driveMatch = /^([A-Za-z]):?\\?$/.exec(rawMount);

		if (target.isLocal) {
			const localPath = process.platform === 'win32' ? (driveMatch ? `${driveMatch[1]!.toUpperCase()}:\\` : rawMount || 'C:\\') : rawMount || '/';
			const err = await shell.openPath(localPath);
			return err ? { ok: false, path: localPath, error: err } : { ok: true, path: localPath };
		}

		const host = (target.host || '').trim();
		if (!host) {
			return { ok: false, error: 'Missing host address for Explorer' };
		}

		if (process.platform === 'win32') {
			const shareSuffix = driveMatch ? `${driveMatch[1]!.toUpperCase()}$` : '';
			const uncPath = shareSuffix ? `\\\\${host}\\${shareSuffix}` : `\\\\${host}\\`;
			spawn('explorer.exe', [uncPath], { detached: true, stdio: 'ignore' }).unref();
			return { ok: true, path: uncPath };
		}

		const smbUrl = driveMatch ? `smb://${host}/${driveMatch[1]!.toUpperCase()}$` : `smb://${host}/`;
		await shell.openExternal(smbUrl);
		return { ok: true, path: smbUrl };
	});

	ipcMain.handle('pulse:getUpdateStatus', () => getCachedUpdateInfo());

	ipcMain.handle('pulse:checkForUpdate', async () => {
		const res = await checkDesktopRelease({ apiBaseUrl: updaterContext.getApiBaseUrl(), log: logUpdater });
		refreshTrayMenu(res);
		if (res.outdated && res.downloadUrl && !res.downloaded && !res.downloading) {
			void stageUpdateBinary(updaterContext, res, { foreground: false, showSplashStatus: false });
		}
		return res;
	});

	ipcMain.handle('pulse:installUpdate', async (_event, targetInfo?: DesktopUpdateCheckResult) => {
		return downloadAndInstallUpdate(updaterContext, targetInfo);
	});

	ipcMain.handle('pulse:restartApp', async () => {
		const staged = hasStagedUpdate();
		if (app.isPackaged && staged.ready && staged.path) {
			return applyStagedUpdate(updaterContext, staged.path, staged.version, { relaunchHidden: false });
		}
		await updaterContext.prepareQuit();
		const filteredArgs = process.argv.slice(1).filter((a) => a !== '--hidden');
		const relaunchArgs = filteredArgs.includes('--relaunch') ? filteredArgs : [...filteredArgs, '--relaunch'];
		app.relaunch({ args: relaunchArgs });
		app.exit(0);
		return true;
	});
}

let gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock && (process.argv.includes('--relaunch') || process.argv.includes('--updated'))) {
	const deadline = Date.now() + 3000;
	while (!gotSingleInstanceLock && Date.now() < deadline) {
		try {
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
		} catch {}
		gotSingleInstanceLock = app.requestSingleInstanceLock();
	}
}

if (!gotSingleInstanceLock) {
	app.quit();
} else {
	app.on('second-instance', () => {
		showMainWindow();
	});

	app.whenReady().then(async () => {
		Menu.setApplicationMenu(null);
		if (!process.env.ELECTRON_RENDERER_URL) {
			registerStaticExportProtocol();
		}
		registerIpcHandlers();

		const startedHidden = process.argv.includes('--hidden') || Boolean(app.getLoginItemSettings().wasOpenedAsHidden);

		const installingStartupUpdate = await runStartupUpdater(updaterContext, { startedHidden });
		if (installingStartupUpdate) {
			return;
		}
		closeUpdaterSplash();

		createTray();

		const initial = loadState();
		if (initial.deviceId && initial.siteId && initial.userId) {
			startAgentFromState(initial);
		}
		if (initial.cloudflareTunnel?.enabled && initial.cloudflareTunnel?.token) {
			void syncCloudflareFromState(initial);
		}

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
	cloudflareManager?.stopAll();
	activeAgent?.stop();
});
