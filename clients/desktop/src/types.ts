import type {
	ConsolePlatform,
	ConsoleState,
	DeviceCapabilities,
	DeviceOs,
	DeviceTelemetry,
	DeviceType,
	DiscoveredLanDevice,
	NetworkFingerprint,
	PowerAction,
	PowerPolicy,
	PulseLocalePreference,
} from '@xernerx/pulse-shared';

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

export interface CloudflareTunnelStatusSnapshot {
	enabled: boolean;
	configured: boolean;
	running: boolean;
	connected: boolean;
	downloading: boolean;
	updating?: boolean;
	currentVersion?: string;
	latestVersion?: string;
	updateAvailable?: boolean;
	binaryPath?: string;
	hostname?: string;
	pid?: number;
	lastError?: string;
	startedAt?: string;
	managedByBootService?: boolean;
}

export interface SystemInfoSnapshot {
	osInfo: {
		os: DeviceOs;
		osVersion: string;
		hostname: string;
		suggestedDeviceType: DeviceType;
	};
	netInfo: {
		interfaceName: string;
		lanIp: string;
		netmask: string;
		broadcastIp: string;
		macAddress: string;
	} | null;
	wolStatus: {
		supported: boolean;
		adapterName?: string;
		adapterDescription?: string;
		macAddress?: string;
		lanIp?: string;
		broadcastIp?: string;
		wakeOnMagicPacketEnabled: boolean | null;
		fastStartupDisabled: boolean | null;
		biosChecklist: string[];
		details?: string;
	};
	autostartEnabled: boolean;
	startHidden: boolean;
	bootServiceSupported?: boolean;
	bootServiceEnabled?: boolean;
	bootServiceRunning?: boolean;
	platform: string;
	appVersion?: string;
	hasVscode?: boolean;
}

export interface AgentStatusSnapshot {
	connected: boolean;
	relayWsUrl: string;
	lastHeartbeatAt?: string;
	lastError?: string;
}

export type DesktopUpdateStatus = 'checking' | 'waiting-for-assets' | 'downloading' | 'ready' | 'installing' | 'up-to-date' | 'error';

export interface DesktopUpdateCheckResult {
	outdated: boolean;
	currentVersion: string;
	latestVersion: string | null;
	tagName: string | null;
	publishedAt: string | null;
	downloadUrl: string | null;
	fileName: string | null;
	size: number | null;
	downloaded: boolean;
	downloading: boolean;
	progress: number;
	status: DesktopUpdateStatus;
}

export interface DesktopUpdateProgress {
	status: DesktopUpdateStatus;
	progress: number;
	downloadedBytes?: number;
	totalBytes?: number;
	version?: string | null;
	message?: string;
	error?: string;
	downloaded?: boolean;
}

export interface PulseDesktopBridge {
	windowMinimize: () => Promise<void>;
	windowMaximize: () => Promise<boolean>;
	windowIsMaximized: () => Promise<boolean>;
	windowClose: () => Promise<void>;
	onWindowMaximized: (listener: (maximized: boolean) => void) => () => void;
	loadState: () => Promise<DesktopPersistedState>;
	saveState: (partial: Partial<DesktopPersistedState>) => Promise<DesktopPersistedState>;
	clearAuth: () => Promise<DesktopPersistedState>;
	getSystemInfo: (opts?: { includeWol?: boolean }) => Promise<SystemInfoSnapshot>;
	getWallpaper: () => Promise<string | null>;
	showNotification: (payload: { title: string; body?: string }) => Promise<{ ok: boolean }>;
	getNetworkFingerprint: (forceRefresh?: boolean) => Promise<NetworkFingerprint>;
	configureWindowsWol: () => Promise<{
		ok: boolean;
		status: SystemInfoSnapshot['wolStatus'];
		error?: string;
	}>;
	setAutostart: (enabled: boolean, startHidden?: boolean) => Promise<{ ok: boolean; enabled: boolean; startHidden: boolean; error?: string }>;
	setBootService: (enabled: boolean) => Promise<{ ok: boolean; status: { supported: boolean; installed: boolean; running: boolean; connected: boolean }; error?: string }>;
	getAgentStatus: () => Promise<AgentStatusSnapshot>;
	restartAgent: () => Promise<AgentStatusSnapshot>;
	sendLocalWol: (macAddress: string, broadcastIp?: string) => Promise<{ packetsSent: number }>;
	scanLocalLan: (options?: { subnet?: string }) => Promise<DiscoveredLanDevice[]>;
	pingDevices: (
		targets: Array<{ deviceId: string; ip?: string; macAddress?: string; ports?: number[]; forceSweep?: boolean }>
	) => Promise<Array<{ deviceId: string; ip?: string; resolvedIp?: string; online: boolean; latencyMs?: number }>>;
	pollConsoles: (
		targets: Array<{ deviceId: string; ip: string; consolePlatform: ConsolePlatform }>
	) => Promise<Array<{ deviceId: string; ip: string; consolePlatform: ConsolePlatform; online: boolean; consoleState: ConsoleState; telemetry?: DeviceTelemetry }>>;
	wakeConsole: (params: { ip: string; consolePlatform: ConsolePlatform; psnCredential?: string }) => Promise<{ ok: boolean; message?: string; error?: string }>;
	powerConsole: (params: { ip: string; consolePlatform: ConsolePlatform; action: PowerAction }) => Promise<{ ok: boolean; message?: string; error?: string }>;
	openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
	probePanelHost: (ip: string, port?: number) => Promise<boolean>;
	toggleLocalServer: (enabled: boolean, config?: { port?: number; jwtSecret?: string; internalSecret?: string }) => Promise<{ running: boolean; port?: number }>;
	getLocalServerStatus: () => Promise<{ running: boolean; port: number; connectedDevices: number }>;
	launchSsh: (target: { host: string; user?: string; port?: number }) => Promise<{ ok: boolean }>;
	launchVscode: (target: { host: string; user?: string }) => Promise<{ ok: boolean }>;
	launchRdp: (target: { host: string; port?: number; mode?: 'lan' | 'direct' | 'cloudflare' }) => Promise<{
		ok: boolean;
		via?: 'lan' | 'direct' | 'cloudflare';
		localPort?: number;
		missingCloudflared?: boolean;
		error?: string;
	}>;
	openExplorer: (target: { host?: string; mount?: string; isLocal?: boolean }) => Promise<{ ok: boolean; path?: string; error?: string }>;
	getCloudflareStatus: () => Promise<CloudflareTunnelStatusSnapshot>;
	configureCloudflareTunnel: (config: { enabled: boolean; token?: string; hostname?: string; clearToken?: boolean }) => Promise<CloudflareTunnelStatusSnapshot>;
	updateCloudflareBinary: () => Promise<CloudflareTunnelStatusSnapshot>;
	onCloudflareStatus: (listener: (status: CloudflareTunnelStatusSnapshot) => void) => () => void;
	onAgentStatus: (listener: (status: AgentStatusSnapshot) => void) => () => void;
	getUpdateStatus: () => Promise<DesktopUpdateCheckResult>;
	checkForUpdate: () => Promise<DesktopUpdateCheckResult>;
	installUpdate: (targetInfo?: Partial<DesktopUpdateCheckResult>) => Promise<boolean>;
	restartApp: () => Promise<boolean>;
	onUpdateProgress: (listener: (payload: DesktopUpdateProgress) => void) => () => void;
	onStartupStatus: (listener: (message: string) => void) => () => void;
	onStartupError: (listener: (message: string) => void) => () => void;
}

declare global {
	interface Window {
		pulseDesktop?: PulseDesktopBridge;
	}
}
