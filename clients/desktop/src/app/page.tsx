/** @format */

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	Activity,
	ChevronDown,
	ChevronUp,
	Cloud,
	CloudOff,
	Code2,
	Copy,
	Cpu,
	Download,
	ExternalLink,
	Globe,
	HardDrive,
	Laptop,
	Lock,
	LogOut,
	Monitor,
	Moon,
	Network,
	Plus,
	Power,
	Radar,
	RefreshCw,
	RotateCcw,
	Search,
	Server,
	Settings2,
	Shield,
	SlidersHorizontal,
	Square,
	Terminal,
	Trash2,
	Wand2,
	Wifi,
	X,
	Zap,
} from 'lucide-react';
import {
	createTranslator,
	createWolClient,
	detectSystemLocale,
	getDefaultPowerPolicy,
	getPasswordChecks,
	isSyntheticRoutedMac,
	matchSiteByFingerprint,
	mergeNetworkFingerprint,
	mergeOfflineKnownDevices,
	normalizeMacAddress,
	parseIpRangeInput,
	resolveLocale,
	resolveRdpTarget,
	type ConsolePlatform,
	type Device,
	type DeviceOs,
	type DeviceType,
	type DiscoveredLanDevice,
	type NetworkFingerprint,
	type NetworkSite,
	type PanelServer,
	type PowerAction,
	type PulseLocalePreference,
	type RdpMode,
	type UpdateDeviceInput,
	type UserProfile,
} from '@xernerx/pulse-shared';
import {
	Alert,
	AppShell,
	applyDeviceFilters,
	Badge,
	Button,
	Card,
	CommandPalette,
	ConfirmModal,
	DEFAULT_DEVICE_FILTERS,
	DeviceFilterBar,
	DeviceTile,
	DeviceTypeIcon,
	DownloadAppsModal,
	EditDeviceModal,
	EmptyState,
	extractIpv4Slash24,
	groupDevicesBySubnet,
	hasActiveDeviceFilters,
	HeaderRefreshButton,
	Input,
	isNewerSemver,
	LoadingState,
	loadSavedDeviceFilters,
	Modal,
	NetworkMesh,
	PageContainer,
	RemoteRdpModal,
	saveDeviceFilters,
	ScanExportButton,
	Selector,
	ServersView,
	Tabs,
	ToastBanner,
	Toggle,
	useRefresh,
	useSafeTheme,
	useUniversalRefresh,
	type AppShellNavItem,
	type CommandPaletteFilter,
	type CommandPaletteItem,
	type DeviceFiltersState,
	type PanelEmbedState,
	type PanelNavTab,
	type PanelSidebarServer,
} from '@xernerx/pulse-ui';
import { PermissionWizard, type WizardCompletionPayload } from '@/components/PermissionWizard';
import type {
	AgentStatusSnapshot,
	CloudflareTunnelStatusSnapshot,
	DesktopPersistedState,
	DesktopUpdateStatus,
	SystemInfoSnapshot,
} from '@/types';

type ActiveTab = 'devices' | 'servers' | 'networks' | 'scanner' | 'wizard' | 'permissions' | 'local' | 'shortcuts';

const LOCAL_SITES_KEY = 'xernerx_pulse_local_sites_v1';
const LOCAL_DEVICES_KEY = 'xernerx_pulse_local_devices_v1';
const LOCAL_ACTION_BUTTONS_KEY = 'xernerx_pulse_action_buttons_v1';
const LOCAL_LOCALE_KEY = 'xernerx_pulse_locale_v1';

function loadLocalLocalePref(): PulseLocalePreference {
	if (typeof window === 'undefined') return 'auto';
	try {
		const raw = window.localStorage.getItem(LOCAL_LOCALE_KEY);
		if (raw === 'en' || raw === 'nl' || raw === 'auto') return raw;
	} catch {}
	return 'auto';
}

function persistLocalLocalePref(pref: PulseLocalePreference) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(LOCAL_LOCALE_KEY, pref);
	} catch {}
}

interface ActionButtonsPrefs {
	ssh: boolean;
	vscode: boolean;
	rdp: boolean;
}

const DEFAULT_ACTION_BUTTONS: ActionButtonsPrefs = {
	ssh: false,
	vscode: false,
	rdp: false,
};

function loadLocalActionButtons(): ActionButtonsPrefs {
	if (typeof window === 'undefined') return DEFAULT_ACTION_BUTTONS;
	try {
		const raw = window.localStorage.getItem(LOCAL_ACTION_BUTTONS_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Partial<ActionButtonsPrefs>;
			return {
				ssh: Boolean(parsed.ssh),
				vscode: Boolean(parsed.vscode),
				rdp: Boolean(parsed.rdp),
			};
		}
	} catch {}
	return DEFAULT_ACTION_BUTTONS;
}

function persistLocalActionButtons(prefs: ActionButtonsPrefs) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(LOCAL_ACTION_BUTTONS_KEY, JSON.stringify(prefs));
	} catch {}
}
const DEFAULT_CLOUD_API = process.env.NEXT_PUBLIC_CLOUD_API_URL || 'https://pulse.xernerx.com';
const DEFAULT_CLOUD_RELAY = process.env.NEXT_PUBLIC_RELAY_WS_URL || 'wss://relay.pulse.xernerx.com';

const DEVICE_TYPE_OPTIONS: Array<{ value: DeviceType; label: string }> = [
	{ value: 'workstation', label: 'Workstation' },
	{ value: 'server', label: 'Server' },
	{ value: 'desktop', label: 'Desktop' },
	{ value: 'laptop', label: 'Laptop' },
	{ value: 'nas', label: 'NAS' },
	{ value: 'console', label: 'Console' },
	{ value: 'router', label: 'Router / Netwerk' },
	{ value: 'phone', label: 'Telefoon / Mobiel' },
	{ value: 'tablet', label: 'Tablet' },
	{ value: 'tv', label: 'Smart TV' },
	{ value: 'media', label: 'Media' },
	{ value: 'smarthome', label: 'Smart Home' },
	{ value: 'iot', label: 'IoT' },
	{ value: 'printer', label: 'Printer' },
	{ value: 'camera', label: 'Camera / NVR' },
	{ value: 'audio', label: 'Audio / Speaker' },
	{ value: 'other', label: 'Overig' },
];

const OS_OPTIONS: Array<{ value: DeviceOs; label: string }> = [
	{ value: 'windows', label: 'Windows' },
	{ value: 'linux', label: 'Linux' },
	{ value: 'macos', label: 'macOS' },
	{ value: 'playstation', label: 'PlayStation' },
	{ value: 'unknown', label: 'Onbekend' },
];

const DEVICE_TYPE_LABELS = Object.fromEntries(DEVICE_TYPE_OPTIONS.map((o) => [o.value, o.label])) as Record<DeviceType, string>;
const OS_LABELS = Object.fromEntries(OS_OPTIONS.map((o) => [o.value, o.label])) as Record<DeviceOs, string>;

function makeLocalId(prefix: string): string {
	return `local_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function loadLocalSites(): NetworkSite[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = window.localStorage.getItem(LOCAL_SITES_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as NetworkSite[];
			if (Array.isArray(parsed) && parsed.length > 0) return parsed;
		}
	} catch {}
	const now = new Date().toISOString();
	const defaultSite: NetworkSite = {
		id: 'local_site_home',
		userId: 'local',
		name: 'Lokaal Netwerk',
		slug: 'lokaal-netwerk',
		createdAt: now,
		updatedAt: now,
	};
	try {
		window.localStorage.setItem(LOCAL_SITES_KEY, JSON.stringify([defaultSite]));
	} catch {}
	return [defaultSite];
}

function loadLocalDevices(): Device[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = window.localStorage.getItem(LOCAL_DEVICES_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Device[];
			if (Array.isArray(parsed)) return parsed;
		}
	} catch {}
	return [];
}

function persistLocalSites(sites: NetworkSite[]) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(LOCAL_SITES_KEY, JSON.stringify(sites));
	} catch {}
}

function persistLocalDevices(devices: Device[]) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(LOCAL_DEVICES_KEY, JSON.stringify(devices));
	} catch {}
}

function mergeRefreshedDevices(prev: Device[], incoming: Device[]): Device[] {
	if (prev.length === 0) return incoming;
	const prevById = new Map(prev.map((d) => [d.id, d]));
	return incoming.map((d) => {
		const old = prevById.get(d.id);
		if (!old) return d;
		if (d.kind === 'generic' || Boolean(d.consolePlatform)) {
			return {
				...d,
				online: d.online || old.online,
				lastSeenAt: d.online ? d.lastSeenAt : old.lastSeenAt || d.lastSeenAt,
				telemetry: d.telemetry ?? old.telemetry,
			};
		}
		return d;
	});
}

export default function DesktopAppPage() {
	const [booting, setBooting] = useState(true);
	const [cloudHydrated, setCloudHydrated] = useState(false);
	const [isMaximized, setIsMaximized] = useState(false);
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	const [state, setState] = useState<DesktopPersistedState>({
		apiBaseUrl: DEFAULT_CLOUD_API,
		relayWsUrl: DEFAULT_CLOUD_RELAY,
		actionButtons: DEFAULT_ACTION_BUTTONS,
	});
	const [actionButtons, setActionButtons] = useState<ActionButtonsPrefs>(DEFAULT_ACTION_BUTTONS);
	const [localePref, setLocalePref] = useState<PulseLocalePreference>('auto');
	const activeLocale = useMemo(() => resolveLocale(localePref), [localePref]);
	const t = useMemo(() => createTranslator(activeLocale), [activeLocale]);

	const deviceTypeOptions = useMemo<Array<{ value: DeviceType; label: string }>>(
		() => [
			{ value: 'workstation', label: t('type.workstation') },
			{ value: 'server', label: t('type.server') },
			{ value: 'desktop', label: t('type.desktop') },
			{ value: 'laptop', label: t('type.laptop') },
			{ value: 'nas', label: t('type.nas') },
			{ value: 'console', label: t('type.console') },
			{ value: 'router', label: t('type.router') },
			{ value: 'phone', label: t('type.phone') },
			{ value: 'tablet', label: t('type.tablet') },
			{ value: 'tv', label: t('type.tv') },
			{ value: 'media', label: t('type.media') },
			{ value: 'smarthome', label: t('type.smarthome') },
			{ value: 'iot', label: t('type.iot') },
			{ value: 'printer', label: t('type.printer') },
			{ value: 'camera', label: t('type.camera') },
			{ value: 'audio', label: t('type.audio') },
			{ value: 'other', label: t('type.other') },
		],
		[t]
	);

	const osOptions = useMemo<Array<{ value: DeviceOs; label: string }>>(
		() => [
			{ value: 'windows', label: t('os.windows') },
			{ value: 'linux', label: t('os.linux') },
			{ value: 'macos', label: t('os.macos') },
			{ value: 'playstation', label: t('os.playstation') },
			{ value: 'unknown', label: t('os.unknown') },
		],
		[t]
	);

	const deviceTypeLabels = useMemo(() => Object.fromEntries(deviceTypeOptions.map((o) => [o.value, o.label])) as Record<DeviceType, string>, [deviceTypeOptions]);

	const osLabels = useMemo(() => Object.fromEntries(osOptions.map((o) => [o.value, o.label])) as Record<DeviceOs, string>, [osOptions]);
	const [systemInfo, setSystemInfo] = useState<SystemInfoSnapshot | null>(null);
	const [agentStatus, setAgentStatus] = useState<AgentStatusSnapshot>({
		connected: false,
		relayWsUrl: DEFAULT_CLOUD_RELAY,
	});
	const [realtimeConnected, setRealtimeConnected] = useState(false);
	const [localServer, setLocalServer] = useState<{ running: boolean; port: number; connectedDevices: number }>({
		running: false,
		port: 5000,
		connectedDevices: 0,
	});

	const [user, setUser] = useState<UserProfile | null>(null);
	const [sites, setSites] = useState<NetworkSite[]>([]);
	const [devices, setDevices] = useState<Device[]>([]);
	const [cloudServers, setCloudServers] = useState<PanelServer[]>([]);
	const [panelSubTab, setPanelSubTab] = useState<PanelNavTab>('overview');
	const [panelRefreshSignal, setPanelRefreshSignal] = useState(0);
	const { beginRefresh: beginTask, endRefresh: endTask, trackRefresh: trackTask, triggerRefresh } = useRefresh();
	const { shape: themeShape } = useSafeTheme();
	const scanTaskTokenRef = useRef<string | null>(null);
	const panelReloadTaskTokenRef = useRef<string | null>(null);
	const pingBatchInFlightRef = useRef(false);
	const [selectedPanelServerId, setSelectedPanelServerId] = useState<string | null>(null);
	const [selectedPanelServerName, setSelectedPanelServerName] = useState<string>('');
	const [sidebarPanelServers, setSidebarPanelServers] = useState<PanelSidebarServer[]>([]);
	const [panelEmbedState, setPanelEmbedState] = useState<PanelEmbedState>({
		tab: 'overview',
		authenticated: false,
		canManageUsers: true,
		canManageSettings: true,
	});
	const [activeTab, setActiveTab] = useState<ActiveTab>('devices');
	const [networksView, setNetworksView] = useState<'mesh' | 'list'>('mesh');
	const [searchOpen, setSearchOpen] = useState(false);
	const [searchQuery, setSearchQuery] = useState('');
	const [deviceFilters, setDeviceFilters] = useState<DeviceFiltersState>(DEFAULT_DEVICE_FILTERS);
	useEffect(() => {
		setDeviceFilters(loadSavedDeviceFilters());
	}, []);
	const selectedSiteId = deviceFilters.siteIds.length === 1 ? deviceFilters.siteIds[0]! : 'all';
	const setSelectedSiteId = useCallback((siteId: string) => {
		setDeviceFilters((prev) => {
			const next: DeviceFiltersState = { ...prev, siteIds: siteId === 'all' || !siteId ? [] : [siteId] };
			saveDeviceFilters(next);
			return next;
		});
	}, []);
	const updateDeviceFilters = useCallback((next: DeviceFiltersState) => {
		setDeviceFilters(next);
		saveDeviceFilters(next);
	}, []);
	const resetDeviceFilters = useCallback(() => {
		setSearchQuery('');
		setDeviceFilters({ ...DEFAULT_DEVICE_FILTERS });
		saveDeviceFilters(DEFAULT_DEVICE_FILTERS);
	}, []);
	const [showWizard, setShowWizard] = useState(false);
	const [showDownloads, setShowDownloads] = useState(false);
	const [rdpConfigDevice, setRdpConfigDevice] = useState<Device | null>(null);
	const [editingDevice, setEditingDevice] = useState<Device | null>(null);
	const [cfStatus, setCfStatus] = useState<CloudflareTunnelStatusSnapshot>({
		enabled: false,
		configured: false,
		running: false,
		connected: false,
		downloading: false,
	});
	const [cfTokenInput, setCfTokenInput] = useState('');
	const [cfHostInput, setCfHostInput] = useState('');
	const [cfBusy, setCfBusy] = useState(false);
	const [updateInfo, setUpdateInfo] = useState<{
		checking: boolean;
		latestVersion?: string;
		downloadUrl?: string;
		updateAvailable: boolean;
		downloaded: boolean;
		downloading: boolean;
		installing: boolean;
		progress: number;
		status: DesktopUpdateStatus;
		error?: string | null;
	}>({
		checking: false,
		updateAvailable: false,
		downloaded: false,
		downloading: false,
		installing: false,
		progress: 0,
		status: 'up-to-date',
	});
	const [toast, setToast] = useState<{ type: 'ok' | 'err' | 'pending'; text: string } | null>(null);
	const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [pendingActions, setPendingActions] = useState<Record<string, { action: 'wake' | PowerAction; name: string; phase: 'starting' | 'rebooting'; startedAt: number }>>({});

	const [confirmDialog, setConfirmDialog] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		danger?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);

	const [showAddSite, setShowAddSite] = useState(false);
	const [newSiteName, setNewSiteName] = useState('');
	const [showAddDevice, setShowAddDevice] = useState(false);
	const [newDevName, setNewDevName] = useState('');
	const [newDevMac, setNewDevMac] = useState('');
	const [newDevIp, setNewDevIp] = useState('');
	const [newDevType, setNewDevType] = useState<DeviceType>('workstation');
	const [newDevOs, setNewDevOs] = useState<DeviceOs>('windows');
	const [newDevConsolePlatform, setNewDevConsolePlatform] = useState<ConsolePlatform>('ps4');
	const [newDevPsnCred, setNewDevPsnCred] = useState('');
	const [newDevSiteId, setNewDevSiteId] = useState('');

	const [showSyncModal, setShowSyncModal] = useState(false);
	const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [acceptedTerms, setAcceptedTerms] = useState(false);
	const [authError, setAuthError] = useState<string | null>(null);
	const [authLoading, setAuthLoading] = useState(false);

	const [scanMode, setScanMode] = useState<'local' | 'remote'>('local');
	const [scanSiteId, setScanSiteId] = useState<string>('');
	const [scanSubnet, setScanSubnet] = useState<string>('');
	const [lastScannedSubnet, setLastScannedSubnet] = useState<string | null>(null);
	const [scanning, setScanning] = useState(false);
	const [scanResults, setScanResults] = useState<DiscoveredLanDevice[]>([]);
	const [pingLatencies, setPingLatencies] = useState<Record<string, number | undefined>>({});
	const [pingingIds, setPingingIds] = useState<Record<string, boolean>>({});
	const [pingingAll, setPingingAll] = useState(false);
	const [localWallpaper, setLocalWallpaper] = useState<string | null>(null);
	const [currentNetworkFp, setCurrentNetworkFp] = useState<NetworkFingerprint | null>(null);
	const syncedWallpaperRef = useRef<string | null>(null);
	const autoLearnedFpRef = useRef<string | null>(null);
	const devicesRef = useRef<Device[]>([]);
	const systemInfoRef = useRef<SystemInfoSnapshot | null>(null);
	const prevOnlineRef = useRef<Map<string, boolean>>(new Map());

	const clientRef = useRef(
		createWolClient({
			apiBaseUrl: DEFAULT_CLOUD_API,
			relayWsUrl: DEFAULT_CLOUD_RELAY,
			localWolSender: async (mac, broadcastIp) => {
				if (!window.pulseDesktop) throw new Error('Desktop bridge unavailable');
				await window.pulseDesktop.sendLocalWol(mac, broadcastIp);
			},
		})
	);

	const showToast = useCallback((type: 'ok' | 'err' | 'pending', text: string) => {
		if (toastTimerRef.current) {
			clearTimeout(toastTimerRef.current);
			toastTimerRef.current = null;
		}
		setToast({ type, text });
		if (type !== 'pending') {
			toastTimerRef.current = setTimeout(() => {
				setToast((prev) => (prev?.text === text ? null : prev));
			}, 4500);
		}
	}, []);

	const getPendingActionLabel = useCallback(
		(deviceId: string): string | undefined => {
			const entry = pendingActions[deviceId];
			if (!entry) return undefined;
			if (entry.action === 'wake') return t('action.wakePill');
			if (entry.action === 'shutdown') return t('action.shutdownPill');
			if (entry.action === 'sleep') return t('action.sleepPill');
			return t('action.restartPill');
		},
		[pendingActions, t]
	);

	// Track live device online transitions to advance action toasts (e.g. "sluit af..." -> "is uit")
	useEffect(() => {
		const entries = Object.entries(pendingActions);
		if (entries.length === 0) return;

		const byId = new Map(devices.map((d) => [d.id, d]));
		const nextMap: typeof pendingActions = { ...pendingActions };
		let mutated = false;

		for (const [id, entry] of entries) {
			const dev = byId.get(id);
			if (!dev) {
				delete nextMap[id];
				mutated = true;
				continue;
			}
			if (entry.action === 'wake' && dev.online) {
				delete nextMap[id];
				mutated = true;
				showToast('ok', t('action.wakeDone', { name: entry.name }));
			} else if (entry.action === 'shutdown' && !dev.online) {
				delete nextMap[id];
				mutated = true;
				showToast('ok', t('action.shutdownDone', { name: entry.name }));
			} else if (entry.action === 'sleep' && !dev.online) {
				delete nextMap[id];
				mutated = true;
				showToast('ok', t('action.sleepDone', { name: entry.name }));
			} else if (entry.action === 'restart') {
				if (entry.phase === 'starting' && !dev.online) {
					nextMap[id] = { ...entry, phase: 'rebooting' };
					mutated = true;
					showToast('pending', t('action.restartRebooting', { name: entry.name }));
				} else if (entry.phase === 'rebooting' && dev.online) {
					delete nextMap[id];
					mutated = true;
					showToast('ok', t('action.restartDone', { name: entry.name }));
				}
			}
		}

		if (mutated) {
			setPendingActions(nextMap);
		}
	}, [devices, pendingActions, showToast, t]);

	// Fire native OS / toast notification when a watched device comes online or goes offline
	useEffect(() => {
		if (booting) return;
		const prevMap = prevOnlineRef.current;
		const siteLookup = new Map(sites.map((s) => [s.id, s.name]));

		for (const d of devices) {
			const prevOnline = prevMap.get(d.id);
			prevMap.set(d.id, d.online);
			if (prevOnline === undefined || prevOnline === d.online) continue;
			if (!d.notifyOnStatusChange) continue;

			const siteName = siteLookup.get(d.siteId) || t('common.local');
			const title = d.online ? t('devices.notifyOnlineTitle', { name: d.name }) : t('devices.notifyOfflineTitle', { name: d.name });
			const body = d.online ? t('devices.notifyOnlineBody', { name: d.name, site: siteName }) : t('devices.notifyOfflineBody', { name: d.name, site: siteName });

			if (window.pulseDesktop?.showNotification) {
				void window.pulseDesktop.showNotification({ title, body }).catch(() => {});
			} else if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
				try {
					new window.Notification(title, { body });
				} catch {}
			}

			if (!pendingActions[d.id]) {
				showToast(d.online ? 'ok' : 'err', title);
			}
		}
	}, [booting, devices, sites, pendingActions, showToast, t]);

	const handleSaveRemoteRdp = useCallback(
		async (device: Device, values: { rdpHost: string; rdpPort: number; rdpMode: RdpMode }) => {
			const cleanedHost = values.rdpHost.trim() || undefined;
			const nextMode: RdpMode = cleanedHost ? values.rdpMode : 'direct';
			const nextPort = values.rdpPort || 3389;

			setDevices((prev) => {
				const next = prev.map((d) =>
					d.id === device.id
						? {
								...d,
								rdpHost: cleanedHost,
								rdpPort: nextPort,
								rdpMode: nextMode,
							}
						: d
				);
				persistLocalDevices(next);
				return next;
			});

			try {
				if (user && !device.id.startsWith('local_')) {
					await clientRef.current.updateDevice(device.id, {
						rdpHost: cleanedHost ?? '',
						rdpPort: nextPort,
						rdpMode: nextMode,
					});
				}
				showToast('ok', cleanedHost ? t('rdp.saved', { name: device.name }) : t('rdp.cleared', { name: device.name }));
			} catch (err) {
				showToast('err', err instanceof Error ? err.message : 'Failed to save Remote RDP settings');
			}
		},
		[user, showToast, t]
	);

	const handleLaunchRdp = useCallback(
		async (device: Device, forceRemote = false) => {
			const viewerSiteId = state.roaming ? null : state.siteId || (!user ? device.siteId : null);
			const target = resolveRdpTarget(device, {
				viewerSiteId,
				viewerRoaming: Boolean(state.roaming),
				viewerLanIp: systemInfo?.netInfo?.lanIp,
				preferRemote: forceRemote,
			});
			if (!target) {
				showToast('err', t('action.rdpFailed', { error: 'No IP or Remote RDP address configured' }));
				return;
			}

			if (!window.pulseDesktop) {
				if (target.mode === 'cloudflare') {
					showToast('ok', t('action.rdpOpeningBrowser', { name: device.name, host: target.host }));
					window.open(`https://${target.host}`, '_blank', 'noopener,noreferrer');
				} else {
					showToast('ok', t('action.rdpOpening', { name: device.name, host: target.host }));
					window.location.href = `rdp://${target.host}:${target.port}`;
				}
				return;
			}

			if (target.mode === 'cloudflare') {
				showToast('pending', t('action.rdpOpeningCloudflare', { name: device.name, host: target.host }));
			} else {
				showToast('ok', t('action.rdpOpening', { name: device.name, host: target.host }));
			}

			try {
				const res = await window.pulseDesktop.launchRdp({
					host: target.host,
					port: target.port,
					mode: target.mode,
				});
				if (!res.ok) {
					if (res.missingCloudflared) {
						showToast('err', t('action.rdpMissingCloudflared'));
					} else {
						showToast('err', t('action.rdpFailed', { error: res.error || 'Unknown error' }));
					}
					return;
				}
				if (target.mode === 'cloudflare') {
					showToast('ok', t('action.rdpOpening', { name: device.name, host: target.host }));
				}
			} catch (err) {
				showToast('err', t('action.rdpFailed', { error: err instanceof Error ? err.message : 'Unknown error' }));
			}
		},
		[state.roaming, state.siteId, systemInfo?.netInfo?.lanIp, user, showToast, t]
	);

	const handleToggleDeviceNotify = useCallback(
		async (device: Device) => {
			const nextVal = !device.notifyOnStatusChange;
			if (nextVal && !window.pulseDesktop && typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default') {
				const perm = await window.Notification.requestPermission().catch(() => 'denied');
				if (perm !== 'granted') {
					showToast('err', t('devices.notifyPermissionDenied'));
				}
			}

			setDevices((prev) => {
				const next = prev.map((d) => (d.id === device.id ? { ...d, notifyOnStatusChange: nextVal } : d));
				persistLocalDevices(next);
				return next;
			});

			try {
				if (user && !device.id.startsWith('local_')) {
					await clientRef.current.updateDevice(device.id, { notifyOnStatusChange: nextVal });
				}
				showToast('ok', nextVal ? t('devices.notifyEnabledToast', { name: device.name }) : t('devices.notifyDisabledToast', { name: device.name }));
			} catch (err) {
				setDevices((prev) => {
					const rollback = prev.map((d) => (d.id === device.id ? { ...d, notifyOnStatusChange: !nextVal } : d));
					persistLocalDevices(rollback);
					return rollback;
				});
				showToast('err', err instanceof Error ? err.message : 'Update failed');
			}
		},
		[user, showToast, t]
	);

	// Safety cleanup after 90s if a device never transitions
	useEffect(() => {
		if (Object.keys(pendingActions).length === 0) return;
		const timer = setInterval(() => {
			const now = Date.now();
			setPendingActions((prev) => {
				let changed = false;
				const next = { ...prev };
				for (const [id, entry] of Object.entries(prev)) {
					if (now - entry.startedAt > 90_000) {
						delete next[id];
						changed = true;
						if (entry.action === 'wake') {
							showToast('err', t('action.wakeTimeout', { name: entry.name }));
						}
					}
				}
				return changed ? next : prev;
			});
		}, 5000);
		return () => clearInterval(timer);
	}, [pendingActions, showToast, t]);

	useEffect(() => {
		devicesRef.current = devices;
	}, [devices]);

	useEffect(() => {
		systemInfoRef.current = systemInfo;
	}, [systemInfo]);

	const runPingBatch = useCallback(
		async (targetList?: Device[], opts?: { track?: boolean }) => {
			if (!window.pulseDesktop?.pingDevices || pingBatchInFlightRef.current) return;
			pingBatchInFlightRef.current = true;
			const trackToken = opts?.track ? beginTask(activeLocale === 'nl' ? 'Apparaten pingen' : 'Pinging devices') : null;
			try {
				const list = targetList ?? devicesRef.current;
				const localMac = systemInfoRef.current?.netInfo?.macAddress?.toUpperCase();
				const localIps = new Set([systemInfoRef.current?.netInfo?.lanIp].filter((x): x is string => Boolean(x)));

				const targets: Array<{ deviceId: string; ip?: string; macAddress?: string; ports?: number[] }> = [];
				const remoteGenericBySite = new Map<string, string[]>();
				const consoleLocalTargets: Array<{ deviceId: string; ip: string; consolePlatform: ConsolePlatform }> = [];
				const consoleRemoteDevices: Device[] = [];
				const selfIds = new Set<string>();
				const hasCloudToken = Boolean(clientRef.current.getToken());

				for (const d of list) {
					const isSelf = Boolean(localMac && d.macAddress.toUpperCase() === localMac) || Boolean(d.lanIp && localIps.has(d.lanIp));
					if (isSelf) {
						selfIds.add(d.id);
						continue;
					}
					const isSameSite = !state.roaming && (!hasCloudToken || !state.siteId || d.siteId === state.siteId);
					if (d.consolePlatform && d.lanIp) {
						if (isSameSite) {
							consoleLocalTargets.push({ deviceId: d.id, ip: d.lanIp, consolePlatform: d.consolePlatform });
						} else if (hasCloudToken && !d.id.startsWith('local_')) {
							consoleRemoteDevices.push(d);
						}
						continue;
					}
					const ip = d.lanIp || d.tailscaleIp;
					if (!ip && !d.macAddress) continue;
					if (!isSameSite && d.kind === 'generic' && hasCloudToken && !d.id.startsWith('local_')) {
						const arr = remoteGenericBySite.get(d.siteId) ?? [];
						arr.push(d.id);
						remoteGenericBySite.set(d.siteId, arr);
						continue;
					}
					const ports = Array.from(new Set([d.sshPort || 22, d.rdpPort || 3389, 22, 80, 135, 443, 445, 554, 631, 3389, 5000, 8001, 8008, 8009, 8080, 8123, 8443, 9100, 62078]));
					targets.push({ deviceId: d.id, ip, macAddress: d.macAddress, ports });
				}

				if (targets.length === 0 && remoteGenericBySite.size === 0 && selfIds.size === 0 && consoleLocalTargets.length === 0 && consoleRemoteDevices.length === 0) return;

				setPingingAll(true);
				try {
					const [localResults, remoteGenericResults, consoleLocalResults, consoleRemoteResults] = await Promise.all([
						targets.length > 0 ? window.pulseDesktop.pingDevices(targets) : Promise.resolve([]),
						remoteGenericBySite.size > 0
							? Promise.all(
									Array.from(remoteGenericBySite.entries()).map(async ([siteId, ids]) => {
										try {
											const res = await clientRef.current.pingSite(siteId, ids);
											return res.results;
										} catch {
											return [];
										}
									})
								).then((batches) => batches.flat())
							: Promise.resolve([]),
						consoleLocalTargets.length > 0 ? window.pulseDesktop.pollConsoles(consoleLocalTargets).catch(() => []) : Promise.resolve([]),
						consoleRemoteDevices.length > 0
							? Promise.all(
									consoleRemoteDevices.map(async (cd) => {
										try {
											const r = await clientRef.current.pollConsole(cd.id);
											return { deviceId: cd.id, online: r.online, consoleState: r.consoleState, telemetry: r.telemetry };
										} catch {
											return null;
										}
									})
								)
							: Promise.resolve([]),
					]);
					const results = [...localResults, ...remoteGenericResults];
					const byId = new Map(results.map((r) => [r.deviceId, r]));
					const consoleById = new Map<string, { online: boolean; consoleState: 'awake' | 'standby' | 'off'; telemetry?: Partial<NonNullable<Device['telemetry']>> | null }>();
					for (const cr of consoleLocalResults) {
						consoleById.set(cr.deviceId, { online: cr.online, consoleState: cr.consoleState, telemetry: cr.telemetry });
					}
					for (const cr of consoleRemoteResults) {
						if (cr) consoleById.set(cr.deviceId, { online: cr.online, consoleState: cr.consoleState, telemetry: cr.telemetry });
					}
					const now = new Date().toISOString();
					const cloudIpSyncs: Array<{ id: string; lanIp: string }> = [];

					setPingLatencies((prev) => {
						const next = { ...prev };
						for (const id of selfIds) next[id] = 1;
						for (const r of results) next[r.deviceId] = r.online ? r.latencyMs : undefined;
						return next;
					});

					setDevices((prev) => {
						let changed = false;
						const updated = prev.map((d) => {
							if (selfIds.has(d.id)) {
								const localIp = systemInfoRef.current?.netInfo?.lanIp;
								const ipChanged = Boolean(localIp && localIp !== d.lanIp);
								if (!d.online || ipChanged) changed = true;
								if (ipChanged && localIp && !d.id.startsWith('local_')) {
									cloudIpSyncs.push({ id: d.id, lanIp: localIp });
								}
								return { ...d, online: true, lanIp: localIp || d.lanIp, lastSeenAt: now };
							}
							const consoleRes = consoleById.get(d.id);
							if (consoleRes) {
								const baseTelemetry: NonNullable<Device['telemetry']> = d.telemetry ?? {
									cpuPercent: 0,
									ramPercent: 0,
									ramUsedMb: 0,
									ramTotalMb: 0,
									uptimeSeconds: 0,
									os: 'playstation',
									timestamp: now,
								};
								const nextTelemetry: NonNullable<Device['telemetry']> = {
									...baseTelemetry,
									...(consoleRes.telemetry ?? {}),
									consoleState: consoleRes.consoleState,
									timestamp: now,
								};
								if (
									d.online !== consoleRes.online ||
									d.telemetry?.consoleState !== consoleRes.consoleState ||
									d.telemetry?.nowPlaying !== nextTelemetry.nowPlaying ||
									d.telemetry?.cpuTempC !== nextTelemetry.cpuTempC
								) {
									changed = true;
								}
								return {
									...d,
									online: consoleRes.online,
									telemetry: nextTelemetry,
									lastSeenAt: consoleRes.online ? now : d.lastSeenAt,
								};
							}
							const res = byId.get(d.id);
							if (!res) return d;
							const nextLanIp = res.resolvedIp && res.resolvedIp !== d.lanIp ? res.resolvedIp : d.lanIp;
							if (nextLanIp !== d.lanIp && nextLanIp) {
								changed = true;
								if (!d.id.startsWith('local_')) {
									cloudIpSyncs.push({ id: d.id, lanIp: nextLanIp });
								}
							}
							// For managed devices with live cloud relay presence, keep online=true if relay says online
							const nextOnline = d.kind === 'managed' && d.online && !res.online ? true : res.online;
							if (d.online !== nextOnline) changed = true;
							return {
								...d,
								lanIp: nextLanIp,
								online: nextOnline,
								lastSeenAt: nextOnline ? now : d.lastSeenAt,
							};
						});
						if (changed) persistLocalDevices(updated);
						return updated;
					});

					if (cloudIpSyncs.length > 0 && clientRef.current.getToken()) {
						for (const upd of cloudIpSyncs) {
							void clientRef.current.updateDevice(upd.id, { lanIp: upd.lanIp }).catch(() => {});
						}
					}
				} catch {
					// ignore transient ping errors
				} finally {
					setPingingAll(false);
				}
			} finally {
				if (trackToken) endTask(trackToken);
				pingBatchInFlightRef.current = false;
			}
		},
		[activeLocale, beginTask, endTask, state.roaming, state.siteId]
	);

	const handlePingDevice = useCallback(
		async (device: Device) => {
			const ip = device.lanIp || device.tailscaleIp;
			if (!ip && !device.macAddress) {
				showToast('err', t('toast.pingNoIp', { name: device.name }));
				return;
			}
			if (device.consolePlatform && device.lanIp) {
				setPingingIds((prev) => ({ ...prev, [device.id]: true }));
				showToast('pending', t('action.pingPending', { name: device.name }));
				try {
					const isSameSite = !user || !state.siteId || device.siteId === state.siteId;
					let res: { online: boolean; consoleState: 'awake' | 'standby' | 'off'; telemetry?: Partial<NonNullable<Device['telemetry']>> | null } | null = null;
					if (isSameSite && window.pulseDesktop) {
						const [first] = await window.pulseDesktop.pollConsoles([{ deviceId: device.id, ip: device.lanIp, consolePlatform: device.consolePlatform }]);
						if (first) res = { online: first.online, consoleState: first.consoleState, telemetry: first.telemetry };
					} else if (user && !device.id.startsWith('local_')) {
						const remote = await clientRef.current.pollConsole(device.id);
						res = { online: remote.online, consoleState: remote.consoleState, telemetry: remote.telemetry };
					}
					if (res) {
						const now = new Date().toISOString();
						setDevices((prev) => {
							const next = prev.map((d) =>
								d.id === device.id
									? {
											...d,
											online: res.online,
											lastSeenAt: res.online ? now : d.lastSeenAt,
											telemetry: {
												...(d.telemetry ?? { cpuPercent: 0, ramPercent: 0, ramUsedMb: 0, ramTotalMb: 0, uptimeSeconds: 0, os: 'playstation' as const, timestamp: now }),
												...(res.telemetry ?? {}),
												consoleState: res.consoleState,
												timestamp: now,
											},
										}
									: d
							);
							persistLocalDevices(next);
							return next;
						});
						if (res.online) {
							const extra = res.telemetry?.nowPlaying ? ` • ${res.telemetry.nowPlaying}` : typeof res.telemetry?.cpuTempC === 'number' ? ` • CELL ${res.telemetry.cpuTempC}°C` : '';
							showToast('ok', `${t('toast.pingOnlineNoMs', { name: device.name })}${extra}`);
						} else if (res.consoleState === 'standby') {
							showToast('ok', `${device.name}: Rest Mode (Standby)`);
						} else {
							showToast('err', t('toast.pingOffline', { name: device.name }));
						}
					}
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : t('toast.pingOffline', { name: device.name }));
				} finally {
					setPingingIds((prev) => ({ ...prev, [device.id]: false }));
				}
				return;
			}
			if (!window.pulseDesktop?.pingDevices) return;

			setPingingIds((prev) => ({ ...prev, [device.id]: true }));
			showToast('pending', t('action.pingPending', { name: device.name }));
			try {
				const ports = [device.sshPort || 22, device.rdpPort || 3389, 80, 135, 443, 445, 5000, 8080];
				const [res] = await window.pulseDesktop.pingDevices([{ deviceId: device.id, ip, macAddress: device.macAddress, ports, forceSweep: true }]);
				const online = Boolean(res?.online);
				const resolvedIp = res?.resolvedIp;
				const ipUpdated = Boolean(resolvedIp && resolvedIp !== device.lanIp);
				const now = new Date().toISOString();

				setPingLatencies((prev) => ({ ...prev, [device.id]: online ? res?.latencyMs : undefined }));
				setDevices((prev) => {
					const next = prev.map((d) =>
						d.id === device.id
							? {
									...d,
									lanIp: ipUpdated && resolvedIp ? resolvedIp : d.lanIp,
									online,
									lastSeenAt: online ? now : d.lastSeenAt,
								}
							: d
					);
					persistLocalDevices(next);
					return next;
				});

				if (ipUpdated && resolvedIp && !device.id.startsWith('local_') && clientRef.current.getToken()) {
					void clientRef.current.updateDevice(device.id, { lanIp: resolvedIp }).catch(() => {});
				}

				if (online) {
					const baseMsg = typeof res?.latencyMs === 'number' ? t('toast.pingOnline', { name: device.name, ms: res.latencyMs }) : t('toast.pingOnlineNoMs', { name: device.name });
					showToast('ok', ipUpdated && resolvedIp ? `${baseMsg} • IP → ${resolvedIp}` : baseMsg);
				} else {
					showToast('err', t('toast.pingOffline', { name: device.name }));
				}
			} catch (err) {
				showToast('err', err instanceof Error ? err.message : t('toast.pingOffline', { name: device.name }));
			} finally {
				setPingingIds((prev) => ({ ...prev, [device.id]: false }));
			}
		},
		[showToast, state.siteId, t, user]
	);

	const hasPendingActions = Object.keys(pendingActions).length > 0;
	useEffect(() => {
		if (booting) return;
		void runPingBatch();
		const timer = setInterval(
			() => {
				void runPingBatch();
			},
			hasPendingActions ? 3000 : 15000
		);
		return () => clearInterval(timer);
	}, [booting, devices.length, hasPendingActions, runPingBatch]);

	useEffect(() => {
		const isNl = activeLocale === 'nl';
		if (scanning && !scanTaskTokenRef.current) {
			scanTaskTokenRef.current = beginTask(isNl ? 'Netwerk scannen' : 'Scanning network');
		} else if (!scanning && scanTaskTokenRef.current) {
			endTask(scanTaskTokenRef.current);
			scanTaskTokenRef.current = null;
		}
	}, [scanning, activeLocale, beginTask, endTask]);

	const refreshCloudData = useCallback(async () => {
		const isNl = activeLocale === 'nl';
		const [sitesRes, devicesRes, serversRes] = await Promise.all([
			trackTask(() => clientRef.current.listSites(), isNl ? 'Netwerken synchroniseren' : 'Syncing networks'),
			trackTask(() => clientRef.current.listDevices(), isNl ? 'Apparaten synchroniseren' : 'Syncing devices'),
			trackTask(() => clientRef.current.listServers().catch(() => ({ servers: [] as PanelServer[] })), isNl ? 'Panel servers synchroniseren' : 'Syncing Panel servers'),
		]);
		setCloudServers(serversRes.servers);
		const prevById = new Map(loadLocalSites().map((s) => [s.id, s]));
		const mergedSites = sitesRes.sites.map((s) => {
			if ((s.fingerprints?.length ?? 0) > 0) return s;
			const cached = prevById.get(s.id);
			return cached?.fingerprints?.length ? { ...s, fingerprints: cached.fingerprints } : s;
		});
		setSites(mergedSites);
		setDevices((prev) => {
			const merged = mergeRefreshedDevices(prev, devicesRes.devices);
			persistLocalDevices(merged);
			return merged;
		});
		persistLocalSites(mergedSites);
		if (mergedSites.length > 0) {
			setScanSiteId((prev) => prev || mergedSites[0]!.id);
			setNewDevSiteId((prev) => prev || mergedSites[0]!.id);
		}
	}, [activeLocale, trackTask]);

	const mergeLocalIntoCloud = useCallback(async () => {
		const localSites = loadLocalSites();
		const localDevices = loadLocalDevices();

		const { sites: remoteSites } = await clientRef.current.listSites();
		let defaultRemoteSite = remoteSites[0];

		const localToRemoteSiteId = new Map<string, string>();
		for (const ls of localSites) {
			const match = remoteSites.find((rs) => rs.name.toLowerCase() === ls.name.toLowerCase());
			if (match) {
				localToRemoteSiteId.set(ls.id, match.id);
			} else if (ls.id.startsWith('local_')) {
				const { site: created } = await clientRef.current.createSite({
					name: ls.name,
					subnetCidr: ls.subnetCidr,
					broadcastIp: ls.broadcastIp,
				});
				localToRemoteSiteId.set(ls.id, created.id);
				if (!defaultRemoteSite) defaultRemoteSite = created;
			}
		}

		if (!defaultRemoteSite) {
			const { site: created } = await clientRef.current.createSite({ name: 'Home LAN' });
			defaultRemoteSite = created;
		}

		const { devices: remoteDevices } = await clientRef.current.listDevices();
		const remoteMacs = new Set(remoteDevices.map((d) => d.macAddress.toUpperCase()));

		for (const ld of localDevices) {
			if (!ld.id.startsWith('local_')) continue;
			if (remoteMacs.has(ld.macAddress.toUpperCase())) continue;
			const mappedSiteId = localToRemoteSiteId.get(ld.siteId) || defaultRemoteSite.id;
			try {
				await clientRef.current.createDevice({
					siteId: mappedSiteId,
					name: ld.name,
					hostname: ld.hostname,
					kind: ld.kind,
					deviceType: ld.deviceType,
					os: ld.os,
					osVersion: ld.osVersion,
					consolePlatform: ld.consolePlatform,
					psnCredential: ld.psnCredential,
					macAddress: ld.macAddress,
					lanIp: ld.lanIp,
					broadcastIp: ld.broadcastIp,
					tailscaleIp: ld.tailscaleIp,
					sshUser: ld.sshUser,
					sshPort: ld.sshPort,
					rdpPort: ld.rdpPort,
					capabilities: ld.capabilities,
					powerPolicy: ld.powerPolicy,
				});
			} catch {}
		}
	}, []);

	useEffect(() => {
		let unsubAgent = () => {};
		let unsubMax = () => {};
		let unsubCf = () => {};
		async function init() {
			const initialSites = loadLocalSites();
			const initialDevices = loadLocalDevices();
			const initialBtns = loadLocalActionButtons();
			const initialLocale = loadLocalLocalePref();
			setSites(initialSites);
			setDevices(initialDevices);
			setActionButtons(initialBtns);
			setLocalePref(initialLocale);
			if (initialSites[0]) {
				setScanSiteId(initialSites[0].id);
				setNewDevSiteId(initialSites[0].id);
			}

			if (window.pulseDesktop) {
				const [loaded, sysInfo, status, srvStatus, maximized, cfInitial] = await Promise.all([
					window.pulseDesktop.loadState(),
					window.pulseDesktop.getSystemInfo(),
					window.pulseDesktop.getAgentStatus(),
					window.pulseDesktop.getLocalServerStatus(),
					window.pulseDesktop.windowIsMaximized?.() ?? Promise.resolve(false),
					window.pulseDesktop.getCloudflareStatus?.() ?? Promise.resolve({ enabled: false, configured: false, running: false, connected: false, downloading: false }),
				]);
				setState(loaded);
				setCfStatus(cfInitial);
				setCfHostInput(loaded.cloudflareTunnel?.hostname || cfInitial.hostname || '');
				if (loaded.actionButtons) {
					const mergedBtns: ActionButtonsPrefs = {
						ssh: Boolean(loaded.actionButtons.ssh),
						vscode: Boolean(loaded.actionButtons.vscode),
						rdp: Boolean(loaded.actionButtons.rdp),
					};
					setActionButtons(mergedBtns);
					persistLocalActionButtons(mergedBtns);
				}
				if (loaded.locale === 'auto' || loaded.locale === 'en' || loaded.locale === 'nl') {
					setLocalePref(loaded.locale);
					persistLocalLocalePref(loaded.locale);
				}
				setSystemInfo(sysInfo);
				setAgentStatus(status);
				setLocalServer(srvStatus);
				setIsMaximized(Boolean(maximized));
				unsubAgent = window.pulseDesktop.onAgentStatus((next) => setAgentStatus(next));
				unsubMax = window.pulseDesktop.onWindowMaximized?.((next) => setIsMaximized(next)) ?? (() => {});
				unsubCf = window.pulseDesktop.onCloudflareStatus?.((next) => setCfStatus(next)) ?? (() => {});

				clientRef.current.setBaseUrls({
					apiBaseUrl: loaded.apiBaseUrl || DEFAULT_CLOUD_API,
					relayWsUrl: loaded.relayWsUrl || DEFAULT_CLOUD_RELAY,
				});

				// Show cached UI immediately without waiting for network or PowerShell WOL checks
				setBooting(false);

				// Warm detailed Windows WOL NIC status + desktop wallpaper in the background
				void window.pulseDesktop
					.getSystemInfo({ includeWol: true })
					.then((fullSys) => setSystemInfo(fullSys))
					.catch(() => {});
				void window.pulseDesktop
					.getWallpaper?.()
					.then((wp) => {
						if (wp) setLocalWallpaper(wp);
					})
					.catch(() => {});
				void window.pulseDesktop
					.getNetworkFingerprint?.(true)
					.then((fp) => {
						if (fp) setCurrentNetworkFp(fp);
					})
					.catch(() => {});

				if (loaded.authToken) {
					clientRef.current.setToken(loaded.authToken);
					void clientRef.current
						.me()
						.then(async (me) => {
							setUser(me.user);
							await refreshCloudData();
						})
						.catch(() => {})
						.finally(() => setCloudHydrated(true));
				} else {
					setCloudHydrated(true);
				}
				return;
			}
			setCloudHydrated(true);
			setBooting(false);
		}
		void init();
		return () => {
			unsubAgent();
			unsubMax();
			unsubCf();
		};
	}, [refreshCloudData]);

	useEffect(() => {
		if (!localWallpaper) return;
		const localMac = systemInfo?.netInfo?.macAddress?.toUpperCase();
		if (!localMac && !state.deviceId) return;

		setDevices((prev) => {
			let changed = false;
			const next = prev.map((d) => {
				const isThisPc = (state.deviceId && d.id === state.deviceId) || (localMac && d.macAddress.toUpperCase() === localMac);
				if (!isThisPc || d.wallpaperDataUrl === localWallpaper) return d;
				changed = true;
				return { ...d, wallpaperDataUrl: localWallpaper };
			});
			if (changed) persistLocalDevices(next);
			return changed ? next : prev;
		});

		if (user && state.deviceId) {
			const syncKey = `${state.deviceId}:${localWallpaper.length}:${localWallpaper.slice(-24)}`;
			if (syncedWallpaperRef.current !== syncKey) {
				syncedWallpaperRef.current = syncKey;
				void clientRef.current.updateDevice(state.deviceId, { wallpaperDataUrl: localWallpaper }).catch(() => {});
			}
		}
	}, [localWallpaper, systemInfo?.netInfo?.macAddress, state.deviceId, user, devices.length]);

	useEffect(() => {
		if (!window.pulseDesktop?.getNetworkFingerprint) return;
		const pollNetwork = () => {
			void window.pulseDesktop
				?.getNetworkFingerprint?.(true)
				.then((fp) => {
					if (fp) setCurrentNetworkFp(fp);
				})
				.catch(() => {});
		};
		const timer = setInterval(pollNetwork, 15_000);
		window.addEventListener('online', pollNetwork);
		return () => {
			clearInterval(timer);
			window.removeEventListener('online', pollNetwork);
		};
	}, []);

	// Enrich sites with fingerprints from online peer devices in the same site (gatewayMac/ssid/subnet)
	const enrichedSitesForMatch = useMemo<NetworkSite[]>(() => {
		const localMac = systemInfo?.netInfo?.macAddress?.toUpperCase();
		return sites.map((site) => {
			let fps = site.fingerprints ? [...site.fingerprints] : [];
			for (const d of devices) {
				if (d.siteId !== site.id || d.roaming) continue;
				const isThisPc = Boolean(state.deviceId && d.id === state.deviceId) || Boolean(localMac && d.macAddress.toUpperCase() === localMac);
				if (isThisPc) continue;
				const tel = d.telemetry;
				const peerSubnet = tel?.subnetCidr || (d.lanIp && /^\d+\.\d+\.\d+\.\d+$/.test(d.lanIp) ? `${d.lanIp.split('.').slice(0, 3).join('.')}.0/24` : undefined);
				if (tel?.gatewayMac || tel?.ssid || (d.online && peerSubnet)) {
					fps = mergeNetworkFingerprint(fps, {
						...(tel?.gatewayMac ? { gatewayMac: tel.gatewayMac } : {}),
						...(tel?.ssid ? { ssid: tel.ssid } : {}),
						...(peerSubnet ? { subnetCidr: peerSubnet } : {}),
					});
				}
			}
			return fps.length > (site.fingerprints?.length ?? 0) ? { ...site, fingerprints: fps } : site;
		});
	}, [sites, devices, state.deviceId, systemInfo?.netInfo?.macAddress]);

	const currentLocalSiteId = useMemo(() => {
		if (state.roaming) return '';
		const matched = currentNetworkFp ? matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp) : null;
		if (matched) return matched.id;
		if (state.siteId && sites.some((s) => s.id === state.siteId)) return state.siteId;
		return sites[0]?.id || '';
	}, [state.roaming, currentNetworkFp, enrichedSitesForMatch, state.siteId, sites]);

	useEffect(() => {
		if (scanMode === 'local' && currentLocalSiteId) {
			setScanSiteId(currentLocalSiteId);
		}
	}, [scanMode, currentLocalSiteId]);

	// Automatic site switching & Roaming mode (especially for laptops moving between Home, Work, and outside Wi-Fi)
	useEffect(() => {
		if (!cloudHydrated || !currentNetworkFp || sites.length === 0) return;
		const hasFingerprintData = Boolean(currentNetworkFp.gatewayMac || currentNetworkFp.ssid || currentNetworkFp.subnetCidr);
		if (!hasFingerprintData) return;

		const autoEnabled = Boolean(state.autoSiteSwitch);

		const learnSiteOnce = (targetSite: NetworkSite) => {
			const gwMac = currentNetworkFp.gatewayMac?.toUpperCase();
			const alreadyKnown = gwMac && (targetSite.fingerprints || []).some((f) => f.gatewayMac?.toUpperCase() === gwMac);
			const learnKey = `${targetSite.id}:${gwMac || currentNetworkFp.ssid || ''}`;
			if (alreadyKnown || !gwMac || autoLearnedFpRef.current === learnKey) return;
			autoLearnedFpRef.current = learnKey;

			setSites((prev) => {
				const next = prev.map((s) => (s.id === targetSite.id ? { ...s, fingerprints: mergeNetworkFingerprint(s.fingerprints, currentNetworkFp) } : s));
				persistLocalSites(next);
				return next;
			});

			if (user && !targetSite.id.startsWith('local_')) {
				void clientRef.current
					.updateSite(targetSite.id, { addFingerprint: currentNetworkFp })
					.then(({ site }) => {
						setSites((prev) => {
							const merged = (site.fingerprints?.length ?? 0) > 0 ? site : { ...site, fingerprints: mergeNetworkFingerprint(site.fingerprints, currentNetworkFp) };
							const next = prev.map((s) => (s.id === merged.id ? merged : s));
							persistLocalSites(next);
							return next;
						});
					})
					.catch(() => {});
			}
		};

		// For pinned PCs (not roaming, autoSiteSwitch off), automatically teach the pinned site our Gateway MAC once
		if (!autoEnabled) {
			if (state.siteId && !state.roaming) {
				const pinnedSite = sites.find((s) => s.id === state.siteId);
				if (pinnedSite) learnSiteOnce(pinnedSite);
			}
			return;
		}

		const matchedSite = matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp);
		if (matchedSite) {
			const rawSite = sites.find((s) => s.id === matchedSite.id);
			if (rawSite) learnSiteOnce(rawSite);

			if (state.siteId !== matchedSite.id || state.roaming) {
				void (async () => {
					try {
						if (user && state.deviceId) {
							await clientRef.current.updateDevice(state.deviceId, { siteId: matchedSite.id, roaming: false });
						}
						if (window.pulseDesktop) {
							const saved = await window.pulseDesktop.saveState({ siteId: matchedSite.id, roaming: false });
							setState(saved);
						} else {
							setState((prev) => ({ ...prev, siteId: matchedSite.id, roaming: false }));
						}
						setDevices((prev) => prev.map((d) => (state.deviceId && d.id === state.deviceId ? { ...d, siteId: matchedSite.id, roaming: false } : d)));
					} catch {}
				})();
			}
			return;
		}

		// Never enter Roaming if NO site has any learned fingerprint or subnet yet
		const anyKnownSiteFingerprint = enrichedSitesForMatch.some((s) => (s.fingerprints?.length ?? 0) > 0 || Boolean(s.subnetCidr));
		if (!anyKnownSiteFingerprint) {
			if (state.roaming) {
				void (async () => {
					try {
						if (user && state.deviceId) {
							await clientRef.current.updateDevice(state.deviceId, { roaming: false });
						}
						if (window.pulseDesktop) {
							const saved = await window.pulseDesktop.saveState({ roaming: false });
							setState(saved);
						} else {
							setState((prev) => ({ ...prev, roaming: false }));
						}
						setDevices((prev) => prev.map((d) => (state.deviceId && d.id === state.deviceId ? { ...d, roaming: false } : d)));
					} catch {}
				})();
			}
			return;
		}

		if (!state.roaming) {
			void (async () => {
				try {
					if (user && state.deviceId) {
						await clientRef.current.updateDevice(state.deviceId, { roaming: true });
					}
					if (window.pulseDesktop) {
						const saved = await window.pulseDesktop.saveState({ roaming: true });
						setState(saved);
					} else {
						setState((prev) => ({ ...prev, roaming: true }));
					}
					setDevices((prev) => prev.map((d) => (state.deviceId && d.id === state.deviceId ? { ...d, roaming: true } : d)));
				} catch {}
			})();
		}
	}, [cloudHydrated, currentNetworkFp, sites, enrichedSitesForMatch, state.autoSiteSwitch, state.siteId, state.roaming, state.deviceId, user]);

	useEffect(() => {
		if (!user || !state.relayWsUrl) return;
		return clientRef.current.connectRealtime(
			(msg) => {
				if (msg.type === 'presence:snapshot') {
					const map = new Map(msg.devices.map((p) => [p.deviceId, p]));
					setDevices((prev) =>
						prev.map((d) => {
							const p = map.get(d.id);
							if (!p) return d.kind === 'managed' ? { ...d, online: false } : d;
							return {
								...d,
								siteId: d.autoSiteSwitch ? p.siteId || d.siteId : d.siteId,
								online: p.online,
								roaming: Boolean(p.roaming ?? p.telemetry?.roaming),
								appVersion: p.appVersion ?? d.appVersion,
								lastSeenAt: p.lastSeenAt,
								telemetry: p.telemetry ?? d.telemetry,
								lanIp: p.telemetry?.lanIp ?? d.lanIp,
								tailscaleIp: p.telemetry?.tailscaleIp ?? d.tailscaleIp,
								broadcastIp: p.telemetry?.broadcastIp ?? d.broadcastIp,
							};
						})
					);
				} else if (msg.type === 'presence:update') {
					const p = msg.device;
					setDevices((prev) =>
						prev.map((d) =>
							d.id === p.deviceId
								? {
										...d,
										siteId: d.autoSiteSwitch ? p.siteId || d.siteId : d.siteId,
										online: p.online,
										roaming: Boolean(p.roaming ?? p.telemetry?.roaming),
										lastSeenAt: p.lastSeenAt,
										telemetry: p.telemetry ?? d.telemetry,
										lanIp: p.telemetry?.lanIp ?? d.lanIp,
										tailscaleIp: p.telemetry?.tailscaleIp ?? d.tailscaleIp,
										broadcastIp: p.telemetry?.broadcastIp ?? d.broadcastIp,
									}
								: d
						)
					);
				} else if (msg.type === 'server:presence:snapshot') {
					const byId = new Map(msg.servers.map((s) => [s.serverId, s]));
					setCloudServers((prev) =>
						prev.map((srv) => {
							const p = byId.get(srv.id);
							return p
								? {
										...srv,
										online: p.online,
										lastSeenAt: p.lastSeenAt,
										appVersion: p.appVersion ?? srv.appVersion,
										panelPort: p.panelPort ?? srv.panelPort,
										panelPublicUrl: p.panelPublicUrl ?? srv.panelPublicUrl,
										hostIp: p.hostIp ?? srv.hostIp,
										lanIp: p.lanIp ?? srv.lanIp,
										telemetry: p.telemetry ?? srv.telemetry,
									}
								: { ...srv, online: false };
						})
					);
				} else if (msg.type === 'server:presence:update') {
					const p = msg.server;
					setCloudServers((prev) =>
						prev.map((srv) =>
							srv.id === p.serverId
								? {
										...srv,
										online: p.online,
										lastSeenAt: p.lastSeenAt,
										appVersion: p.appVersion ?? srv.appVersion,
										panelPort: p.panelPort ?? srv.panelPort,
										panelPublicUrl: p.panelPublicUrl ?? srv.panelPublicUrl,
										hostIp: p.hostIp ?? srv.hostIp,
										lanIp: p.lanIp ?? srv.lanIp,
										telemetry: p.telemetry ?? srv.telemetry,
									}
								: srv
						)
					);
				}
			},
			(connected) => setRealtimeConnected(connected),
			state.relayWsUrl
		);
	}, [user, state.relayWsUrl]);

	const handleCloudAuthSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setAuthError(null);
		if (username.trim().length < 2) {
			setAuthError(t('modal.usernameTooShort'));
			return;
		}
		if (authMode === 'register' && !getPasswordChecks(password).valid) {
			setAuthError(t('modal.passwordTooShort'));
			return;
		}
		if (authMode === 'register' && !acceptedTerms) {
			setAuthError(t('legal.mustAgreeTerms'));
			return;
		}
		setAuthLoading(true);
		try {
			const targetApi = DEFAULT_CLOUD_API;
			const targetRelay = DEFAULT_CLOUD_RELAY;

			clientRef.current.setBaseUrls({ apiBaseUrl: targetApi, relayWsUrl: targetRelay });

			const res = authMode === 'login' ? await clientRef.current.login({ username, password }) : await clientRef.current.register({ username, password, displayName: username });

			const saved = window.pulseDesktop
				? await window.pulseDesktop.saveState({
						apiBaseUrl: targetApi,
						relayWsUrl: targetRelay,
						authToken: res.token,
						userId: res.user.id,
						username: res.user.username,
					})
				: { ...state, apiBaseUrl: targetApi, relayWsUrl: targetRelay, authToken: res.token, userId: res.user.id, username: res.user.username };

			setState(saved);
			setUser(res.user);
			await mergeLocalIntoCloud();
			await refreshCloudData();
			setShowSyncModal(false);
			setPassword('');
			showToast('ok', t('toast.cloudSynced', { username: res.user.username }));
		} catch (err) {
			setAuthError(err instanceof Error ? err.message : 'Cloud connection failed');
		} finally {
			setAuthLoading(false);
		}
	};

	const handleDisconnectCloud = async () => {
		if (window.pulseDesktop) await window.pulseDesktop.clearAuth();
		clientRef.current.setToken(null);
		setUser(null);
		showToast('ok', t('toast.cloudDisconnected'));
	};

	const handleCreateSite = async (name: string): Promise<NetworkSite> => {
		const trimmed = name.trim();
		if (user) {
			const { site } = await clientRef.current.createSite({ name: trimmed });
			setSites((prev) => {
				const next = [...prev, site];
				persistLocalSites(next);
				return next;
			});
			return site;
		}
		const now = new Date().toISOString();
		const localSite: NetworkSite = {
			id: makeLocalId('site'),
			userId: 'local',
			name: trimmed,
			slug: trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
			createdAt: now,
			updatedAt: now,
		};
		setSites((prev) => {
			const next = [...prev, localSite];
			persistLocalSites(next);
			return next;
		});
		return localSite;
	};

	const requestDeleteSite = (site: NetworkSite) => {
		setConfirmDialog({
			title: t('common.delete'),
			message: `${site.name} (${t('common.network').toLowerCase()}) definitief verwijderen?`,
			confirmLabel: t('common.delete'),
			danger: true,
			onConfirm: async () => {
				setConfirmDialog(null);
				try {
					if (user && !site.id.startsWith('local_')) {
						await clientRef.current.deleteSite(site.id);
					}
					setSites((prev) => {
						const next = prev.filter((s) => s.id !== site.id);
						persistLocalSites(next);
						return next;
					});
					if (selectedSiteId === site.id) setSelectedSiteId('all');
					showToast('ok', `${site.name} verwijderd`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Delete failed');
				}
			},
		});
	};

	const handleRenameSite = async (siteId: string, newName: string) => {
		const trimmed = newName.trim();
		if (!trimmed) return;
		try {
			if (user && !siteId.startsWith('local_')) {
				const { site } = await clientRef.current.updateSite(siteId, { name: trimmed });
				setSites((prev) => {
					const next = prev.map((s) => (s.id === siteId ? site : s));
					persistLocalSites(next);
					return next;
				});
			} else {
				const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'site';
				setSites((prev) => {
					const next = prev.map((s) => (s.id === siteId ? { ...s, name: trimmed, slug, updatedAt: new Date().toISOString() } : s));
					persistLocalSites(next);
					return next;
				});
			}
			showToast('ok', t('toast.settingSaved'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Rename failed');
		}
	};

	const handleLearnCurrentNetwork = async (siteId: string) => {
		const fp = (await window.pulseDesktop?.getNetworkFingerprint?.(true).catch(() => null)) || currentNetworkFp;
		if (!fp || (!fp.gatewayMac && !fp.ssid && !fp.subnetCidr)) {
			showToast('err', 'Could not detect current router/Wi-Fi fingerprint');
			return;
		}
		setCurrentNetworkFp(fp);
		try {
			if (user && !siteId.startsWith('local_')) {
				const { site } = await clientRef.current.updateSite(siteId, { addFingerprint: fp });
				setSites((prev) => {
					const next = prev.map((s) => (s.id === siteId ? site : s));
					persistLocalSites(next);
					return next;
				});
			} else {
				setSites((prev) => {
					const next = prev.map((s) => (s.id === siteId ? { ...s, fingerprints: mergeNetworkFingerprint(s.fingerprints, fp) } : s));
					persistLocalSites(next);
					return next;
				});
			}
			if (state.roaming || state.siteId !== siteId) {
				if (user && state.deviceId) {
					await clientRef.current.updateDevice(state.deviceId, { siteId, roaming: false }).catch(() => {});
				}
				if (window.pulseDesktop) {
					const saved = await window.pulseDesktop.saveState({ siteId, roaming: false });
					setState(saved);
				}
			}
			showToast('ok', t('toast.settingSaved'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to link network');
		}
	};

	const handleToggleAutoSiteSwitch = async (nextVal: boolean) => {
		setState((prev) => ({ ...prev, autoSiteSwitch: nextVal, ...(!nextVal ? { roaming: false } : {}) }));
		try {
			const tasks: Array<Promise<unknown>> = [];
			if (nextVal && state.siteId && !state.roaming && currentNetworkFp && !matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp)) {
				tasks.push(handleLearnCurrentNetwork(state.siteId));
			}
			if (user && state.deviceId) {
				tasks.push(clientRef.current.updateDevice(state.deviceId, { autoSiteSwitch: nextVal, ...(!nextVal ? { roaming: false } : {}) }));
			}
			if (window.pulseDesktop) {
				tasks.push(window.pulseDesktop.saveState({ autoSiteSwitch: nextVal, ...(!nextVal ? { roaming: false } : {}) }).then((saved) => setState(saved)));
			}
			await Promise.all(tasks);
			showToast('ok', t('toast.settingSaved'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Update failed');
		}
	};

	const handleSaveDevice = async (input: {
		siteId: string;
		name: string;
		hostname?: string;
		kind: 'managed' | 'generic';
		deviceType: DeviceType;
		os: DeviceOs;
		osVersion?: string;
		consolePlatform?: ConsolePlatform;
		psnCredential?: string;
		macAddress: string;
		lanIp?: string;
		broadcastIp?: string;
		capabilities?: Device['capabilities'];
		powerPolicy?: Device['powerPolicy'];
	}): Promise<Device> => {
		const normalizedMac = normalizeMacAddress(input.macAddress);
		if (user) {
			const { device } = await clientRef.current.createDevice({
				siteId: input.siteId,
				name: input.name,
				hostname: input.hostname,
				kind: input.kind,
				deviceType: input.deviceType,
				os: input.os,
				osVersion: input.osVersion,
				consolePlatform: input.consolePlatform,
				psnCredential: input.psnCredential,
				macAddress: normalizedMac,
				lanIp: input.lanIp,
				broadcastIp: input.broadcastIp,
				sshPort: 22,
				rdpPort: 3389,
				capabilities: input.capabilities,
				powerPolicy: input.powerPolicy,
			});
			setDevices((prev) => {
				const next = [...prev, device];
				persistLocalDevices(next);
				return next;
			});
			return device;
		}
		const now = new Date().toISOString();
		const localDevice: Device = {
			id: makeLocalId('dev'),
			userId: 'local',
			siteId: input.siteId,
			name: input.name,
			hostname: input.hostname,
			kind: input.kind,
			deviceType: input.deviceType,
			os: input.os,
			osVersion: input.osVersion,
			consolePlatform: input.consolePlatform,
			psnCredential: input.psnCredential,
			macAddress: normalizedMac,
			lanIp: input.lanIp,
			broadcastIp: input.broadcastIp,
			sshPort: 22,
			rdpPort: 3389,
			capabilities: input.capabilities || { wolBridge: false, lanScanner: false, remotePower: false, autostart: false, wolConfigured: false },
			powerPolicy: input.powerPolicy || getDefaultPowerPolicy(input.deviceType),
			online: input.kind === 'managed',
			lastSeenAt: input.kind === 'managed' ? now : null,
			telemetry: null,
			createdAt: now,
			updatedAt: now,
		};
		setDevices((prev) => {
			const next = [...prev, localDevice];
			persistLocalDevices(next);
			return next;
		});
		return localDevice;
	};

	const requestDeleteDevice = (device: Device) => {
		setConfirmDialog({
			title: t('devices.deleteTitle'),
			message: t('devices.deleteMessage', { name: device.name, mac: device.macAddress }),
			confirmLabel: t('common.delete'),
			danger: true,
			onConfirm: async () => {
				setConfirmDialog(null);
				try {
					if (user && !device.id.startsWith('local_')) {
						await clientRef.current.deleteDevice(device.id);
					}
					setDevices((prev) => {
						const next = prev.filter((d) => d.id !== device.id);
						persistLocalDevices(next);
						return next;
					});
					showToast('ok', t('toast.deviceDeleted', { name: device.name }));
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : t('common.delete'));
				}
			},
		});
	};

	const handleWizardComplete = async (payload: WizardCompletionPayload) => {
		if (!systemInfo) return;
		const mac = systemInfo.netInfo?.macAddress || '00:00:00:00:00:01';

		if (user) {
			const enrolled = await clientRef.current.enrollDevice({
				deviceId: state.deviceId,
				siteId: payload.siteId,
				name: payload.deviceName,
				hostname: systemInfo.osInfo.hostname,
				deviceType: payload.deviceType,
				os: systemInfo.osInfo.os,
				osVersion: systemInfo.osInfo.osVersion,
				macAddress: mac,
				lanIp: systemInfo.netInfo?.lanIp,
				broadcastIp: systemInfo.netInfo?.broadcastIp,
				sshPort: 22,
				rdpPort: 3389,
				capabilities: payload.capabilities,
				powerPolicy: payload.powerPolicy,
				autoSiteSwitch: payload.deviceType === 'laptop',
				networkFingerprint: currentNetworkFp || undefined,
				wallpaperDataUrl: localWallpaper || undefined,
			});

			const nextRelay = enrolled.relayUrl || state.relayWsUrl;
			const saved = window.pulseDesktop
				? await window.pulseDesktop.saveState({
						deviceId: enrolled.device.id,
						deviceToken: enrolled.deviceToken,
						siteId: enrolled.device.siteId,
						deviceName: enrolled.device.name,
						deviceType: enrolled.device.deviceType,
						capabilities: enrolled.device.capabilities,
						powerPolicy: enrolled.device.powerPolicy,
						autoSiteSwitch: payload.deviceType === 'laptop',
						roaming: false,
						relayWsUrl: nextRelay,
						startHidden: payload.startHidden,
						wizardCompleted: true,
					})
				: state;

			setState(saved);
			setShowWizard(false);
			await refreshCloudData();
			showToast('ok', t('toast.enrolledCloud', { name: enrolled.device.name }));
			return;
		}

		const saved = window.pulseDesktop
			? await window.pulseDesktop.saveState({
					siteId: payload.siteId,
					deviceName: payload.deviceName,
					deviceType: payload.deviceType,
					capabilities: payload.capabilities,
					powerPolicy: payload.powerPolicy,
					startHidden: payload.startHidden,
					wizardCompleted: true,
				})
			: {
					...state,
					siteId: payload.siteId,
					deviceName: payload.deviceName,
					deviceType: payload.deviceType,
					capabilities: payload.capabilities,
					powerPolicy: payload.powerPolicy,
					startHidden: payload.startHidden,
					wizardCompleted: true,
				};
		setState(saved);

		const existing = devices.find((d) => d.macAddress.toUpperCase() === mac.toUpperCase());
		if (!existing) {
			await handleSaveDevice({
				siteId: payload.siteId,
				name: payload.deviceName,
				hostname: systemInfo.osInfo.hostname,
				kind: 'managed',
				deviceType: payload.deviceType,
				os: systemInfo.osInfo.os,
				osVersion: systemInfo.osInfo.osVersion,
				macAddress: mac,
				lanIp: systemInfo.netInfo?.lanIp,
				broadcastIp: systemInfo.netInfo?.broadcastIp,
				capabilities: payload.capabilities,
				powerPolicy: payload.powerPolicy,
			});
		} else {
			setDevices((prev) => {
				const next = prev.map((d) =>
					d.id === existing.id
						? {
								...d,
								siteId: payload.siteId,
								name: payload.deviceName,
								kind: 'managed' as const,
								deviceType: payload.deviceType,
								capabilities: payload.capabilities,
								powerPolicy: payload.powerPolicy,
								online: true,
								updatedAt: new Date().toISOString(),
							}
						: d
				);
				persistLocalDevices(next);
				return next;
			});
		}

		setShowWizard(false);
		showToast('ok', t('toast.enrolledLocal', { name: payload.deviceName }));
	};

	const handleWake = async (device: Device, preferLocal: boolean) => {
		const startWakeTracking = () => {
			setPendingActions((prev) => ({
				...prev,
				[device.id]: { action: 'wake', name: device.name, phase: 'starting', startedAt: Date.now() },
			}));
			showToast('pending', t('action.wakePending', { name: device.name }));
			if (!window.pulseDesktop) return;
			setTimeout(() => void runPingBatch([device]), 6_000);
			setTimeout(() => void runPingBatch([device]), 16_000);
		};
		try {
			if (device.consolePlatform === 'ps3') {
				showToast('err', 'PS3 ondersteunt geen Wake-on-LAN via netwerk (gebruik controller of powerknop).');
				return;
			}
			if (device.consolePlatform === 'ps4' || device.consolePlatform === 'ps5') {
				if ((!user || preferLocal) && window.pulseDesktop && device.lanIp) {
					await window.pulseDesktop.wakeConsole({
						ip: device.lanIp,
						consolePlatform: device.consolePlatform,
						psnCredential: device.psnCredential,
					});
					startWakeTracking();
					return;
				}
				if (!user) {
					showToast('err', t('toast.wakeNeedsElectron'));
					return;
				}
				await clientRef.current.wakeDevice(device, { preferLocal: false });
				startWakeTracking();
				return;
			}
			if (!user || preferLocal) {
				if (window.pulseDesktop) {
					await window.pulseDesktop.sendLocalWol(device.macAddress, device.broadcastIp);
					startWakeTracking();
					return;
				}
			}
			if (!user) {
				showToast('err', t('toast.wakeNeedsElectron'));
				return;
			}
			await clientRef.current.wakeDevice(device, { preferLocal });
			startWakeTracking();
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Wake failed');
		}
	};

	const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({});

	const requestRemoteUpdate = (device: Device) => {
		if (!user) {
			showToast('err', t('toast.powerNeedsCloud'));
			return;
		}
		setConfirmDialog({
			title: `Update ${device.name}`,
			message: `Pull latest Xernerx Pulse on headless server "${device.name}", rebuild, and restart the service?`,
			confirmLabel: 'Update & Restart',
			onConfirm: async () => {
				setConfirmDialog(null);
				setUpdatingIds((prev) => ({ ...prev, [device.id]: true }));
				showToast('pending', `Checking & updating ${device.name}...`);
				try {
					const res = await clientRef.current.triggerDeviceUpdate(device.id);
					showToast('ok', res.message || `Update triggered on ${device.name}`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Remote update failed');
				} finally {
					setUpdatingIds((prev) => ({ ...prev, [device.id]: false }));
				}
			},
		});
	};

	const requestPower = (device: Device, action: PowerAction) => {
		const isPs3 = device.consolePlatform === 'ps3';
		const isSameSite = !user || !state.siteId || device.siteId === state.siteId;
		if (!user && !isPs3) {
			showToast('err', t('toast.powerNeedsCloud'));
			return;
		}
		if (isPs3 && action === 'sleep') {
			return;
		}
		setConfirmDialog({
			title: t('devices.powerConfirmTitle', { action: action.toUpperCase() }),
			message: t('devices.powerConfirmMessage', { action: action.toUpperCase(), name: device.name }),
			confirmLabel: action.toUpperCase(),
			danger: action === 'shutdown',
			onConfirm: async () => {
				setConfirmDialog(null);
				const pendingMsg =
					action === 'shutdown'
						? t('action.shutdownPending', { name: device.name })
						: action === 'sleep'
							? t('action.sleepPending', { name: device.name })
							: t('action.restartPending', { name: device.name });
				setPendingActions((prev) => ({
					...prev,
					[device.id]: { action, name: device.name, phase: 'starting', startedAt: Date.now() },
				}));
				showToast('pending', pendingMsg);
				try {
					if (isPs3 && isSameSite && window.pulseDesktop && device.lanIp) {
						await window.pulseDesktop.powerConsole({ ip: device.lanIp, consolePlatform: 'ps3', action: action === 'restart' ? 'restart' : 'shutdown' });
					} else {
						await clientRef.current.sendPowerAction(device.id, action);
					}
					if (isPs3) {
						setTimeout(() => void runPingBatch([device]), 5_000);
					}
				} catch (err) {
					setPendingActions((prev) => {
						const next = { ...prev };
						delete next[device.id];
						return next;
					});
					showToast('err', err instanceof Error ? err.message : 'Power error');
				}
			},
		});
	};

	const handleRunScan = async () => {
		const trimmedSubnet = scanSubnet.trim();
		let parsedSubnetLabel: string | null = null;
		if (trimmedSubnet) {
			const parsed = parseIpRangeInput(trimmedSubnet);
			if (!parsed.ok) {
				showToast('err', parsed.error);
				return;
			}
			parsedSubnetLabel = parsed.label;
		}

		setScanning(true);
		setScanResults([]);
		setLastScannedSubnet(parsedSubnetLabel);
		try {
			let liveFound: DiscoveredLanDevice[] = [];
			let knownSiteIdForOffline: string | null = null;
			const localMac = systemInfo?.netInfo?.macAddress?.toUpperCase();
			const excludeMacs = new Set<string>(localMac ? [localMac] : []);

			if (scanMode === 'local' && window.pulseDesktop) {
				liveFound = await window.pulseDesktop.scanLocalLan(trimmedSubnet ? { subnet: trimmedSubnet } : undefined);
				// Include dead/offline known devices when scanning the site's default LAN (not roaming or scanning a different custom subnet)
				const activeSite = !state.roaming
					? (currentNetworkFp ? matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp) : null) ||
						siteById.get(state.siteId || '') ||
						siteById.get(scanSiteId) ||
						null
					: null;
				const matchesSiteSubnet = !parsedSubnetLabel || (activeSite?.subnetCidr && parsedSubnetLabel === activeSite.subnetCidr);
				if (activeSite && matchesSiteSubnet) {
					knownSiteIdForOffline = activeSite.id;
				}
			} else if (scanMode === 'remote') {
				if (!user) {
					showToast('err', t('toast.remoteScanNeedsCloud'));
					return;
				}
				if (scanSiteId) {
					const res = await clientRef.current.scanSite(scanSiteId, trimmedSubnet || undefined);
					liveFound = res.devices;
					const targetSiteObj = siteById.get(scanSiteId);
					const matchesSiteSubnet = !parsedSubnetLabel || (targetSiteObj?.subnetCidr && parsedSubnetLabel === targetSiteObj.subnetCidr);
					if (matchesSiteSubnet) {
						knownSiteIdForOffline = scanSiteId;
					}
				}
			}

			const allSavedMacs = new Set(devices.map((d) => d.macAddress.toUpperCase()));
			const siteDevices = knownSiteIdForOffline ? devices.filter((d) => d.siteId === knownSiteIdForOffline) : [];
			const found = mergeOfflineKnownDevices(liveFound, siteDevices, { allSavedMacs, excludeMacs });

			setScanResults(found);

			// Automatically refresh stored LAN IPs for any live saved devices with a real MAC that moved after DHCP
			const ipByMac = new Map(
				liveFound
					.filter((item) => item.ip && !isSyntheticRoutedMac(item.macAddress))
					.map((item) => [item.macAddress.toUpperCase(), item.ip])
			);
			if (ipByMac.size > 0) {
				const cloudSyncs: Array<{ id: string; lanIp: string }> = [];
				setDevices((prev) => {
					let changed = false;
					const next = prev.map((d) => {
						const freshIp = ipByMac.get(d.macAddress.toUpperCase());
						if (!freshIp || freshIp === d.lanIp) return d;
						changed = true;
						if (user && !d.id.startsWith('local_')) {
							cloudSyncs.push({ id: d.id, lanIp: freshIp });
						}
						return { ...d, lanIp: freshIp };
					});
					if (changed) persistLocalDevices(next);
					return changed ? next : prev;
				});
				for (const upd of cloudSyncs) {
					void clientRef.current.updateDevice(upd.id, { lanIp: upd.lanIp }).catch(() => {});
				}
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Scan failed');
		} finally {
			setScanning(false);
		}
	};

	const handleSaveScanned = async (item: DiscoveredLanDevice) => {
		const targetSite = (scanMode === 'local' ? currentLocalSiteId : scanSiteId) || state.siteId || sites[0]?.id;
		if (!targetSite) {
			showToast('err', t('toast.createSiteFirst'));
			return;
		}
		if (item.kind === 'generic') {
			setNewDevSiteId(targetSite);
			setNewDevName(item.hostname || `Device ${item.ip}`);
			setNewDevMac(item.macAddress);
			setNewDevIp(item.ip);
			setNewDevType(item.deviceTypeHint || 'other');
			setNewDevOs(item.osHint || 'unknown');
			setNewDevConsolePlatform(item.consolePlatformHint || 'ps4');
			setNewDevPsnCred('');
			setShowAddDevice(true);
			return;
		}
		try {
			const device = await handleSaveDevice({
				siteId: targetSite,
				name: item.hostname || item.ip,
				hostname: item.hostname,
				kind: item.kind,
				deviceType: item.deviceTypeHint || 'other',
				os: item.osHint || 'unknown',
				osVersion: item.osVersionHint,
				macAddress: item.macAddress,
				lanIp: item.ip,
			});
			setScanResults((prev) => prev.map((x) => (x.macAddress === item.macAddress ? { ...x, alreadySaved: true } : x)));
			showToast('ok', user ? t('toast.deviceSavedCloud', { name: device.name }) : t('toast.deviceSavedLocal', { name: device.name }));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Save failed');
		}
	};

	const handleEditDeviceSave = async (device: Device, patch: UpdateDeviceInput) => {
		const isConsoleAfter = (patch.deviceType ?? device.deviceType) === 'console';
		let updated: Device = {
			...device,
			siteId: patch.siteId ?? device.siteId,
			name: patch.name ?? device.name,
			macAddress: patch.macAddress ?? device.macAddress,
			lanIp: patch.lanIp !== undefined ? patch.lanIp : device.lanIp,
			deviceType: patch.deviceType ?? device.deviceType,
			os: patch.os ?? device.os,
			roaming: patch.roaming ?? device.roaming,
			consolePlatform: isConsoleAfter ? patch.consolePlatform ?? device.consolePlatform : undefined,
			psnCredential: isConsoleAfter ? patch.psnCredential ?? device.psnCredential : undefined,
			updatedAt: new Date().toISOString(),
		};
		if (user && !device.id.startsWith('local_')) {
			const res = await clientRef.current.updateDevice(device.id, patch);
			updated = { ...updated, ...res.device, online: device.online, telemetry: device.telemetry };
		}
		setDevices((prev) => {
			const next = prev.map((d) => (d.id === device.id ? updated : d));
			persistLocalDevices(next);
			return next;
		});
		if (patch.siteId && state.deviceId && device.id === state.deviceId && patch.siteId !== state.siteId) {
			if (window.pulseDesktop) {
				const saved = await window.pulseDesktop.saveState({ siteId: patch.siteId, roaming: false });
				setState(saved);
			} else {
				setState((prev) => ({ ...prev, siteId: patch.siteId, roaming: false }));
			}
		}
		showToast('ok', user ? t('toast.deviceSavedCloud', { name: updated.name }) : t('toast.deviceSavedLocal', { name: updated.name }));
	};

	const handleAddDeviceSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const targetSite = newDevSiteId || sites[0]?.id;
		if (!targetSite) return;
		const isConsole = newDevType === 'console' || newDevOs === 'playstation';
		try {
			const dev = await handleSaveDevice({
				siteId: targetSite,
				name: newDevName.trim(),
				kind: 'generic',
				deviceType: isConsole ? 'console' : newDevType,
				os: isConsole ? 'playstation' : newDevOs,
				consolePlatform: isConsole ? newDevConsolePlatform : undefined,
				psnCredential: isConsole && newDevConsolePlatform !== 'ps3' && newDevPsnCred.trim() ? newDevPsnCred.trim() : undefined,
				macAddress: newDevMac.trim(),
				lanIp: newDevIp.trim() || undefined,
			});
			setScanResults((prev) => prev.map((x) => (x.macAddress.toUpperCase() === dev.macAddress.toUpperCase() ? { ...x, alreadySaved: true } : x)));
			setNewDevName('');
			setNewDevMac('');
			setNewDevIp('');
			setNewDevPsnCred('');
			setShowAddDevice(false);
			showToast('ok', user ? t('toast.deviceSavedCloud', { name: dev.name }) : t('toast.deviceSavedLocal', { name: dev.name }));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : t('toast.checkMac'));
		}
	};

	const handleTogglePermission = async (field: 'wolBridge' | 'remotePower' | 'autostart', nextVal: boolean) => {
		const startHiddenPref = state.startHidden ?? systemInfo?.startHidden ?? true;
		const nextCaps = {
			wolBridge: state.capabilities?.wolBridge ?? false,
			lanScanner: state.capabilities?.lanScanner ?? false,
			remotePower: state.capabilities?.remotePower ?? false,
			autostart: state.capabilities?.autostart ?? false,
			wolConfigured: state.capabilities?.wolConfigured ?? false,
			[field]: nextVal,
			...(field === 'wolBridge' ? { lanScanner: nextVal } : {}),
		};
		// Optimistic UI update so toggles feel instant
		setState((prev) => ({ ...prev, capabilities: nextCaps }));
		if (field === 'autostart') {
			setSystemInfo((prev) => (prev ? { ...prev, autostartEnabled: nextVal } : prev));
		}
		try {
			const tasks: Array<Promise<unknown>> = [];
			if (field === 'autostart' && window.pulseDesktop) {
				tasks.push(window.pulseDesktop.setAutostart(nextVal, startHiddenPref));
			}
			if (user && state.deviceId) {
				tasks.push(clientRef.current.updateDevice(state.deviceId, { capabilities: nextCaps }));
			}
			if (window.pulseDesktop) {
				tasks.push(window.pulseDesktop.saveState({ capabilities: nextCaps }).then((saved) => setState(saved)));
			}
			await Promise.all(tasks);
			showToast('ok', t('toast.settingSaved'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Update failed');
		}
	};

	const handleToggleSilentLaunch = async (nextHidden: boolean) => {
		const autostartActive = Boolean(state.capabilities?.autostart ?? systemInfo?.autostartEnabled);
		const enableAutostartToo = nextHidden && !autostartActive;
		const finalAutostart = autostartActive || enableAutostartToo;
		const nextCaps = enableAutostartToo
			? {
					wolBridge: state.capabilities?.wolBridge ?? false,
					lanScanner: state.capabilities?.lanScanner ?? false,
					remotePower: state.capabilities?.remotePower ?? false,
					autostart: true,
					wolConfigured: state.capabilities?.wolConfigured ?? false,
				}
			: state.capabilities;

		// Optimistic UI update so toggle responds immediately
		setState((prev) => ({
			...prev,
			startHidden: nextHidden,
			...(nextCaps ? { capabilities: nextCaps } : {}),
		}));
		setSystemInfo((prev) => (prev ? { ...prev, startHidden: nextHidden, autostartEnabled: finalAutostart } : prev));

		try {
			if (window.pulseDesktop) {
				const tasks: Array<Promise<unknown>> = [];
				if (finalAutostart) {
					tasks.push(window.pulseDesktop.setAutostart(true, nextHidden));
				}
				if (enableAutostartToo && user && state.deviceId && nextCaps) {
					tasks.push(clientRef.current.updateDevice(state.deviceId, { capabilities: nextCaps }));
				}
				tasks.push(
					window.pulseDesktop
						.saveState({
							startHidden: nextHidden,
							...(nextCaps ? { capabilities: nextCaps } : {}),
						})
						.then((saved) => setState(saved))
				);
				await Promise.all(tasks);
			}
			showToast('ok', t('toast.settingSaved'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Update failed');
		}
	};

	const handleSaveCloudflareTunnel = async (forceEnable?: boolean) => {
		if (!window.pulseDesktop?.configureCloudflareTunnel) return;
		const trimmedToken = cfTokenInput.trim();
		const trimmedHost = cfHostInput
			.trim()
			.replace(/^(https?|rdp):\/\//i, '')
			.replace(/\/.*$/, '');
		const hasToken = Boolean(trimmedToken || cfStatus.configured);
		const nextEnabled = forceEnable !== undefined ? forceEnable : hasToken ? true : cfStatus.enabled;

		if (nextEnabled && !hasToken) {
			showToast('err', t('cf.needsToken'));
			return;
		}

		setCfBusy(true);
		try {
			const nextStatus = await window.pulseDesktop.configureCloudflareTunnel({
				enabled: nextEnabled,
				...(trimmedToken ? { token: trimmedToken } : {}),
				hostname: trimmedHost,
			});
			setCfStatus(nextStatus);
			if (trimmedToken) setCfTokenInput('');

			// Automatically sync this machine's Remote RDP hostname so RDP button works immediately
			if (trimmedHost) {
				const localMac = systemInfo?.netInfo?.macAddress?.toUpperCase();
				const selfDevice = devices.find((d) => (state.deviceId && d.id === state.deviceId) || (localMac && d.macAddress.toUpperCase() === localMac));
				if (selfDevice && (selfDevice.rdpHost !== trimmedHost || selfDevice.rdpMode !== 'cloudflare')) {
					await handleSaveRemoteRdp(selfDevice, {
						rdpHost: trimmedHost,
						rdpPort: selfDevice.rdpPort || 3389,
						rdpMode: 'cloudflare',
					});
				}
			}

			if (nextStatus.lastError) {
				showToast('err', nextStatus.lastError);
			} else if (nextEnabled) {
				showToast('ok', t('cf.startedToast'));
			} else {
				showToast('ok', t('cf.savedToast'));
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to update Cloudflare Tunnel');
		} finally {
			setCfBusy(false);
		}
	};

	const handleToggleCloudflareTunnel = async (nextEnabled: boolean) => {
		if (!window.pulseDesktop?.configureCloudflareTunnel) return;
		if (nextEnabled && !cfStatus.configured && !cfTokenInput.trim()) {
			showToast('err', t('cf.needsToken'));
			return;
		}
		setCfBusy(true);
		try {
			const nextStatus = await window.pulseDesktop.configureCloudflareTunnel({
				enabled: nextEnabled,
				...(cfTokenInput.trim() ? { token: cfTokenInput.trim() } : {}),
				hostname: cfHostInput.trim(),
			});
			setCfStatus(nextStatus);
			if (cfTokenInput.trim()) setCfTokenInput('');
			showToast('ok', nextEnabled ? t('cf.startedToast') : t('cf.stoppedToast'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Cloudflare Tunnel error');
		} finally {
			setCfBusy(false);
		}
	};

	const handleClearCloudflareTunnel = async () => {
		if (!window.pulseDesktop?.configureCloudflareTunnel) return;
		setCfBusy(true);
		try {
			const nextStatus = await window.pulseDesktop.configureCloudflareTunnel({
				enabled: false,
				clearToken: true,
				hostname: '',
			});
			setCfStatus(nextStatus);
			setCfTokenInput('');
			setCfHostInput('');
			showToast('ok', t('cf.clearedToast'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to clear Cloudflare Tunnel');
		} finally {
			setCfBusy(false);
		}
	};

	const handleUpdateCloudflareBinary = async () => {
		if (!window.pulseDesktop?.updateCloudflareBinary) return;
		const hadUpdate = Boolean(cfStatus.updateAvailable || !cfStatus.currentVersion);
		setCfBusy(true);
		showToast('pending', t('cf.statusUpdating'));
		try {
			const nextStatus = await window.pulseDesktop.updateCloudflareBinary();
			setCfStatus(nextStatus);
			const ver = nextStatus.currentVersion || nextStatus.latestVersion;
			if (nextStatus.lastError) {
				showToast('err', nextStatus.lastError);
			} else if (!ver) {
				showToast('ok', 'cloudflared updated');
			} else if (hadUpdate || nextStatus.managedByBootService) {
				showToast('ok', t('cf.updatedToast', { version: ver }));
			} else {
				showToast('ok', t('cf.alreadyLatestToast', { version: ver }));
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to update cloudflared');
		} finally {
			setCfBusy(false);
		}
	};

	const handleToggleBootService = async (nextEnabled: boolean) => {
		if (!window.pulseDesktop?.setBootService) return;
		if (nextEnabled && (!user || !state.deviceId || !state.siteId)) {
			showToast('err', t('machine.bootServiceNeedsCloud'));
			return;
		}
		showToast('pending', nextEnabled ? t('machine.permBootServiceLabel') : t('machine.bootServiceDisabled'));
		try {
			const res = await window.pulseDesktop.setBootService(nextEnabled);
			setSystemInfo((prev) =>
				prev
					? {
							...prev,
							bootServiceEnabled: res.status.installed,
							bootServiceRunning: res.status.running,
						}
					: prev
			);
			if (res.ok) {
				showToast('ok', nextEnabled ? t('machine.bootServiceEnabled') : t('machine.bootServiceDisabled'));
			} else {
				showToast('err', res.error || 'Boot service update cancelled');
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Boot service error');
		}
	};

	const handleLocaleChange = async (next: PulseLocalePreference) => {
		setLocalePref(next);
		persistLocalLocalePref(next);
		if (window.pulseDesktop) {
			const saved = await window.pulseDesktop.saveState({ locale: next });
			setState(saved);
		} else {
			setState((prev) => ({ ...prev, locale: next }));
		}
	};

	const handleToggleActionButton = async (key: keyof ActionButtonsPrefs, nextVal: boolean) => {
		const next: ActionButtonsPrefs = { ...actionButtons, [key]: nextVal };
		setActionButtons(next);
		persistLocalActionButtons(next);
		if (window.pulseDesktop) {
			const saved = await window.pulseDesktop.saveState({ actionButtons: next });
			setState(saved);
		} else {
			setState((prev) => ({ ...prev, actionButtons: next }));
		}
	};

	const handleToggleLocalServer = async () => {
		if (!window.pulseDesktop) return;
		try {
			const res = await window.pulseDesktop.toggleLocalServer(!localServer.running);
			setLocalServer({ running: res.running, port: res.port || 5000, connectedDevices: 0 });
			showToast('ok', res.running ? t('toast.localServerStarted', { port: res.port || 5000 }) : t('toast.localServerStopped'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Local Server Mode error');
		}
	};

	const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
	const visibleDevices = useMemo(() => applyDeviceFilters(devices, deviceFilters, searchQuery, siteById), [devices, deviceFilters, searchQuery, siteById]);

	const checkForAppUpdates = useCallback(
		async (verbose = false) => {
			setUpdateInfo((prev) => ({ ...prev, checking: true }));
			try {
				if (window.pulseDesktop?.checkForUpdate) {
					const ipcRes = await window.pulseDesktop.checkForUpdate();
					const currentVersion = ipcRes.currentVersion || systemInfoRef.current?.appVersion;
					const latestVersion = ipcRes.latestVersion || undefined;
					setUpdateInfo((prev) => ({
						...prev,
						checking: false,
						latestVersion,
						downloadUrl: ipcRes.downloadUrl || prev.downloadUrl,
						updateAvailable: Boolean(ipcRes.outdated),
						downloaded: Boolean(ipcRes.downloaded),
						downloading: Boolean(ipcRes.downloading),
						installing: ipcRes.status === 'installing',
						progress: ipcRes.downloaded ? 100 : ipcRes.progress || 0,
						status: ipcRes.status,
						error: null,
					}));
					if (verbose) {
						if (ipcRes.outdated && latestVersion) {
							showToast('ok', ipcRes.downloaded ? t('update.ready', { version: latestVersion }) : t('update.available', { version: latestVersion }));
						} else {
							showToast('ok', t('update.alreadyLatest', { version: currentVersion || latestVersion || '0.1.0' }));
						}
					}
					return;
				}

				const base = (state.apiBaseUrl || DEFAULT_CLOUD_API).replace(/\/+$/, '');
				const res = await fetch(`${base}/api/releases/latest`);
				if (!res.ok) throw new Error('Could not check releases');
				const payload = (await res.json()) as {
					desktop?: {
						version?: string;
						htmlUrl?: string;
						assets?: {
							windows?: { url: string } | null;
							macos?: { url: string } | null;
							linux?: { url: string } | null;
						};
					} | null;
					releasesUrl?: string;
				};
				const latestVersion = payload.desktop?.version;
				const currentVersion = systemInfoRef.current?.appVersion;
				const platform = systemInfoRef.current?.platform;
				const assetUrl = platform === 'darwin' ? payload.desktop?.assets?.macos?.url : platform === 'linux' ? payload.desktop?.assets?.linux?.url : payload.desktop?.assets?.windows?.url;
				const downloadUrl = assetUrl || payload.desktop?.htmlUrl || payload.releasesUrl || 'https://github.com/Xernerx/pulse/releases';
				const updateAvailable = isNewerSemver(latestVersion, currentVersion);
				setUpdateInfo((prev) => ({
					...prev,
					checking: false,
					latestVersion,
					downloadUrl,
					updateAvailable,
					status: updateAvailable ? 'checking' : 'up-to-date',
				}));
				if (verbose) {
					if (updateAvailable && latestVersion) {
						showToast('ok', t('update.available', { version: latestVersion }));
					} else {
						showToast('ok', t('update.alreadyLatest', { version: currentVersion || latestVersion || '0.1.0' }));
					}
				}
			} catch {
				setUpdateInfo((prev) => ({ ...prev, checking: false }));
				if (verbose) {
					setShowDownloads(true);
				}
			}
		},
		[state.apiBaseUrl, showToast, t]
	);

	const handleInstallDesktopUpdate = useCallback(async () => {
		if (!window.pulseDesktop?.installUpdate) {
			if (updateInfo.downloadUrl) {
				window.open(updateInfo.downloadUrl, '_blank', 'noopener,noreferrer');
			}
			return;
		}
		setUpdateInfo((prev) => ({
			...prev,
			downloading: !prev.downloaded,
			installing: prev.downloaded,
			status: prev.downloaded ? 'installing' : 'downloading',
			progress: prev.downloaded ? 100 : Math.max(1, prev.progress || 1),
			error: null,
		}));
		const ok = await window.pulseDesktop.installUpdate({
			outdated: updateInfo.updateAvailable,
			latestVersion: updateInfo.latestVersion || null,
			downloadUrl: updateInfo.downloadUrl || null,
		});
		if (!ok) {
			setUpdateInfo((prev) => ({ ...prev, downloading: false, installing: false, status: 'error' }));
			showToast('err', 'Update kon niet automatisch worden geïnstalleerd.');
		}
	}, [updateInfo.downloadUrl, updateInfo.downloaded, updateInfo.latestVersion, updateInfo.updateAvailable, showToast]);

	useEffect(() => {
		if (!window.pulseDesktop?.onUpdateProgress) return;
		const unsub = window.pulseDesktop.onUpdateProgress((payload) => {
			setUpdateInfo((prev) => {
				const nextVer = payload.version || prev.latestVersion;
				if (payload.status === 'downloading') {
					return {
						...prev,
						checking: false,
						updateAvailable: true,
						latestVersion: nextVer,
						downloaded: false,
						downloading: true,
						installing: false,
						progress: payload.progress || 1,
						status: 'downloading',
						error: null,
					};
				}
				if (payload.status === 'ready') {
					return {
						...prev,
						checking: false,
						updateAvailable: true,
						latestVersion: nextVer,
						downloaded: true,
						downloading: false,
						installing: false,
						progress: 100,
						status: 'ready',
						error: null,
					};
				}
				if (payload.status === 'installing') {
					return {
						...prev,
						checking: false,
						updateAvailable: true,
						latestVersion: nextVer,
						downloaded: true,
						downloading: false,
						installing: true,
						progress: 100,
						status: 'installing',
						error: null,
					};
				}
				if (payload.status === 'error') {
					return {
						...prev,
						checking: false,
						downloading: false,
						installing: false,
						status: 'error',
						error: payload.error || null,
					};
				}
				return prev;
			});
		});
		return unsub;
	}, []);

	useEffect(() => {
		if (booting || !systemInfo?.appVersion) return;
		void checkForAppUpdates(false);
	}, [booting, systemInfo?.appVersion, checkForAppUpdates]);

	const isNl = activeLocale === 'nl';
	const isViewingPanel = activeTab === 'servers' && Boolean(selectedPanelServerId);
	const hasActiveSearchFilter = hasActiveDeviceFilters(deviceFilters, searchQuery);

	useUniversalRefresh(async () => {
		if (isViewingPanel) {
			setPanelRefreshSignal((n) => n + 1);
			return;
		}
		if (activeTab === 'servers') {
			setPanelRefreshSignal((n) => n + 1);
		}
		await Promise.all([user ? refreshCloudData() : Promise.resolve(), runPingBatch(undefined, { track: true })]);
	});

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey) {
				e.preventDefault();
				void triggerRefresh();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [triggerRefresh]);

	const idleRefreshTitle = isViewingPanel
		? isNl
			? `${selectedPanelServerName || 'Panel'} herladen`
			: `Reload ${selectedPanelServerName || 'Panel'}`
		: user
			? t('header.refreshCloud')
			: t('header.refreshDevices');

	const headerIconBtnClass = (active = false) =>
		`inline-flex h-8 w-8 items-center justify-center rounded-[0.6875rem] [corner-shape:squircle] border-0 bg-transparent p-0 transition-colors ${
			active ? 'text-(--accent) hover:bg-(--accent)/15' : 'text-(--text-muted) hover:bg-(--accent)/15 hover:text-(--accent)'
		}`;

	const headerRight = (
		<div className="app-no-drag flex items-center gap-1">
			<Button
				variant="unstyled"
				focusRing="inset"
				type="button"
				title={t('header.scanNetwork')}
				aria-label={t('header.scanNetwork')}
				onClick={() => setActiveTab('scanner')}
				className={headerIconBtnClass(activeTab === 'scanner')}
			>
				<Radar className="h-4 w-4 shrink-0" strokeWidth={2} />
			</Button>
			<Button
				variant="unstyled"
				focusRing="inset"
				type="button"
				title={t('header.addDevice')}
				aria-label={t('header.addDevice')}
				onClick={() => {
					setActiveTab('devices');
					setShowAddDevice(true);
				}}
				className={headerIconBtnClass()}
			>
				<Plus className="h-4 w-4 shrink-0" strokeWidth={2} />
			</Button>
			<Button
				variant="unstyled"
				focusRing="inset"
				type="button"
				title={`${t('common.search')} (Ctrl+K)`}
				aria-label={`${t('common.search')} (Ctrl+K)`}
				onClick={() => setSearchOpen(true)}
				className={headerIconBtnClass(hasActiveSearchFilter)}
			>
				<Search className="h-4 w-4 shrink-0" strokeWidth={2} />
			</Button>
			<Button
				variant="unstyled"
				focusRing="inset"
				type="button"
				title={
					updateInfo.installing
						? t('update.installing')
						: updateInfo.downloading && updateInfo.latestVersion
							? t('update.downloadingProgress', { version: updateInfo.latestVersion, progress: Math.max(1, updateInfo.progress) })
							: updateInfo.downloaded && updateInfo.latestVersion
								? t('update.ready', { version: updateInfo.latestVersion })
								: updateInfo.updateAvailable && updateInfo.latestVersion
									? t('update.available', { version: updateInfo.latestVersion })
									: t('header.downloadApps')
				}
				aria-label={t('header.downloadApps')}
				onClick={() => setShowDownloads(true)}
				className={`relative ${headerIconBtnClass()} ${
					updateInfo.downloaded
						? 'text-[var(--accent-green)]! hover:text-[var(--accent-green)]!'
						: updateInfo.downloading || updateInfo.updateAvailable
							? 'text-(--accent)!'
							: ''
				}`}
			>
				{updateInfo.downloading || updateInfo.installing ? (
					<RefreshCw className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} />
				) : (
					<Download className="h-4 w-4 shrink-0" strokeWidth={2} />
				)}
				{(updateInfo.updateAvailable || updateInfo.downloaded) && (
					<span
						className={`absolute top-1 right-1 h-2 w-2 rounded-full ${
							updateInfo.downloaded ? 'bg-[var(--accent-green)]' : 'bg-(--accent)'
						}`}
					/>
				)}
			</Button>
			<HeaderRefreshButton
				shape={themeShape}
				className="data-[refreshing=false]:border-transparent! data-[refreshing=false]:bg-transparent! data-[refreshing=false]:hover:border-transparent! data-[refreshing=false]:hover:bg-(--accent)/15! data-[refreshing=false]:hover:text-(--accent)!"
				syncingTitle={isNl ? 'Synchroniseren op achtergrond...' : 'Syncing in background...'}
				doneTitle={isNl ? 'Bijgewerkt' : 'Up to date'}
				idleTitle={idleRefreshTitle}
				ariaLabel={t('common.refresh')}
			/>
		</div>
	);

	const effectiveSidebarServers =
		sidebarPanelServers.length > 0 ? sidebarPanelServers : selectedPanelServerId && selectedPanelServerName ? [{ id: selectedPanelServerId, name: selectedPanelServerName, online: true }] : [];

	const navItems: AppShellNavItem[] = [
		{ id: 'devices', label: t('nav.devices'), category: t('nav.section.navigation'), icon: Monitor },
		{
			id: 'servers',
			label: t('nav.servers'),
			category: t('nav.section.navigation'),
			icon: Server,
			defaultExpanded: true,
			children: effectiveSidebarServers.map((srv) => ({
				id: `server:${srv.id}`,
				label: srv.name,
				badge: <span className={`h-2 w-2 rounded-full ${srv.online ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)/40'}`} />,
				onClick: () => {
					setActiveTab('servers');
					setSelectedPanelServerId(srv.id);
					setSelectedPanelServerName(srv.name);
					setPanelSubTab('overview');
				},
			})),
		},
		{ id: 'networks', label: t('nav.networks'), category: t('nav.section.navigation'), icon: Network },
		{ id: 'scanner', label: t('nav.scanner'), category: t('nav.section.navigation'), icon: Radar },
		{ id: 'wizard', label: t('nav.wizard'), category: t('nav.section.system'), icon: Wand2 },
		{ id: 'permissions', label: t('nav.permissions'), category: t('nav.section.system'), icon: Shield },
		{ id: 'local', label: t('nav.local'), category: t('nav.section.system'), icon: HardDrive },
		{ id: 'shortcuts', label: t('nav.shortcuts'), category: t('nav.section.system'), icon: SlidersHorizontal },
	];

	const paletteFilters: CommandPaletteFilter[] = [
		{
			id: 'site-all',
			label: t('common.all'),
			active: selectedSiteId === 'all' && !searchQuery.trim(),
			count: devices.length,
		},
		...sites.map((s) => ({
			id: `site:${s.id}`,
			label: s.name,
			icon: <Network className="h-3 w-3" />,
			active: selectedSiteId === s.id,
			count: devices.filter((d) => d.siteId === s.id).length,
		})),
		{ id: 'prefix-site', label: 'site:', prefix: 'site:' },
		{ id: 'prefix-type', label: 'type:', prefix: 'type:' },
		{ id: 'prefix-os', label: 'os:', prefix: 'os:' },
	];

	const paletteItems: CommandPaletteItem[] = [
		...devices.map((d) => {
			const siteName = siteById.get(d.siteId)?.name || t('common.local');
			return {
				id: `dev:${d.id}`,
				label: d.name,
				subtitle: `${siteName} • ${d.lanIp || d.macAddress}`,
				group: t('nav.devices'),
				keywords: [siteName, d.hostname || '', d.macAddress, d.lanIp || '', d.os, d.osVersion || '', d.deviceType, `site:${siteName}`, `type:${d.deviceType}`, `os:${d.os}`],
				icon: <DeviceTypeIcon type={d.deviceType} className="h-4 w-4" />,
				badge: (
					<Badge size="sm" variant={d.online ? 'green' : 'muted'} dot>
						{d.online ? t('common.online') : t('common.offline')}
					</Badge>
				),
				onSelect: () => {
					setSelectedSiteId(d.siteId);
					setActiveTab('devices');
					if (!d.online) {
						const isSameSite = !user || Boolean(state.siteId && d.siteId === state.siteId);
						void handleWake(d, isSameSite);
					}
				},
			};
		}),
		...effectiveSidebarServers.map((srv) => ({
			id: `srv:${srv.id}`,
			label: srv.name,
			subtitle: 'Xernerx Panel',
			group: t('nav.servers'),
			icon: <Server className="h-4 w-4" />,
			badge: (
				<Badge size="sm" variant={srv.online ? 'green' : 'muted'} dot>
					{srv.online ? t('common.online') : t('common.offline')}
				</Badge>
			),
			onSelect: () => {
				setActiveTab('servers');
				setSelectedPanelServerId(srv.id);
				setSelectedPanelServerName(srv.name);
				setPanelSubTab('overview');
			},
		})),
		{
			id: 'action:add-device',
			label: t('header.addDevice'),
			group: t('nav.section.navigation'),
			icon: <Plus className="h-4 w-4" />,
			onSelect: () => {
				setActiveTab('devices');
				setShowAddDevice(true);
			},
		},
		{
			id: 'action:add-site',
			label: t('networks.newNetwork'),
			group: t('nav.section.navigation'),
			icon: <Network className="h-4 w-4" />,
			onSelect: () => setShowAddSite(true),
		},
		{
			id: 'action:scan',
			label: t('header.scanNetwork'),
			group: t('nav.section.navigation'),
			icon: <Radar className="h-4 w-4" />,
			onSelect: () => setActiveTab('scanner'),
		},
		{
			id: 'action:downloads',
			label: t('header.downloadApps'),
			group: t('nav.section.system'),
			icon: <Download className="h-4 w-4" />,
			onSelect: () => setShowDownloads(true),
		},
	];

	if (booting) {
		return (
			<AppShell bannerLabel="PULSE" sidebarMode="hidden" headerRight={headerRight} showWindowControls>
				<div className="flex min-h-[75vh] items-center justify-center">
					<LoadingState label={t('common.loading')} />
				</div>
			</AppShell>
		);
	}

	return (
		<>
			<AppShell
				bannerLabel="PULSE"
				headerRight={headerRight}
				showWindowControls
				navItems={navItems}
				activeNavId={isViewingPanel ? `server:${selectedPanelServerId}` : activeTab}
				onSelectNav={(id) => {
					if (id.startsWith('server:')) return;
					if (id === 'servers' && activeTab === 'servers') {
						setSelectedPanelServerId(null);
						setSelectedPanelServerName('');
						setPanelSubTab('overview');
					}
					setActiveTab(id as ActiveTab);
				}}
				sidebarFooter={({ isCollapsed }) => (
					<div className="w-full">
						{isCollapsed ? (
							<Button
								size="icon"
								variant={user ? 'primary' : 'secondary'}
								title={user ? `Cloud Sync: ${user.username}` : 'Cloud Sync aanzetten'}
								onClick={() => (user ? handleDisconnectCloud() : setShowSyncModal(true))}
								className="mx-auto flex"
							>
								{user ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
							</Button>
						) : user ? (
							<Card
								size="sm"
								variant="primary"
								gradient
								className="flex items-center justify-between gap-2 shadow-sm"
							>
								<div className="flex min-w-0 items-center gap-2.5">
									<div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[0.6875rem] [corner-shape:squircle] bg-(--background)/70 text-(--accent)">
										<Cloud className="h-4 w-4" />
										<span
											className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-(--background) ${
												realtimeConnected || agentStatus.connected ? 'bg-[var(--accent-green)]' : 'bg-(--accent)'
											}`}
										/>
									</div>
									<div className="min-w-0">
										<div className="truncate text-xs font-bold text-(--text)">{user.displayName || user.username}</div>
										<div className="truncate text-[10px] text-(--text-muted)">{realtimeConnected || agentStatus.connected ? t('nav.cloudBridgeLive') : `@${user.username}`}</div>
									</div>
								</div>
								<Button
									size="icon-sm"
									variant="danger"
									ghost
									title={t('nav.disconnectCloud')}
									onClick={handleDisconnectCloud}
								>
									<LogOut className="h-3.5 w-3.5" />
								</Button>
							</Card>
						) : (
							<Card
								size="sm"
								interactive
								onClick={() => setShowSyncModal(true)}
								className="group flex w-full cursor-pointer items-center justify-between gap-2 text-left"
							>
								<div className="flex min-w-0 items-center gap-2.5">
									<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[0.6875rem] [corner-shape:squircle] bg-(--accent)/15 text-(--accent)">
										<CloudOff className="h-4 w-4" />
									</div>
									<div className="min-w-0">
										<div className="truncate text-xs font-bold text-(--text)">{t('nav.localMode')}</div>
										<div className="truncate text-[10px] text-(--text-muted)">{t('nav.clickForCloud')}</div>
									</div>
								</div>
								<span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[0.5rem] [corner-shape:squircle] bg-(--accent)/15 text-(--accent) transition group-hover:bg-(--accent) group-hover:text-(--accent-contrast)">
									<Cloud className="h-3.5 w-3.5" />
								</span>
							</Card>
						)}
						{!isCollapsed && (
							<div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[10px] text-(--text-muted)">
								{(
									[
										['https://xernerx.com/terms', t('legal.termsShort')],
										['https://xernerx.com/privacy', t('legal.privacyShort')],
										['https://xernerx.com/cookies', t('legal.cookiesShort')],
										['https://xernerx.com/security', t('legal.securityShort')],
										['https://xernerx.com/license', t('legal.licenseShort')],
									] as const
								).map(([href, label], idx) => (
									<React.Fragment key={href}>
										{idx > 0 && <span aria-hidden="true">·</span>}
										<button
											type="button"
											onClick={() => (window.pulseDesktop ? void window.pulseDesktop.openExternalUrl(href) : window.open(href, '_blank', 'noopener,noreferrer'))}
											className="cursor-pointer transition hover:text-(--text)"
										>
											{label}
										</button>
									</React.Fragment>
								))}
							</div>
						)}
					</div>
				)}
			>
				<div className={isViewingPanel ? 'h-full w-full' : ''}>
					<PageContainer className={isViewingPanel ? 'max-w-none!' : ''} style={isViewingPanel ? { padding: 0, gap: 0 } : undefined}>
						{/* TAB: SERVERS (XERNERX PANEL EMBEDDED WITHOUT SIDEBAR) */}
						{activeTab === 'servers' && (
							<ServersView
								cloudServers={cloudServers}
								serverDevices={devices}
								pulseAuthToken={clientRef.current.getToken()}
								loading={booting}
								selectedServerId={selectedPanelServerId}
								onSelectServer={(id, name) => {
									setSelectedPanelServerId(id);
									setSelectedPanelServerName(name || '');
									setPanelSubTab('overview');
								}}
								onServersChange={setSidebarPanelServers}
								activePanelTab={panelSubTab}
								refreshSignal={panelRefreshSignal}
								onIframeLoadingChange={(isLoading, srvName) => {
									if (isLoading) {
										if (panelReloadTaskTokenRef.current) {
											endTask(panelReloadTaskTokenRef.current);
										}
										const name = srvName || selectedPanelServerName || 'Panel';
										panelReloadTaskTokenRef.current = beginTask(activeLocale === 'nl' ? `${name} Panel herladen` : `Reloading ${name} Panel`);
									} else if (panelReloadTaskTokenRef.current) {
										endTask(panelReloadTaskTokenRef.current);
										panelReloadTaskTokenRef.current = null;
									}
								}}
								onPanelStateChange={(st) => {
									setPanelEmbedState(st);
									setPanelSubTab(st.tab);
								}}
								probePanelHost={window.pulseDesktop ? (ip, port) => window.pulseDesktop!.probePanelHost(ip, port) : undefined}
								onSyncServerShares={
									user
										? async (payload) => {
												const res = await clientRef.current.syncServerShares(payload).catch(() => null);
												if (res?.server) {
													setCloudServers((prev) => {
														const exists = prev.some((s) => s.id === res.server.id);
														return exists ? prev.map((s) => (s.id === res.server.id ? res.server : s)) : [res.server, ...prev];
													});
												}
											}
										: undefined
								}
								onUpdateCloudServer={
									user
										? async (srv, patch) => {
												try {
													const res = await clientRef.current.updateServer(srv.id, patch);
													setCloudServers((prev) => prev.map((s) => (s.id === res.server.id ? res.server : s)));
													showToast('ok', `Updated ${res.server.name}`);
												} catch (err) {
													showToast('err', err instanceof Error ? err.message : 'Failed to update server');
												}
											}
										: undefined
								}
								onDeleteCloudServer={
									user
										? async (srv) => {
												await clientRef.current.deleteServer(srv.id).catch(() => {});
												setCloudServers((prev) => prev.filter((s) => s.id !== srv.id));
											}
										: undefined
								}
								onOpenExternal={(url) => (window.pulseDesktop ? void window.pulseDesktop.openExternalUrl(url) : window.open(url, '_blank', 'noopener,noreferrer'))}
							/>
						)}

						{/* TAB 1: DEVICES */}
						{activeTab === 'devices' && (
							<div className="space-y-4">
								{devices.length > 0 && (
									<DeviceFilterBar
										devices={devices}
										visibleCount={visibleDevices.length}
										sites={sites}
										filters={deviceFilters}
										searchQuery={searchQuery}
										onFiltersChange={updateDeviceFilters}
										onSearchChange={setSearchQuery}
										onReset={resetDeviceFilters}
										deviceTypeLabels={deviceTypeLabels}
										osLabels={osLabels}
										locale={activeLocale}
										t={t}
									/>
								)}
								{visibleDevices.length === 0 ? (
									<div className="flex min-h-[65vh] items-center justify-center">
										<EmptyState
											icon={<Monitor className="h-8 w-8" />}
											title={devices.length === 0 ? t('devices.emptyTitle') : t('devices.noFilterMatches')}
											description={devices.length === 0 ? t('devices.emptyBody') : undefined}
											action={
												devices.length > 0 && hasActiveSearchFilter ? (
													<Button variant="secondary" onClick={resetDeviceFilters}>
														<RotateCcw className="h-4 w-4" />
														<span>{isNl ? 'Filters wissen' : 'Reset filters'}</span>
													</Button>
												) : (
													<div className="flex flex-wrap justify-center gap-2.5">
														<Button onClick={() => setActiveTab('scanner')}>{t('devices.scanLocalBtn')}</Button>
														<Button variant="secondary" onClick={() => setShowAddDevice(true)}>
															{t('devices.addManualBtn')}
														</Button>
														{systemInfo && (
															<Button variant="secondary" onClick={() => setShowWizard(true)}>
																{t('devices.setupThisPcBtn')}
															</Button>
														)}
													</div>
												)
											}
										/>
									</div>
								) : (
									<div className="grid lg:grid-cols-2 xl:grid-cols-3" style={{ gap: 'var(--ui-gap)' }}>
										{visibleDevices.map((device) => {
											const isSameSite = !user || Boolean(state.siteId && device.siteId === state.siteId);
											const isThisPc =
												Boolean(state.deviceId && device.id === state.deviceId) ||
												Boolean(systemInfo?.netInfo?.macAddress && device.macAddress.toUpperCase() === systemInfo.netInfo.macAddress.toUpperCase());
											const effectiveDevice = isThisPc && localWallpaper && !device.wallpaperDataUrl ? { ...device, wallpaperDataUrl: localWallpaper } : device;
											return (
												<DeviceTile
													key={device.id}
													device={effectiveDevice}
													siteName={siteById.get(device.siteId)?.name || t('common.local')}
													osLabel={osLabels[device.os]}
													deviceTypeLabel={deviceTypeLabels[device.deviceType]}
													wakeLabel={isSameSite ? t('devices.wakeLocal') : t('devices.wakeCloud')}
													showPowerControls={(device.kind === 'managed' && Boolean(user)) || device.consolePlatform === 'ps3'}
													pingMs={pingLatencies[device.id]}
													isPinging={Boolean(pingingIds[device.id])}
													pendingActionLabel={getPendingActionLabel(device.id)}
													showSsh={Boolean(window.pulseDesktop && actionButtons.ssh)}
													showVscode={Boolean(window.pulseDesktop && actionButtons.vscode && systemInfo?.hasVscode !== false)}
													showRdp={Boolean(window.pulseDesktop && (actionButtons.rdp || device.rdpHost))}
													viewerSiteId={state.roaming ? null : state.siteId || (!user ? device.siteId : null)}
													viewerRoaming={Boolean(state.roaming)}
													viewerLanIp={systemInfo?.netInfo?.lanIp}
													onWake={() => handleWake(device, isSameSite)}
													onPing={window.pulseDesktop ? () => void handlePingDevice(device) : undefined}
													onPower={(action) => requestPower(device, action)}
													onOpenUrl={(url) => void window.pulseDesktop?.openExternalUrl?.(url)}
													onSsh={(host) => {
														showToast('ok', t('action.sshOpening', { name: device.name, host }));
														void window.pulseDesktop?.launchSsh({
															host,
															user: device.sshUser,
															port: device.sshPort,
														});
													}}
													onVscode={(host) => {
														showToast('ok', t('action.vscodeOpening', { name: device.name, host }));
														void window.pulseDesktop?.launchVscode({
															host,
															user: device.sshUser,
														});
													}}
													onRdp={() => {
														void handleLaunchRdp(device);
													}}
													onConfigureRdp={!device.consolePlatform ? () => setRdpConfigDevice(device) : undefined}
													onToggleNotify={() => void handleToggleDeviceNotify(device)}
													onEdit={() => setEditingDevice(device)}
													onUpdate={user && device.capabilities.remoteUpdate ? () => requestRemoteUpdate(device) : undefined}
													isUpdating={Boolean(updatingIds[device.id])}
													onDelete={() => requestDeleteDevice(device)}
													t={t}
												/>
											);
										})}
									</div>
								)}
							</div>
						)}

						{/* TAB 2: MY NETWORKS (REMOTE BRIDGES) */}
						{activeTab === 'networks' && (
							<div className="space-y-4">
								{(() => {
									const localMac = systemInfo?.netInfo?.macAddress?.toUpperCase();
									const allBridges = devices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
									const onlineBridgesCount = allBridges.filter((d) => {
										const isThisPc = Boolean(localMac && d.macAddress.toUpperCase() === localMac) || Boolean(state.deviceId && d.id === state.deviceId);
										return d.online || (isThisPc && Boolean(state.capabilities?.wolBridge));
									}).length;

									return (
										<>
											<Card size="sm" className="flex flex-wrap items-center justify-between gap-2.5">
												<div className="flex flex-wrap items-center gap-2.5">
													<Tabs
														size="sm"
														fullWidth={false}
														activeTab={networksView}
														onChange={(id) => setNetworksView(id as 'mesh' | 'list')}
														tabs={[
															{ id: 'mesh', label: t('networks.viewMesh') },
															{ id: 'list', label: t('networks.viewTable') },
														]}
													/>

													{(() => {
														const matched = matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp);
														const currentSite = matched || sites.find((s) => s.id === state.siteId);
														if (state.roaming) {
															return (
																<Badge variant="accent">
																	<Cloud className="h-3 w-3" />
																	<span>Via Cloud • Roaming</span>
																</Badge>
															);
														}
														if (currentSite) {
															return (
																<Badge variant="green">
																	<Wifi className="h-3 w-3" />
																	<span>On network: {currentSite.name}</span>
																</Badge>
															);
														}
														return (
															<Badge variant="accent">
																<Cloud className="h-3 w-3" />
																<span>{user ? 'Via Cloud' : t('common.local')}</span>
															</Badge>
														);
													})()}

													<Badge variant={onlineBridgesCount > 0 ? 'green' : 'muted'}>
														<Shield className="h-3 w-3" />
														<span>{onlineBridgesCount === 1 ? t('networks.bridgeOnlineSingle') : t('networks.bridgeOnlinePlural', { count: onlineBridgesCount })}</span>
													</Badge>
												</div>

												<Button size="sm" onClick={() => setShowAddSite(true)}>
													<Plus className="h-3.5 w-3.5" />
													<span>{t('networks.newNetwork')}</span>
												</Button>
											</Card>

											{sites.length === 0 ? (
												<div className="flex min-h-[55vh] items-center justify-center">
													<EmptyState
														icon={<Network className="h-8 w-8" />}
														title={t('networks.emptyTitle')}
														description={t('networks.emptyBody')}
														action={
															<Button onClick={() => setShowAddSite(true)}>
																<Plus className="h-4 w-4" />
																<span>{t('networks.createFirst')}</span>
															</Button>
														}
													/>
												</div>
											) : networksView === 'mesh' ? (
												<NetworkMesh
													sites={sites}
													devices={devices}
													isCloudConnected={Boolean(user)}
													relayLive={realtimeConnected || agentStatus.connected}
													cloudUsername={user?.displayName || user?.username}
													viewerMode={state.roaming ? 'roaming' : 'local-site'}
													viewerSiteName={(matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp) || sites.find((s) => s.id === state.siteId))?.name}
													localMac={systemInfo?.netInfo?.macAddress}
													thisDeviceId={state.deviceId}
													thisPcWolBridge={state.capabilities?.wolBridge}
													onWakeDevice={(d) => {
														const isSameSite = !state.roaming && (!user || Boolean(state.siteId && d.siteId === state.siteId));
														void handleWake(d, isSameSite);
													}}
													onPowerDevice={user ? (d, action) => requestPower(d, action) : undefined}
													onUpdateDevice={user ? (d) => requestRemoteUpdate(d) : undefined}
													onSshDevice={window.pulseDesktop ? (d, host) => window.pulseDesktop?.launchSsh({ host, user: d.sshUser, port: d.sshPort }) : undefined}
													onVscodeDevice={
														window.pulseDesktop && actionButtons.vscode && systemInfo?.hasVscode !== false
															? (d, host) => window.pulseDesktop?.launchVscode({ host, user: d.sshUser })
															: undefined
													}
													onRdpDevice={(d) => void handleLaunchRdp(d)}
													onConfigureRdpDevice={(d) => setRdpConfigDevice(d)}
													onOpenExplorer={
														window.pulseDesktop
															? (d, mount) => {
																	const isThis = Boolean(localMac && d.macAddress.toUpperCase() === localMac) || Boolean(state.deviceId && d.id === state.deviceId);
																	const host = d.lanIp || d.tailscaleIp;
																	void window.pulseDesktop?.openExplorer({ host, mount, isLocal: isThis }).then((res) => {
																		if (res?.ok && res.path) {
																			showToast('ok', `Explorer: ${res.path}`);
																		} else if (res?.error) {
																			showToast('err', res.error);
																		}
																	});
																}
															: undefined
													}
													onRenameSite={handleRenameSite}
													onDeleteSite={requestDeleteSite}
													onMoveDeviceSite={async (dev, targetSiteId) => {
														const targetSite = siteById.get(targetSiteId);
														try {
															if (user && !dev.id.startsWith('local_')) {
																await clientRef.current.updateDevice(dev.id, { siteId: targetSiteId, roaming: false });
															}
															setDevices((prev) => {
																const next = prev.map((x) => (x.id === dev.id ? { ...x, siteId: targetSiteId, roaming: false } : x));
																persistLocalDevices(next);
																return next;
															});
															if (state.deviceId && dev.id === state.deviceId) {
																if (window.pulseDesktop) {
																	const saved = await window.pulseDesktop.saveState({ siteId: targetSiteId, roaming: false });
																	setState(saved);
																} else {
																	setState((prev) => ({ ...prev, siteId: targetSiteId, roaming: false }));
																}
															}
															showToast(
																'ok',
																activeLocale === 'nl'
																	? `${dev.name} verplaatst naar ${targetSite?.name || 'netwerk'}`
																	: `Moved ${dev.name} to ${targetSite?.name || 'network'}`
															);
														} catch (err) {
															showToast('err', err instanceof Error ? err.message : 'Move failed');
														}
													}}
													onLearnCurrentNetwork={window.pulseDesktop ? handleLearnCurrentNetwork : undefined}
													onScanSite={(siteId, subnet) => {
														setScanSiteId(siteId);
														setScanSubnet(subnet || '');
														setActiveTab('scanner');
													}}
													onViewSiteDevices={(siteId) => {
														setSelectedSiteId(siteId);
														setActiveTab('devices');
													}}
													onSetupBridge={(siteId) => {
														setScanSiteId(siteId);
														setShowWizard(true);
													}}
													onAddSite={() => setShowAddSite(true)}
													onOpenCloudSync={() => setShowSyncModal(true)}
													t={t}
												/>
											) : (
												<div className="space-y-4">
													{sites.map((site) => {
														const siteDevices = devices.filter((d) => d.siteId === site.id);
														const subnetGroups = groupDevicesBySubnet(siteDevices, site.subnetCidr);
														const hasMultipleSubnets = subnetGroups.length >= 2;
														const siteBridges = siteDevices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
														const isThisPcInSite = Boolean(state.siteId === site.id);
														const isBridgeOnline = (d: Device) => {
															const isThisPc = Boolean(localMac && d.macAddress.toUpperCase() === localMac) || Boolean(state.deviceId && d.id === state.deviceId);
															return d.online || (isThisPc && Boolean(state.capabilities?.wolBridge));
														};
														const onlineCount = siteBridges.filter(isBridgeOnline).length;

														const remoteReady = onlineCount > 0 && Boolean(user ? realtimeConnected || agentStatus.connected || siteBridges.some((b) => b.online) : false);
														const localBridgeReady = onlineCount > 0;

														const renderBridgeTable = (bridges: Device[]) => (
															<Card variant="recessed" padded={false} className="overflow-x-auto">
																<table className="w-full border-collapse text-left text-xs">
																	<thead>
																		<tr className="border-b border-(--border)/10 text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">
																			<th className="px-4 py-2.5">{t('networks.colBridge')}</th>
																			<th className="px-4 py-2.5">{t('networks.colStatus')}</th>
																			<th className="px-4 py-2.5">{t('networks.colIpMac')}</th>
																			<th className="px-4 py-2.5">{t('networks.colRoles')}</th>
																			<th className="px-4 py-2.5 text-right">{t('networks.colSystem')}</th>
																		</tr>
																	</thead>
																	<tbody className="divide-y divide-(--border)/10">
																		{bridges.map((bridge) => {
																			const isThisPc =
																				Boolean(localMac && bridge.macAddress.toUpperCase() === localMac) ||
																				Boolean(state.deviceId && bridge.id === state.deviceId);
																			const isOnline = bridge.online || (isThisPc && (Boolean(state.capabilities?.wolBridge) || !user));

																			return (
																				<tr key={bridge.id} className="transition-colors hover:bg-(--foreground)/25">
																					<td className="px-4 py-3">
																						<div className="flex items-center gap-2.5">
																							<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.625rem] [corner-shape:squircle] border border-(--border)/12 bg-(--foreground)/50 text-(--accent)">
																								{bridge.deviceType === 'server' ? (
																									<Server className="h-4 w-4" />
																								) : bridge.deviceType === 'laptop' ? (
																									<Laptop className="h-4 w-4" />
																								) : bridge.deviceType === 'nas' ? (
																									<HardDrive className="h-4 w-4" />
																								) : (
																									<Monitor className="h-4 w-4" />
																								)}
																							</div>
																							<div>
																								<div className="flex items-center gap-1.5 font-semibold text-(--text)">
																									<span>{bridge.name}</span>
																									{isThisPc && <Badge variant="accent">{t('networks.thisPc')}</Badge>}
																								</div>
																								<div className="text-[11px] text-(--text-muted)">
																									{deviceTypeLabels[bridge.deviceType]} • {bridge.osVersion || osLabels[bridge.os]}
																								</div>
																							</div>
																						</div>
																					</td>
																					<td className="whitespace-nowrap px-4 py-3">
																						<Badge variant={isOnline ? 'green' : 'muted'}>
																							<span
																								className={`h-1.5 w-1.5 rounded-full ${
																									isOnline ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)'
																								}`}
																							/>
																							<span>{isOnline ? t('networks.statusOnline') : t('networks.statusOffline')}</span>
																						</Badge>
																					</td>
																					<td className="whitespace-nowrap px-4 py-3 font-mono">
																						<div className="text-xs text-(--text)">{bridge.lanIp || '-'}</div>
																						<div className="text-[11px] text-(--text-muted)">{bridge.macAddress}</div>
																					</td>
																					<td className="px-4 py-3">
																						<div className="flex flex-wrap gap-1">
																							{(bridge.capabilities.wolBridge || (isThisPc && state.capabilities?.wolBridge)) && (
																								<Badge variant="green">
																									<Shield className="h-3 w-3" /> WOL-Bridge
																								</Badge>
																							)}
																							{(bridge.capabilities.lanScanner || (isThisPc && state.capabilities?.lanScanner)) && (
																								<Badge variant="muted">LAN Scanner</Badge>
																							)}
																							{(bridge.capabilities.remotePower || (isThisPc && state.capabilities?.remotePower)) && (
																								<Badge variant="muted">Remote Power</Badge>
																							)}
																						</div>
																					</td>
																					<td className="whitespace-nowrap px-4 py-3 text-right font-mono text-[11px] text-(--text-muted)">
																						{bridge.telemetry ? (
																							<span>
																								CPU {bridge.telemetry.cpuPercent}% • RAM {bridge.telemetry.ramPercent}%
																							</span>
																						) : isThisPc && isThisPcInSite ? (
																							<span>{t('networks.localActive')}</span>
																						) : (
																							<span>-</span>
																						)}
																					</td>
																				</tr>
																			);
																		})}
																	</tbody>
																</table>
															</Card>
														);

														return (
															<Card key={site.id} className="space-y-4">
																<div className="flex flex-wrap items-center justify-between gap-3">
																	<div className="flex items-center gap-3">
																		<div
																			className={`flex h-10 w-10 items-center justify-center rounded-[0.75rem] [corner-shape:squircle] border ${
																				localBridgeReady
																					? 'border-[var(--accent-green)]/35 bg-[var(--accent-green)]/12 text-[var(--accent-green)]'
																					: 'border-(--border)/12 bg-(--background)/55 text-(--accent)'
																			}`}
																		>
																			<Network className="h-5 w-5" />
																		</div>
																		<div>
																			<div className="flex flex-wrap items-center gap-2">
																				<h3 className="text-sm font-bold text-(--text)">{site.name}</h3>
																				{hasMultipleSubnets && <Badge variant="muted">{subnetGroups.length} subnets</Badge>}
																				{remoteReady ? (
																					<Badge variant="green">{t('networks.remoteReady', { count: onlineCount })}</Badge>
																				) : localBridgeReady ? (
																					<Badge variant="accent">{t('networks.localBridgeActive')}</Badge>
																				) : siteBridges.length > 0 ? (
																					<Badge variant="orange">{t('networks.noBridgeOnline')}</Badge>
																				) : (
																					<Badge variant="muted">{t('networks.noBridgeSetup')}</Badge>
																				)}
																			</div>
																			<p className="mt-0.5 text-xs text-(--text-muted)">
																				{siteDevices.length} {siteDevices.length === 1 ? t('common.device').toLowerCase() : t('common.devices').toLowerCase()} •{' '}
																				{siteBridges.length} {siteBridges.length === 1 ? 'bridge' : 'bridges'}
																				{!hasMultipleSubnets && site.subnetCidr ? ` • ${site.subnetCidr}` : ''}
																			</p>
																		</div>
																	</div>

																	<div className="flex items-center gap-2">
																		<Button
																			variant="secondary"
																			size="sm"
																			onClick={() => {
																				setScanSiteId(site.id);
																				setScanSubnet('');
																				setActiveTab('scanner');
																			}}
																		>
																			<Radar className="h-3.5 w-3.5 text-(--accent)" />
																			<span>{t('networks.scanAction')}</span>
																		</Button>
																		<Button
																			variant="secondary"
																			size="sm"
																			onClick={() => {
																				setSelectedSiteId(site.id);
																				setActiveTab('devices');
																			}}
																		>
																			<Monitor className="h-3.5 w-3.5" />
																			<span>{t('networks.devicesAction')}</span>
																		</Button>
																		{siteDevices.length === 0 && (
																			<Button variant="danger" size="sm" onClick={() => requestDeleteSite(site)}>
																				<Trash2 className="h-3.5 w-3.5" />
																			</Button>
																		)}
																	</div>
																</div>

																{hasMultipleSubnets ? (
																	<div className="space-y-3">
																		{subnetGroups.map((group) => {
																			const groupBridges = group.devices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
																			const groupOnline = groupBridges.filter(isBridgeOnline).length;
																			return (
																				<Card key={`${site.id}::${group.subnet}`} variant="recessed" size="sm" className="space-y-3">
																					<div className="flex flex-wrap items-center justify-between gap-2">
																						<div className="flex flex-wrap items-center gap-2">
																							<Badge variant="accent" className="font-mono">
																								{group.subnet}
																							</Badge>
																							<span className="text-xs text-(--text-muted)">
																								{group.devices.length}{' '}
																								{group.devices.length === 1 ? t('common.device').toLowerCase() : t('common.devices').toLowerCase()}
																							</span>
																							{groupOnline > 0 ? (
																								<Badge size="sm" variant="green">
																									{groupOnline === 1 ? t('networks.bridgeOnlineSingle') : t('networks.bridgeOnlinePlural', { count: groupOnline })}
																								</Badge>
																							) : groupBridges.length > 0 ? (
																								<Badge size="sm" variant="orange">
																									{t('networks.noBridgeOnline')}
																								</Badge>
																							) : (
																								<Badge size="sm" variant="muted">
																									{t('networks.noBridgeSetup')}
																								</Badge>
																							)}
																						</div>
																						{group.subnet !== 'Other' && (
																							<Button
																								size="xs"
																								variant="secondary"
																								onClick={() => {
																									setScanSiteId(site.id);
																									setScanSubnet(group.subnet);
																									setActiveTab('scanner');
																								}}
																							>
																								<Radar className="h-3 w-3 text-(--accent)" />
																								<span>{t('networks.scanAction')}</span>
																							</Button>
																						)}
																					</div>
																					{groupBridges.length > 0 ? (
																						renderBridgeTable(groupBridges)
																					) : (
																						<div className="flex flex-wrap items-center gap-1.5 text-[11px] text-(--text-muted)">
																							{group.devices.map((d) => (
																								<Badge key={d.id} size="sm" variant={d.online ? 'green' : 'muted'} dot>
																									{d.name} {d.lanIp ? `(${d.lanIp})` : ''}
																								</Badge>
																							))}
																						</div>
																					)}
																				</Card>
																			);
																		})}
																	</div>
																) : siteBridges.length === 0 ? (
																	<Card variant="recessed" size="sm" className="flex flex-wrap items-center justify-between gap-3 border-dashed text-xs">
																		<div className="text-(--text-muted)">{t('networks.noBridgeHint', { name: site.name })}</div>
																		<div className="flex items-center gap-2">
																			{!user && (
																				<Button variant="secondary" size="sm" onClick={() => setShowSyncModal(true)}>
																					<Cloud className="h-3.5 w-3.5" />
																					<span>Cloud Sync</span>
																				</Button>
																			)}
																			{systemInfo && (
																				<Button
																					size="sm"
																					onClick={() => {
																						setScanSiteId(site.id);
																						setShowWizard(true);
																					}}
																				>
																					{t('networks.setThisPcAsBridge')}
																				</Button>
																			)}
																		</div>
																	</Card>
																) : (
																	renderBridgeTable(siteBridges)
																)}
															</Card>
														);
													})}
												</div>
											)}
										</>
									);
								})()}
							</div>
						)}

						{/* TAB 3: NETWORK SCANNER */}
						{activeTab === 'scanner' && (
							<div className="space-y-4">
								<Card size="sm" className="flex flex-wrap items-center justify-between gap-2.5">
									<div className="flex flex-wrap items-center gap-2.5">
										<Tabs
											size="sm"
											fullWidth={false}
											activeTab={scanMode}
											onChange={(id) => setScanMode(id as 'local' | 'remote')}
											tabs={[
												{ id: 'local', label: t('scanner.localLan') },
												{ id: 'remote', label: `${t('scanner.remoteBridge')}${!user ? ` (${t('common.cloud')})` : ''}` },
											]}
										/>

										<div className="w-[180px] shrink-0">
											<Selector
												size="sm"
												disabled={scanMode === 'local'}
												value={scanMode === 'local' ? currentLocalSiteId : scanSiteId}
												options={
													scanMode === 'local' && !currentLocalSiteId
														? [{ value: '', label: t('machine.roamingOutside') }]
														: sites.map((s) => ({ value: s.id, label: t('scanner.sitePrefix', { name: s.name }) }))
												}
												onChange={setScanSiteId}
											/>
										</div>

										<div className="w-[240px] shrink-0 sm:w-[270px]">
											<Input
												size="sm"
												clearable
												value={scanSubnet}
												onChange={(e) => setScanSubnet(e.target.value)}
												onKeyDown={(e) => {
													if (e.key === 'Enter' && !scanning) {
														e.preventDefault();
														void handleRunScan();
													}
												}}
												placeholder={t('scanner.subnetPlaceholder')}
												aria-label={t('scanner.subnetPlaceholder')}
												className="font-mono"
											/>
										</div>
									</div>

									<div className="flex flex-wrap items-center gap-2">
										{(() => {
											const activeScanSiteId = scanMode === 'local' ? currentLocalSiteId : scanSiteId;
											const activeScanSite = siteById.get(activeScanSiteId);
											const inferredScanSubnet = extractIpv4Slash24(scanResults.find((d) => d.online !== false && d.ip)?.ip);
											const remoteBridge =
												scanMode === 'remote'
													? devices.find((d) => d.siteId === scanSiteId && d.online && !d.roaming && (d.capabilities.lanScanner || d.capabilities.wolBridge))
													: null;
											const exportSubnet =
												lastScannedSubnet ||
												(scanMode === 'local' ? currentNetworkFp?.subnetCidr : undefined) ||
												inferredScanSubnet ||
												activeScanSite?.subnetCidr ||
												(scanMode === 'local' ? systemInfo?.netInfo?.lanIp : undefined);
											const exportScannerHost =
												scanMode === 'local'
													? {
															ip: systemInfo?.netInfo?.lanIp,
															gatewayIp: currentNetworkFp?.gatewayIp,
															dhcpServerIp: currentNetworkFp?.dhcpServerIp,
															ssid: currentNetworkFp?.ssid,
															connectionType: currentNetworkFp?.connectionType,
															ipAssignment: currentNetworkFp?.ipAssignment,
														}
													: remoteBridge
														? {
																ip: remoteBridge.lanIp || remoteBridge.telemetry?.lanIp,
																ssid: remoteBridge.telemetry?.ssid,
															}
														: undefined;
											return (
												<ScanExportButton
													results={scanResults}
													siteName={activeScanSite?.name}
													subnet={exportSubnet}
													scannerHost={exportScannerHost}
													onFeedback={(type, msg) => showToast(type, msg)}
													t={t}
												/>
											);
										})()}
										<Button size="sm" loading={scanning} onClick={handleRunScan}>
											{!scanning && <Radar className="h-3.5 w-3.5" />}
											<span>{scanning ? t('scanner.scanning') : t('scanner.startScan')}</span>
										</Button>
									</div>
								</Card>

								{scanResults.length === 0 ? (
									<div className="flex min-h-[55vh] flex-col items-center justify-center px-6 text-center">
										<Radar className={`mb-3 h-10 w-10 text-(--accent) ${scanning ? 'animate-spin' : ''}`} />
										<h2 className="text-base font-bold text-(--text)">{scanning ? t('scanner.emptyScanningTitle') : t('scanner.emptyTitle')}</h2>
										<p className="mt-1 max-w-md text-xs text-(--text-muted)">{scanning ? t('scanner.emptyScanningBody') : t('scanner.emptyBody')}</p>
									</div>
								) : (
									<Card padded={false} className="overflow-x-auto">
										<table className="w-full border-collapse text-left text-xs">
											<thead>
												<tr className="border-b border-(--border)/10 text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">
													<th className="px-4 py-3">{t('scanner.colName')}</th>
													<th className="px-4 py-3">{t('scanner.colIpMac')}</th>
													<th className="px-4 py-3">{t('scanner.colConnection')}</th>
													<th className="px-4 py-3">{t('scanner.colIpType')}</th>
													<th className="px-4 py-3">{t('scanner.colType')}</th>
													<th className="px-4 py-3">{t('scanner.colOs')}</th>
													<th className="px-4 py-3">{t('scanner.colServices')}</th>
													<th className="px-4 py-3 text-right">{t('scanner.colAction')}</th>
												</tr>
											</thead>
											<tbody className="divide-y divide-(--border)/10">
												{scanResults.map((item) => {
													const webServices = (item.services || []).filter((s) => Boolean(s.url));
													const otherServices = (item.services || []).filter((s) => !s.url);
													const primaryTitle = webServices.find((s) => s.title)?.title;
													const isOffline = item.online === false;
													const displayName = item.hostname || (item.ip ? `Device ${item.ip}` : item.macAddress);
													const openBrowserUrl = (url: string) => {
														if (window.pulseDesktop) {
															void window.pulseDesktop.openExternalUrl(url);
														} else {
															window.open(url, '_blank', 'noopener,noreferrer');
														}
													};

													return (
														<tr key={item.macAddress} className={`group transition-colors hover:bg-(--background)/30 ${isOffline ? 'opacity-60' : ''}`}>
															<td className="px-4 py-3">
																<div className="flex items-center gap-2.5">
																	<div
																		className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-(--border)/15 bg-(--background)/60 ${
																			isOffline ? 'text-(--text-muted)' : 'text-(--accent)'
																		}`}
																	>
																		<DeviceTypeIcon type={item.deviceTypeHint || 'other'} className="h-4 w-4" />
																	</div>
																	<div className="min-w-0">
																		<div className="flex items-center gap-1.5">
																			<span className="truncate font-semibold text-(--text)">{displayName}</span>
																			{isOffline && (
																				<Badge size="sm" variant="muted" dot>
																					{t('common.offline')}
																				</Badge>
																			)}
																			{item.kind === 'managed' && <Badge variant="accent">{t('devices.withApp')}</Badge>}
																		</div>
																		{primaryTitle && primaryTitle.toLowerCase() !== displayName.toLowerCase() && (
																			<div className="truncate text-[11px] text-(--text-muted)">{primaryTitle}</div>
																		)}
																	</div>
																</div>
															</td>
															<td className="whitespace-nowrap px-4 py-3 font-mono">
																<div className="flex items-center gap-1.5">
																	<span className="text-xs font-semibold text-(--text)">{item.ip || '—'}</span>
																	{!isOffline && item.ip && (
																		<button
																			type="button"
																			title={`${t('scanner.openInBrowser')} (http://${item.ip})`}
																			onClick={() => openBrowserUrl(`http://${item.ip}`)}
																			className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-(--text-muted) opacity-45 transition hover:bg-(--accent)/15 hover:text-(--accent) group-hover:opacity-100"
																		>
																			<ExternalLink className="h-3 w-3" />
																		</button>
																	)}
																</div>
																<div className="text-[11px] text-(--text-muted)">
																	{isSyntheticRoutedMac(item.macAddress) ? t('scanner.routedNoMac') : item.macAddress}
																</div>
															</td>
															<td className="whitespace-nowrap px-4 py-3">
																{item.connectionType && item.connectionType !== 'unknown' ? (
																	<span
																		title={`${item.connectionType === 'wifi' ? (item.ssid ? `Wi-Fi · ${item.ssid}` : 'Wi-Fi') : 'Ethernet'}${item.connectionConfidence === 'verified' ? ' (OS verified)' : ' (inferred)'}`}
																		className="inline-flex items-center"
																	>
																		{item.connectionType === 'wifi' ? (
																			<Wifi className="h-4 w-4 text-(--accent)" />
																		) : (
																			<Network className="h-4 w-4 text-[var(--accent-green)]" />
																		)}
																	</span>
																) : (
																	<span className="text-[11px] text-(--text-muted)/60">—</span>
																)}
															</td>
															<td className="whitespace-nowrap px-4 py-3">
																{item.ipAssignment && item.ipAssignment !== 'unknown' ? (
																	<Badge
																		size="sm"
																		variant={item.ipAssignment === 'static' ? 'accent' : 'muted'}
																		title={item.ipAssignmentConfidence === 'verified' ? 'OS verified' : 'Inferred'}
																	>
																		{item.ipAssignment === 'dhcp' ? 'DHCP' : 'Static'}
																		{item.ipAssignmentConfidence === 'inferred' ? ' ~' : ''}
																	</Badge>
																) : (
																	<span className="text-[11px] text-(--text-muted)/60">—</span>
																)}
															</td>
															<td className="whitespace-nowrap px-4 py-3 text-(--text-muted)">{deviceTypeLabels[item.deviceTypeHint || 'other']}</td>
															<td className="whitespace-nowrap px-4 py-3 text-(--text-muted)">{item.osVersionHint || osLabels[item.osHint || 'unknown']}</td>
															<td className="px-4 py-3">
																<div className="flex flex-wrap items-center gap-1.5">
																	{webServices.map((svc) => (
																		<Button
																			key={`${svc.protocol}-${svc.port}`}
																			size="xs"
																			variant="secondary"
																			title={`${t('scanner.openInBrowser')}: ${svc.url}${svc.title ? ` — ${svc.title}` : ''}`}
																			onClick={() => svc.url && openBrowserUrl(svc.url)}
																			className="border-(--accent)/35 bg-(--accent)/12 text-(--accent-readable,var(--accent)) hover:bg-(--accent) hover:text-(--accent-contrast)"
																		>
																			<Globe className="h-3 w-3" />
																			<span>{svc.label}</span>
																		</Button>
																	))}
																	{otherServices.map((svc) =>
																		svc.protocol === 'ssh' && window.pulseDesktop ? (
																			<Button
																				key={`${svc.protocol}-${svc.port}`}
																				size="xs"
																				variant="secondary"
																				title={`SSH ${item.ip}`}
																				onClick={() => void window.pulseDesktop?.launchSsh({ host: item.ip, port: svc.port })}
																				className="font-mono"
																			>
																				{svc.label}
																			</Button>
																		) : svc.protocol === 'rdp' && window.pulseDesktop ? (
																			<Button
																				key={`${svc.protocol}-${svc.port}`}
																				size="xs"
																				variant="secondary"
																				title={`RDP ${item.ip}`}
																				onClick={() => void window.pulseDesktop?.launchRdp({ host: item.ip, port: svc.port, mode: 'lan' })}
																				className="font-mono"
																			>
																				{svc.label}
																			</Button>
																		) : (
																			<Badge key={`${svc.protocol}-${svc.port}`} size="sm" variant="muted" className="font-mono">
																				{svc.label}
																			</Badge>
																		)
																	)}
																	{webServices.length === 0 && otherServices.length === 0 && <span className="text-[11px] text-(--text-muted)/60">-</span>}
																</div>
															</td>
															<td className="whitespace-nowrap px-4 py-3 text-right">
																{item.alreadySaved ? (
																	<Badge variant="green">{t('common.saved')}</Badge>
																) : (
																	<Button size="sm" onClick={() => handleSaveScanned(item)}>
																		{t('scanner.addBtn')}
																	</Button>
																)}
															</td>
														</tr>
													);
												})}
											</tbody>
										</table>
									</Card>
								)}
							</div>
						)}

						{/* SYSTEM TAB 1: WIZARD & THIS MACHINE INFO */}
						{activeTab === 'wizard' && (
							<div className="mx-auto max-w-3xl space-y-4">
								{systemInfo && (
									<Card className="space-y-4">
										<div className="flex items-center justify-between gap-3">
											<div>
												<h3 className="text-sm font-bold text-(--text)">{t('machine.systemTitle')}</h3>
												<p className="mt-0.5 text-xs text-(--text-muted)">{t('machine.systemSub')}</p>
											</div>
											<Button size="sm" onClick={() => setShowWizard(true)}>
												<Wand2 className="h-3.5 w-3.5" />
												<span>{t('machine.setupWizardBtn')}</span>
											</Button>
										</div>

										<Card variant="recessed" padded={false} className="divide-y divide-(--border)/10 px-4 text-xs">
											<div className="flex items-center justify-between py-2.5">
												<span className="text-(--text-muted)">{t('machine.hostname')}</span>
												<span className="font-semibold text-(--text)">{systemInfo.osInfo.hostname}</span>
											</div>
											<div className="flex items-center justify-between py-2.5">
												<span className="text-(--text-muted)">{t('machine.os')}</span>
												<span className="font-semibold text-(--text)">{systemInfo.osInfo.osVersion}</span>
											</div>
											<div className="flex items-center justify-between gap-4 py-2.5">
												<span className="shrink-0 text-(--text-muted)">{t('machine.adapter')}</span>
												<span className="truncate font-semibold text-(--text)">{systemInfo.wolStatus.adapterDescription || systemInfo.netInfo?.interfaceName || '-'}</span>
											</div>
											<div className="flex items-center justify-between py-2.5">
												<span className="text-(--text-muted)">{t('machine.mac')}</span>
												<span className="font-mono font-semibold text-(--text)">{systemInfo.netInfo?.macAddress || '-'}</span>
											</div>
											<div className="flex items-center justify-between py-2.5">
												<span className="text-(--text-muted)">{t('machine.ipBroadcast')}</span>
												<span className="font-mono text-(--text)">
													{systemInfo.netInfo?.lanIp || '-'} • {systemInfo.netInfo?.broadcastIp || '-'}
												</span>
											</div>
											{currentNetworkFp && (currentNetworkFp.gatewayMac || currentNetworkFp.ssid) && (
												<div className="flex items-center justify-between gap-3 py-2.5">
													<span className="shrink-0 text-(--text-muted)">{t('machine.detectedNetwork')}</span>
													<span className="truncate font-mono text-(--text)">
														{[currentNetworkFp.ssid, currentNetworkFp.gatewayMac ? `GW ${currentNetworkFp.gatewayMac}` : null].filter(Boolean).join(' • ')}
													</span>
												</div>
											)}
										</Card>

										{currentNetworkFp && sites.length > 0 && (
											<div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
												{(() => {
													const matched = matchSiteByFingerprint(enrichedSitesForMatch, currentNetworkFp);
													if (matched) {
														return (
															<Badge variant="green">
																<Wifi className="h-3 w-3" />
																<span>{matched.name}</span>
															</Badge>
														);
													}
													return (
														<>
															<Badge variant="accent">{t('machine.roamingOutside')}</Badge>
															<div className="flex flex-wrap gap-1.5">
																{sites.map((s) => (
																	<Button key={s.id} size="sm" variant="secondary" onClick={() => void handleLearnCurrentNetwork(s.id)}>
																		{t('machine.linkNetworkBtn', { site: s.name })}
																	</Button>
																))}
															</div>
														</>
													);
												})()}
											</div>
										)}

										{systemInfo.wolStatus.supported && (
											<div className="flex flex-wrap items-center gap-2 pt-0.5">
												<Badge variant={systemInfo.wolStatus.wakeOnMagicPacketEnabled ? 'green' : 'orange'}>
													{t('machine.magicPacket', {
														status: systemInfo.wolStatus.wakeOnMagicPacketEnabled ? t('common.enabled') : t('machine.offUnknown'),
													})}
												</Badge>
												<Badge variant={systemInfo.wolStatus.fastStartupDisabled ? 'green' : 'orange'}>
													{t('machine.fastStartup', {
														status: systemInfo.wolStatus.fastStartupDisabled ? t('common.disabled') : t('machine.onUnknown'),
													})}
												</Badge>
											</div>
										)}
									</Card>
								)}
							</div>
						)}

						{/* SYSTEM TAB 2: PERMISSIONS */}
						{activeTab === 'permissions' && (
							<div className="mx-auto max-w-3xl space-y-4">
								<Card className="space-y-2.5">
									<div className="mb-1">
										<h3 className="text-sm font-bold text-(--text)">{t('machine.permissionsTitle')}</h3>
										<p className="mt-0.5 text-xs text-(--text-muted)">{t('machine.permissionsSub')}</p>
									</div>
									<Toggle
										checked={Boolean(state.capabilities?.wolBridge)}
										onCheckedChange={(v) => handleTogglePermission('wolBridge', v)}
										label={t('machine.permBridgeLabel')}
										description={t('machine.permBridgeDesc')}
									/>
									<Toggle
										checked={Boolean(state.capabilities?.remotePower)}
										onCheckedChange={(v) => handleTogglePermission('remotePower', v)}
										label={t('machine.permPowerLabel')}
										description={t('machine.permPowerDesc')}
									/>
									<Toggle
										checked={Boolean(state.capabilities?.autostart ?? systemInfo?.autostartEnabled)}
										onCheckedChange={(v) => handleTogglePermission('autostart', v)}
										label={t('machine.permAutostartLabel')}
										description={t('machine.permAutostartDesc')}
									/>
									<Toggle
										checked={Boolean(state.capabilities?.autostart ?? systemInfo?.autostartEnabled) && (state.startHidden ?? systemInfo?.startHidden ?? true)}
										onCheckedChange={(v) => handleToggleSilentLaunch(v)}
										label={t('machine.permSilentLaunchLabel')}
										description={t('machine.permSilentLaunchDesc')}
									/>
									{systemInfo?.bootServiceSupported && (
										<Toggle
											checked={Boolean(systemInfo.bootServiceEnabled)}
											onCheckedChange={(v) => void handleToggleBootService(v)}
											label={t('machine.permBootServiceLabel')}
											description={t('machine.permBootServiceDesc')}
										/>
									)}
									<Toggle
										checked={Boolean(state.autoSiteSwitch)}
										onCheckedChange={(v) => void handleToggleAutoSiteSwitch(v)}
										label={t('machine.permAutoNetworkLabel')}
										description={t('machine.permAutoNetworkDesc')}
									/>
								</Card>
							</div>
						)}

						{/* SYSTEM TAB 3: LOCAL (CLOUDFLARE TUNNEL, LOCAL RELAY & LANGUAGE) */}
						{activeTab === 'local' && (
							<div className="grid items-start gap-4 lg:grid-cols-2">
								<div className="space-y-4">
									{window.pulseDesktop && (
										<Card className="space-y-3">
											<div className="flex items-start justify-between gap-3">
												<div className="min-w-0">
													<div className="flex flex-wrap items-center gap-2">
														<h3 className="text-sm font-bold text-(--text)">{t('cf.title')}</h3>
														{cfStatus.updating ? (
															<Badge variant="accent">{t('cf.statusUpdating')}</Badge>
														) : cfStatus.downloading ? (
															<Badge variant="accent">{t('cf.statusDownloading')}</Badge>
														) : cfStatus.connected ? (
															<Badge variant="green">
																{t('cf.statusLive')}
																{cfStatus.managedByBootService ? ` • ${t('cf.statusPreLogin')}` : ''}
															</Badge>
														) : cfStatus.running ? (
															<Badge variant="accent">{t('cf.statusConnecting')}</Badge>
														) : (
															<Badge variant="muted">{t('cf.statusStopped')}</Badge>
														)}
													</div>
													<p className="mt-0.5 text-xs text-(--text-muted)">{t('cf.subtitle')}</p>
												</div>
												{cfStatus.currentVersion &&
													(cfStatus.updateAvailable && cfStatus.latestVersion ? (
														<Badge variant="orange" className="shrink-0 font-mono">
															{t('cf.updateAvailable', { current: cfStatus.currentVersion, latest: cfStatus.latestVersion })}
														</Badge>
													) : (
														<Badge variant="green" className="shrink-0 font-mono">
															{t('cf.upToDate', { version: cfStatus.currentVersion })}
														</Badge>
													))}
											</div>

											<Toggle
												checked={Boolean(cfStatus.enabled)}
												onCheckedChange={(v) => void handleToggleCloudflareTunnel(v)}
												label={t('cf.enableLabel')}
												description={t('cf.enableDesc')}
											/>

											<div className="space-y-2.5 pt-1">
												<div>
													<label className="mb-1 block text-[11px] font-bold tracking-wider uppercase text-(--text-muted)">{t('cf.tokenLabel')}</label>
													<Input
														type="password"
														value={cfTokenInput}
														onChange={(e) => setCfTokenInput(e.target.value)}
														placeholder={cfStatus.configured ? t('cf.tokenSavedPlaceholder') : t('cf.tokenPlaceholder')}
														className="font-mono text-xs"
													/>
												</div>
												<div>
													<label className="mb-1 block text-[11px] font-bold tracking-wider uppercase text-(--text-muted)">{t('cf.hostLabel')}</label>
													<Input value={cfHostInput} onChange={(e) => setCfHostInput(e.target.value)} placeholder={t('cf.hostPlaceholder')} className="font-mono text-xs" />
												</div>
											</div>

											<Card variant="recessed" size="sm" className="text-[11px] leading-relaxed text-(--text-muted)">
												{t('cf.hint')}
											</Card>

											{cfStatus.lastError && <Alert variant="danger">{cfStatus.lastError}</Alert>}

											<div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
												<div className="flex flex-wrap items-center gap-2">
													{cfStatus.configured && (
														<Button size="sm" variant="danger" ghost disabled={cfBusy} onClick={() => void handleClearCloudflareTunnel()}>
															<Trash2 className="h-3.5 w-3.5" />
															<span>{t('cf.clear')}</span>
														</Button>
													)}
													<Button
														size="sm"
														variant={cfStatus.updateAvailable ? 'primary' : 'secondary'}
														disabled={cfBusy || Boolean(cfStatus.updating || cfStatus.downloading)}
														onClick={() => void handleUpdateCloudflareBinary()}
													>
														<RefreshCw className={`h-3.5 w-3.5 ${cfStatus.updating || cfStatus.downloading ? 'animate-spin' : ''}`} />
														<span>{t('cf.updateBtn')}</span>
													</Button>
												</div>
												<Button size="sm" loading={cfBusy} onClick={() => void handleSaveCloudflareTunnel(true)}>
													<Cloud className="h-3.5 w-3.5" />
													<span>{cfStatus.running ? t('cf.save') : t('cf.saveStart')}</span>
												</Button>
											</div>
										</Card>
									)}
								</div>

								<div className="space-y-4">
									<Card className="space-y-4">
										<div className="flex items-start justify-between gap-3">
											<div>
												<div className="flex items-center gap-2">
													<h3 className="text-sm font-bold text-(--text)">{t('machine.localServerTitle')}</h3>
													<Badge variant={localServer.running ? 'green' : 'muted'}>
														{localServer.running ? `${t('common.active')} :${localServer.port}` : t('common.stopped')}
													</Badge>
												</div>
												<p className="mt-1 text-xs text-(--text-muted)">{t('machine.localServerSub')}</p>
											</div>
											<Button size="sm" variant={localServer.running ? 'danger' : 'primary'} onClick={handleToggleLocalServer}>
												{localServer.running ? t('machine.stopRelay') : t('machine.startRelay')}
											</Button>
										</div>

										{localServer.running && (
											<Card variant="recessed" size="sm" className="flex items-center justify-between text-xs">
												<span className="text-(--text-muted)">{t('machine.connectedDevices')}</span>
												<span className="font-mono font-semibold text-(--text)">{localServer.connectedDevices}</span>
											</Card>
										)}
									</Card>

									<Card className="space-y-3">
										<div>
											<h3 className="text-sm font-bold text-(--text)">{t('machine.languageTitle')}</h3>
											<p className="mt-0.5 text-xs text-(--text-muted)">{t('machine.languageSub')}</p>
										</div>
										<Tabs
											fullWidth
											size="sm"
											activeTab={localePref}
											onChange={(id) => void handleLocaleChange(id as PulseLocalePreference)}
											tabs={[
												{ id: 'auto', label: t('machine.langAuto', { lang: detectSystemLocale().toUpperCase() }) },
												{ id: 'en', label: t('machine.langEn') },
												{ id: 'nl', label: t('machine.langNl') },
											]}
										/>
									</Card>
								</div>
							</div>
						)}

						{/* SYSTEM TAB 4: SHORTCUTS */}
						{activeTab === 'shortcuts' && (
							<div className="mx-auto max-w-3xl space-y-4">
								<Card className="space-y-2.5">
									<div className="mb-1">
										<h3 className="text-sm font-bold text-(--text)">{t('machine.shortcutsTitle')}</h3>
										<p className="mt-0.5 text-xs text-(--text-muted)">{t('machine.shortcutsSub')}</p>
									</div>
									<Toggle
										checked={actionButtons.ssh}
										onCheckedChange={(v) => void handleToggleActionButton('ssh', v)}
										label={t('machine.showSshLabel')}
										description={t('machine.showSshDesc')}
									/>
									{systemInfo?.hasVscode !== false && (
										<Toggle
											checked={actionButtons.vscode}
											onCheckedChange={(v) => void handleToggleActionButton('vscode', v)}
											label={t('machine.showVscodeLabel')}
											description={t('machine.showVscodeDesc')}
										/>
									)}
									<Toggle
										checked={actionButtons.rdp}
										onCheckedChange={(v) => void handleToggleActionButton('rdp', v)}
										label={t('machine.showRdpLabel')}
										description={t('machine.showRdpDesc')}
									/>
								</Card>
							</div>
						)}
					</PageContainer>
				</div>
			</AppShell>

			<CommandPalette
				open={searchOpen}
				onOpenChange={setSearchOpen}
				query={searchQuery}
				onQueryChange={(val) => {
					setSearchQuery(val);
					if (val && activeTab !== 'devices') setActiveTab('devices');
				}}
				items={paletteItems}
				filters={paletteFilters}
				onFilterSelect={(filter) => {
					if (filter.id === 'site-all') {
						setSelectedSiteId('all');
						setSearchQuery('');
						setActiveTab('devices');
						return false;
					}
					if (filter.id.startsWith('site:')) {
						setSelectedSiteId(filter.id.slice(5));
						setActiveTab('devices');
						return false;
					}
				}}
				placeholder={`${t('common.search')} — site: type: os:`}
			/>

			<ToastBanner toast={toast} />

			{/* Add Site Modal */}
			<Modal open={showAddSite} onClose={() => setShowAddSite(false)} title={t('modal.addSiteTitle')} maxWidth="max-w-sm">
				<form
					onSubmit={async (e) => {
						e.preventDefault();
						if (!newSiteName.trim()) return;
						const created = await handleCreateSite(newSiteName);
						setNewSiteName('');
						setNewDevSiteId(created.id);
						setScanSiteId(created.id);
						setShowAddSite(false);
						showToast('ok', t('toast.siteAdded', { name: created.name }));
					}}
					className="space-y-4"
				>
					<Input required value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} placeholder={t('modal.siteNamePlaceholder')} />
					<div className="flex justify-end gap-2">
						<Button variant="secondary" onClick={() => setShowAddSite(false)}>
							{t('common.cancel')}
						</Button>
						<Button type="submit">{t('common.save')}</Button>
					</div>
				</form>
			</Modal>

			{/* Add Device Modal */}
			<Modal
				open={showAddDevice}
				onClose={() => setShowAddDevice(false)}
				title={t('modal.addDeviceTitle')}
				subtitle={user ? t('modal.addDeviceSubCloud') : t('modal.addDeviceSubLocal')}
				maxWidth="max-w-md"
			>
				<form onSubmit={handleAddDeviceSubmit} className="space-y-3.5">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('common.site')}</label>
						<Selector value={newDevSiteId} options={sites.map((s) => ({ value: s.id, label: s.name }))} onChange={setNewDevSiteId} />
					</div>
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.nameLabel')}</label>
						<Input required value={newDevName} onChange={(e) => setNewDevName(e.target.value)} placeholder="Workstation" />
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.macLabel')}</label>
							<Input required value={newDevMac} onChange={(e) => setNewDevMac(e.target.value)} placeholder="C8:7F:54:CE:8B:4F" className="font-mono" />
						</div>
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.lanIpLabel')}</label>
							<Input value={newDevIp} onChange={(e) => setNewDevIp(e.target.value)} placeholder="192.168.1.58" className="font-mono" />
						</div>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.typeLabel')}</label>
							<Selector
								value={newDevType}
								options={deviceTypeOptions}
								onChange={(val) => {
									setNewDevType(val);
									if (val === 'console') setNewDevOs('playstation');
								}}
							/>
						</div>
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.osLabel')}</label>
							<Selector
								value={newDevOs}
								options={osOptions}
								onChange={(val) => {
									setNewDevOs(val);
									if (val === 'playstation') setNewDevType('console');
								}}
							/>
						</div>
					</div>
					{(newDevType === 'console' || newDevOs === 'playstation') && (
						<div className="space-y-3 rounded-2xl border border-blue-500/25 bg-blue-500/8 p-3">
							<div>
								<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">PlayStation Model</label>
								<Selector
									value={newDevConsolePlatform}
									options={[
										{ value: 'ps3', label: 'PlayStation 3 (HEN + webMAN MOD)' },
										{ value: 'ps4', label: 'PlayStation 4 (Sony DDP)' },
										{ value: 'ps5', label: 'PlayStation 5 (Sony DDP)' },
									]}
									onChange={(val) => setNewDevConsolePlatform(val as ConsolePlatform)}
								/>
							</div>
							{newDevConsolePlatform !== 'ps3' && (
								<div>
									<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">PSN Wake Credential (optioneel)</label>
									<Input
										value={newDevPsnCred}
										onChange={(e) => setNewDevPsnCred(e.target.value)}
										placeholder="64-hex Second Screen token (optioneel)"
										className="font-mono text-xs"
									/>
								</div>
							)}
						</div>
					)}
					<div className="flex justify-end gap-2 pt-2">
						<Button variant="secondary" onClick={() => setShowAddDevice(false)}>
							{t('common.cancel')}
						</Button>
						<Button type="submit">{t('common.save')}</Button>
					</div>
				</form>
			</Modal>

			{/* Optional Xernerx Cloud Sync Modal */}
			<Modal open={showSyncModal} onClose={() => setShowSyncModal(false)} title={t('modal.cloudTitle')} subtitle={t('modal.cloudSub')} maxWidth="max-w-md">
				<div className="mb-4">
					<Tabs
						fullWidth
						size="sm"
						activeTab={authMode}
						onChange={(id) => setAuthMode(id as 'login' | 'register')}
						tabs={[
							{ id: 'login', label: t('common.login') },
							{ id: 'register', label: t('common.register') },
						]}
					/>
				</div>

				<form onSubmit={handleCloudAuthSubmit} className="space-y-3.5">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.usernameLabel')}</label>
						<Input required value={username} onChange={(e) => setUsername(e.target.value)} />
					</div>
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.passwordLabel')}</label>
						<Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
						{authMode === 'register' &&
							(() => {
								const pw = getPasswordChecks(password);
								const rules = [
									[pw.minLength, t('modal.pwRuleLength')],
									[pw.uppercase, t('modal.pwRuleUpper')],
									[pw.number, t('modal.pwRuleNumber')],
									[pw.special, t('modal.pwRuleSpecial')],
								] as const;
								return (
									<div className="mt-2 grid grid-cols-2 gap-1.5">
										{rules.map(([ok, label]) => (
											<div
												key={label}
												className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
													ok
														? 'border-[var(--accent-green)]/35 bg-[var(--accent-green)]/10 text-[var(--accent-green)]'
														: 'border-(--border)/12 bg-(--background)/45 text-(--text-muted)'
												}`}
											>
												<span>{ok ? '✓' : '○'}</span>
												<span>{label}</span>
											</div>
										))}
									</div>
								);
							})()}
					</div>

					{authMode === 'register' && (
						<Toggle
							variant="check"
							card
							checked={acceptedTerms}
							onCheckedChange={setAcceptedTerms}
							label={
								<span className="text-xs leading-relaxed font-normal text-(--text-muted)">
									{t('legal.registerConsent')}{' '}
									<button
										type="button"
										onClick={(e) => {
											e.stopPropagation();
											if (window.pulseDesktop) {
												void window.pulseDesktop.openExternalUrl('https://xernerx.com/terms');
											} else {
												window.open('https://xernerx.com/terms', '_blank', 'noopener,noreferrer');
											}
										}}
										className="cursor-pointer font-semibold text-(--text) underline decoration-(--border)/40 underline-offset-2 transition hover:text-(--accent)"
									>
										{t('legal.terms')}
									</button>{' '}
									{t('legal.and')}{' '}
									<button
										type="button"
										onClick={(e) => {
											e.stopPropagation();
											if (window.pulseDesktop) {
												void window.pulseDesktop.openExternalUrl('https://xernerx.com/privacy');
											} else {
												window.open('https://xernerx.com/privacy', '_blank', 'noopener,noreferrer');
											}
										}}
										className="cursor-pointer font-semibold text-(--text) underline decoration-(--border)/40 underline-offset-2 transition hover:text-(--accent)"
									>
										{t('legal.privacy')}
									</button>
									.
								</span>
							}
						/>
					)}

					{authError && <Alert variant="danger">{authError}</Alert>}

					<Button type="submit" loading={authLoading} className="w-full" size="lg">
						{authLoading ? t('modal.connectingSyncing') : authMode === 'login' ? t('modal.loginAndSync') : t('modal.registerAndSync')}
					</Button>

					<p className="text-center text-[11px] leading-relaxed text-(--text-muted)">
						{t('legal.agreePrefix')}{' '}
						<button
							type="button"
							onClick={() =>
								window.pulseDesktop ? void window.pulseDesktop.openExternalUrl('https://xernerx.com/terms') : window.open('https://xernerx.com/terms', '_blank', 'noopener,noreferrer')
							}
							className="cursor-pointer font-semibold text-(--text) underline decoration-(--border)/40 underline-offset-2 transition hover:text-(--accent)"
						>
							{t('legal.terms')}
						</button>{' '}
						{t('legal.and')}{' '}
						<button
							type="button"
							onClick={() =>
								window.pulseDesktop
									? void window.pulseDesktop.openExternalUrl('https://xernerx.com/privacy')
									: window.open('https://xernerx.com/privacy', '_blank', 'noopener,noreferrer')
							}
							className="cursor-pointer font-semibold text-(--text) underline decoration-(--border)/40 underline-offset-2 transition hover:text-(--accent)"
						>
							{t('legal.privacy')}
						</button>
						.
					</p>
				</form>
			</Modal>

			{/* Glassmorphic Confirm Modal (replaces window.confirm!) */}
			<ConfirmModal
				open={Boolean(confirmDialog)}
				title={confirmDialog?.title || ''}
				message={confirmDialog?.message || ''}
				confirmLabel={confirmDialog?.confirmLabel}
				cancelLabel={t('common.cancel')}
				danger={confirmDialog?.danger}
				onConfirm={() => {
					void confirmDialog?.onConfirm();
				}}
				onCancel={() => setConfirmDialog(null)}
			/>

			<DownloadAppsModal
				open={showDownloads}
				onClose={() => setShowDownloads(false)}
				apiBaseUrl={state.apiBaseUrl || DEFAULT_CLOUD_API}
				currentDesktopVersion={systemInfo?.appVersion}
				desktopAutoUpdate={
					window.pulseDesktop
						? {
								status: updateInfo.status,
								progress: updateInfo.progress,
								downloaded: updateInfo.downloaded,
								downloading: updateInfo.downloading,
								installing: updateInfo.installing,
								latestVersion: updateInfo.latestVersion,
								error: updateInfo.error,
							}
						: undefined
				}
				onInstallDesktopUpdate={window.pulseDesktop ? handleInstallDesktopUpdate : undefined}
				onCheckDesktopUpdate={window.pulseDesktop ? () => checkForAppUpdates(false) : undefined}
				onReleasesLoaded={(info) =>
					setUpdateInfo((prev) => ({
						...prev,
						checking: false,
						latestVersion: info.latestDesktopVersion || prev.latestVersion,
						downloadUrl: info.desktopDownloadUrl || prev.downloadUrl,
						updateAvailable: info.desktopUpdateAvailable || prev.updateAvailable,
					}))
				}
				t={t}
			/>

			<EditDeviceModal
				device={editingDevice}
				sites={sites}
				deviceTypeOptions={deviceTypeOptions}
				osOptions={osOptions}
				onClose={() => setEditingDevice(null)}
				onSave={handleEditDeviceSave}
				locale={activeLocale}
				t={t}
			/>

			<RemoteRdpModal
				device={rdpConfigDevice}
				onClose={() => setRdpConfigDevice(null)}
				onSave={handleSaveRemoteRdp}
				onTestRemote={
					window.pulseDesktop
						? async (target) => {
								if (target.mode === 'cloudflare') {
									showToast('pending', t('action.rdpOpeningCloudflare', { name: target.deviceName, host: target.host }));
								} else {
									showToast('ok', t('action.rdpOpening', { name: target.deviceName, host: target.host }));
								}
								const res = await window.pulseDesktop?.launchRdp({
									host: target.host,
									port: target.port,
									mode: target.mode,
								});
								if (res && !res.ok) {
									showToast('err', t('action.rdpFailed', { error: res.error || 'Unknown error' }));
								} else if (target.mode === 'cloudflare') {
									showToast('ok', t('action.rdpOpening', { name: target.deviceName, host: target.host }));
								}
							}
						: undefined
				}
				t={t}
			/>

			{/* Setup Pop-up Wizard */}
			{showWizard && systemInfo && (
				<PermissionWizard
					systemInfo={systemInfo}
					sites={sites}
					initialSiteId={state.siteId}
					onCreateSite={handleCreateSite}
					onComplete={handleWizardComplete}
					onClose={() => setShowWizard(false)}
					t={t}
				/>
			)}
		</>
	);
}
