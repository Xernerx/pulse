/** @format */

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	Activity,
	Cloud,
	Cpu,
	Download,
	ExternalLink,
	Gamepad2,
	Globe,
	HardDrive,
	Laptop,
	Lock,
	LogOut,
	Monitor,
	Moon,
	Network,
	PanelLeftClose,
	PanelLeftOpen,
	Plus,
	Power,
	Radar,
	RefreshCw,
	RotateCcw,
	Server,
	Shield,
	Terminal,
	Trash2,
	Zap,
} from 'lucide-react';
import {
	createTranslator,
	createWolClient,
	detectSystemLocale,
	getPasswordChecks,
	type ConsolePlatform,
	type Device,
	type DeviceOs,
	type DeviceType,
	type DiscoveredLanDevice,
	type NetworkSite,
	type PanelServer,
	type PowerAction,
	type PulseLocale,
	type UserProfile,
} from '@xernerx/pulse-shared';
import {
	Badge,
	Button,
	ConfirmModal,
	DeviceTile,
	DeviceTypeIcon,
	DownloadAppsModal,
	HeaderSearch,
	Input,
	Modal,
	NetworkMesh,
	PANEL_SIDEBAR_ITEMS,
	RefreshStatusButton,
	Selector,
	ServersView,
	ToastBanner,
	useRefreshTracker,
	XernerxBanner,
	XernerxLogo,
	type PanelEmbedState,
	type PanelNavTab,
	type PanelSidebarServer,
} from '@xernerx/pulse-ui';
import { ServersTab } from '@/components/ServersTab';

const STORAGE_TOKEN_KEY = 'xernerx_pulse_token';

type ActiveTab = 'devices' | 'servers' | 'networks' | 'scanner';

function formatUptime(seconds?: number): string {
	if (!seconds || seconds <= 0) return '-';
	const days = Math.floor(seconds / 86400);
	const hours = Math.floor((seconds % 86400) / 3600);
	const mins = Math.floor((seconds % 3600) / 60);
	if (days > 0) return `${days}d ${hours}h`;
	if (hours > 0) return `${hours}h ${mins}m`;
	return `${mins}m`;
}

export default function PulseCloudDashboard() {
	const [locale, setLocale] = useState<PulseLocale>('en');
	const t = useMemo(() => createTranslator(locale), [locale]);

	useEffect(() => {
		setLocale(detectSystemLocale());
	}, []);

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

	const clientRef = useRef(
		createWolClient({
			apiBaseUrl: '',
			relayWsUrl: process.env.NEXT_PUBLIC_RELAY_WS_URL || '',
		})
	);

	const [authReady, setAuthReady] = useState(false);
	const [user, setUser] = useState<UserProfile | null>(null);
	const [relayUrl, setRelayUrl] = useState<string>(process.env.NEXT_PUBLIC_RELAY_WS_URL || '');
	const [relayConnected, setRelayConnected] = useState(false);

	// Auth form
	const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [displayName, setDisplayName] = useState('');
	const [acceptedTerms, setAcceptedTerms] = useState(false);
	const [authError, setAuthError] = useState<string | null>(null);
	const [authLoading, setAuthLoading] = useState(false);

	// Shell & Navigation (mirrors Desktop 1:1)
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	const [activeTab, setActiveTab] = useState<ActiveTab>('devices');
	const [networksView, setNetworksView] = useState<'mesh' | 'list'>('mesh');
	const [searchOpen, setSearchOpen] = useState(false);
	const [searchQuery, setSearchQuery] = useState('');
	const [selectedSiteId, setSelectedSiteId] = useState<string>('all');

	// Data
	const [sites, setSites] = useState<NetworkSite[]>([]);
	const [devices, setDevices] = useState<Device[]>([]);
	const [servers, setServers] = useState<PanelServer[]>([]);
	const [panelSubTab, setPanelSubTab] = useState<PanelNavTab>('overview');
	const [panelRefreshSignal, setPanelRefreshSignal] = useState(0);
	const refreshTracker = useRefreshTracker();
	const { beginTask, endTask, trackTask } = refreshTracker;
	const pingTaskTokenRef = useRef<string | null>(null);
	const scanTaskTokenRef = useRef<string | null>(null);
	const panelReloadTaskTokenRef = useRef<string | null>(null);
	const [selectedPanelServerId, setSelectedPanelServerId] = useState<string | null>(null);
	const [selectedPanelServerName, setSelectedPanelServerName] = useState<string>('');
	const [sidebarPanelServers, setSidebarPanelServers] = useState<PanelSidebarServer[]>([]);
	const [panelEmbedState, setPanelEmbedState] = useState<PanelEmbedState>({
		tab: 'overview',
		authenticated: false,
		canManageUsers: true,
		canManageSettings: true,
	});
	const [loadingData, setLoadingData] = useState(false);
	const [toast, setToast] = useState<{ type: 'ok' | 'err' | 'pending'; text: string } | null>(null);
	const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [pendingActions, setPendingActions] = useState<Record<string, { action: 'wake' | PowerAction; name: string; phase: 'starting' | 'rebooting'; startedAt: number }>>({});
	const prevOnlineRef = useRef<Map<string, boolean>>(new Map());

	// Confirm dialog (replaces window.confirm)
	const [confirmDialog, setConfirmDialog] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		danger?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);

	// Modals
	const [showDownloads, setShowDownloads] = useState(false);
	const [showAddSite, setShowAddSite] = useState(false);
	const [newSiteName, setNewSiteName] = useState('');
	const [newSiteSubnet, setNewSiteSubnet] = useState('');
	const [newSiteBroadcast, setNewSiteBroadcast] = useState('');

	const [showAddDevice, setShowAddDevice] = useState(false);
	const [newDevSiteId, setNewDevSiteId] = useState('');
	const [newDevName, setNewDevName] = useState('');
	const [newDevMac, setNewDevMac] = useState('');
	const [newDevIp, setNewDevIp] = useState('');
	const [newDevType, setNewDevType] = useState<DeviceType>('workstation');
	const [newDevOs, setNewDevOs] = useState<DeviceOs>('windows');
	const [newDevConsolePlatform, setNewDevConsolePlatform] = useState<ConsolePlatform>('ps4');
	const [newDevPsnCred, setNewDevPsnCred] = useState('');
	const [pingingIds, setPingingIds] = useState<Record<string, boolean>>({});
	const [pingMsMap, setPingMsMap] = useState<Record<string, number | undefined>>({});
	const devicesRef = useRef<Device[]>([]);

	// Scanner tab
	const [scanSiteId, setScanSiteId] = useState('');
	const [scanning, setScanning] = useState(false);
	const [scanResults, setScanResults] = useState<DiscoveredLanDevice[]>([]);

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

	// Fire browser notification + toast when a watched device comes online or goes offline
	useEffect(() => {
		if (!user) return;
		const prevMap = prevOnlineRef.current;
		const siteLookup = new Map(sites.map((s) => [s.id, s.name]));

		for (const d of devices) {
			const prevOnline = prevMap.get(d.id);
			prevMap.set(d.id, d.online);
			if (prevOnline === undefined || prevOnline === d.online) continue;
			if (!d.notifyOnStatusChange) continue;

			const siteName = siteLookup.get(d.siteId) || t('common.cloud');
			const title = d.online ? t('devices.notifyOnlineTitle', { name: d.name }) : t('devices.notifyOfflineTitle', { name: d.name });
			const body = d.online ? t('devices.notifyOnlineBody', { name: d.name, site: siteName }) : t('devices.notifyOfflineBody', { name: d.name, site: siteName });

			if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
				try {
					new window.Notification(title, { body, icon: '/brand/icon.png' });
				} catch {}
			}

			if (!pendingActions[d.id]) {
				showToast(d.online ? 'ok' : 'err', title);
			}
		}
	}, [user, devices, sites, pendingActions, showToast, t]);

	const handleToggleDeviceNotify = useCallback(
		async (device: Device) => {
			const nextVal = !device.notifyOnStatusChange;
			if (nextVal && typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default') {
				const perm = await window.Notification.requestPermission().catch(() => 'denied');
				if (perm !== 'granted') {
					showToast('err', t('devices.notifyPermissionDenied'));
				}
			}

			setDevices((prev) => prev.map((d) => (d.id === device.id ? { ...d, notifyOnStatusChange: nextVal } : d)));
			try {
				await clientRef.current.updateDevice(device.id, { notifyOnStatusChange: nextVal });
				showToast('ok', nextVal ? t('devices.notifyEnabledToast', { name: device.name }) : t('devices.notifyDisabledToast', { name: device.name }));
			} catch (err) {
				setDevices((prev) => prev.map((d) => (d.id === device.id ? { ...d, notifyOnStatusChange: !nextVal } : d)));
				showToast('err', err instanceof Error ? err.message : 'Update failed');
			}
		},
		[showToast, t]
	);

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

	const pingGenericDevicesViaMesh = useCallback(async (list: Device[]) => {
		const bySite = new Map<string, string[]>();
		for (const d of list) {
			if (d.kind !== 'generic' || d.consolePlatform) continue;
			if (!d.lanIp && !d.tailscaleIp && !d.macAddress) continue;
			const arr = bySite.get(d.siteId) ?? [];
			arr.push(d.id);
			bySite.set(d.siteId, arr);
		}
		if (bySite.size === 0) return;

		const batches = await Promise.all(
			Array.from(bySite.entries()).map(async ([siteId, ids]) => {
				try {
					const res = await clientRef.current.pingSite(siteId, ids);
					return res.results;
				} catch {
					return [];
				}
			})
		);

		const allResults = batches.flat();
		if (allResults.length === 0) return;
		const byId = new Map(allResults.map((r) => [r.deviceId, r]));
		const now = new Date().toISOString();

		setPingMsMap((prev) => {
			const next = { ...prev };
			for (const r of allResults) {
				next[r.deviceId] = r.online ? r.latencyMs : undefined;
			}
			return next;
		});

		setDevices((prev) =>
			prev.map((d) => {
				const r = byId.get(d.id);
				if (!r) return d;
				return {
					...d,
					online: r.online,
					lanIp: r.resolvedIp || d.lanIp,
					lastSeenAt: r.online ? now : d.lastSeenAt,
				};
			})
		);
	}, []);

	const pingingAny = Object.values(pingingIds).some(Boolean);
	useEffect(() => {
		const isNl = locale === 'nl';
		if (pingingAny && !pingTaskTokenRef.current) {
			pingTaskTokenRef.current = beginTask(isNl ? 'Apparaten pingen' : 'Pinging devices');
		} else if (!pingingAny && pingTaskTokenRef.current) {
			endTask(pingTaskTokenRef.current);
			pingTaskTokenRef.current = null;
		}
	}, [pingingAny, locale, beginTask, endTask]);

	useEffect(() => {
		const isNl = locale === 'nl';
		if (scanning && !scanTaskTokenRef.current) {
			scanTaskTokenRef.current = beginTask(isNl ? 'Netwerk scannen' : 'Scanning network');
		} else if (!scanning && scanTaskTokenRef.current) {
			endTask(scanTaskTokenRef.current);
			scanTaskTokenRef.current = null;
		}
	}, [scanning, locale, beginTask, endTask]);

	const refreshData = useCallback(async () => {
		const isNl = locale === 'nl';
		setLoadingData(true);
		try {
			const [sitesRes, devicesRes, serversRes] = await Promise.all([
				trackTask(() => clientRef.current.listSites(), isNl ? 'Netwerken synchroniseren' : 'Syncing networks'),
				trackTask(() => clientRef.current.listDevices(), isNl ? 'Apparaten synchroniseren' : 'Syncing devices'),
				trackTask(() => clientRef.current.listServers().catch(() => ({ servers: [] as PanelServer[] })), isNl ? 'Panel servers synchroniseren' : 'Syncing Panel servers'),
			]);
			setSites(sitesRes.sites);
			setDevices(devicesRes.devices);
			setServers(serversRes.servers);
			if (sitesRes.sites.length > 0) {
				setNewDevSiteId((prev) => prev || sitesRes.sites[0]!.id);
				setScanSiteId((prev) => prev || sitesRes.sites[0]!.id);
			}
			// Check generic LAN devices (Chromecast, Hue, Routers, Extenders, etc.) via each site's online mesh bridge
			void pingGenericDevicesViaMesh(devicesRes.devices);
			// Poll any PlayStation / console devices via their site's online bridge
			const consoles = devicesRes.devices.filter((d) => Boolean(d.consolePlatform && d.lanIp));
			if (consoles.length > 0) {
				void Promise.all(
					consoles.map(async (cd) => {
						try {
							const res = await clientRef.current.pollConsole(cd.id);
							return { id: cd.id, res };
						} catch {
							return null;
						}
					})
				).then((results) => {
					const byId = new Map(results.filter((x): x is NonNullable<typeof x> => Boolean(x)).map((x) => [x.id, x.res]));
					if (byId.size === 0) return;
					const now = new Date().toISOString();
					setDevices((prev) =>
						prev.map((d) => {
							const r = byId.get(d.id);
							if (!r) return d;
							return {
								...d,
								online: r.online,
								lastSeenAt: r.online ? now : d.lastSeenAt,
								telemetry: {
									...(d.telemetry ?? { cpuPercent: 0, ramPercent: 0, ramUsedMb: 0, ramTotalMb: 0, uptimeSeconds: 0, os: 'playstation' as const, timestamp: now }),
									...(r.telemetry ?? {}),
									consoleState: r.consoleState,
									timestamp: now,
								},
							};
						})
					);
				});
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to load data');
		} finally {
			setLoadingData(false);
		}
	}, [locale, pingGenericDevicesViaMesh, trackTask, showToast]);

	useEffect(() => {
		devicesRef.current = devices;
	}, [devices]);

	useEffect(() => {
		if (!user) return;
		const timer = setInterval(() => {
			void pingGenericDevicesViaMesh(devicesRef.current);
			const consoles = devicesRef.current.filter((d) => Boolean(d.consolePlatform && d.lanIp));
			if (consoles.length === 0) return;
			void Promise.all(
				consoles.map(async (cd) => {
					try {
						const res = await clientRef.current.pollConsole(cd.id);
						return { id: cd.id, res };
					} catch {
						return null;
					}
				})
			).then((results) => {
				const byId = new Map(results.filter((x): x is NonNullable<typeof x> => Boolean(x)).map((x) => [x.id, x.res]));
				if (byId.size === 0) return;
				const now = new Date().toISOString();
				setDevices((prev) =>
					prev.map((d) => {
						const r = byId.get(d.id);
						if (!r) return d;
						return {
							...d,
							online: r.online,
							lastSeenAt: r.online ? now : d.lastSeenAt,
							telemetry: {
								...(d.telemetry ?? { cpuPercent: 0, ramPercent: 0, ramUsedMb: 0, ramTotalMb: 0, uptimeSeconds: 0, os: 'playstation' as const, timestamp: now }),
								...(r.telemetry ?? {}),
								consoleState: r.consoleState,
								timestamp: now,
							},
						};
					})
				);
			});
		}, 25_000);
		return () => clearInterval(timer);
	}, [pingGenericDevicesViaMesh, user]);

	const handlePingDevice = useCallback(
		async (device: Device) => {
			setPingingIds((prev) => ({ ...prev, [device.id]: true }));
			showToast('pending', t('action.pingPending', { name: device.name }));
			try {
				const res = await clientRef.current.pingSite(device.siteId, [device.id]);
				const hit = res.results.find((r) => r.deviceId === device.id);
				const now = new Date().toISOString();
				const isOnline = Boolean(hit?.online);
				setPingMsMap((prev) => ({ ...prev, [device.id]: isOnline ? hit?.latencyMs : undefined }));
				setDevices((prev) =>
					prev.map((d) =>
						d.id === device.id
							? {
									...d,
									online: isOnline,
									lanIp: hit?.resolvedIp || d.lanIp,
									lastSeenAt: isOnline ? now : d.lastSeenAt,
								}
							: d
					)
				);
				if (isOnline) {
					showToast('ok', typeof hit?.latencyMs === 'number' ? t('toast.pingOnline', { name: device.name, ms: hit.latencyMs }) : t('toast.pingOnlineNoMs', { name: device.name }));
				} else {
					showToast('err', t('toast.pingOffline', { name: device.name }));
				}
			} catch (err) {
				showToast('err', err instanceof Error ? err.message : t('toast.pingOffline', { name: device.name }));
			} finally {
				setPingingIds((prev) => ({ ...prev, [device.id]: false }));
			}
		},
		[showToast, t]
	);

	const handlePingConsole = useCallback(
		async (device: Device) => {
			setPingingIds((prev) => ({ ...prev, [device.id]: true }));
			showToast('pending', t('action.pingPending', { name: device.name }));
			try {
				const res = await clientRef.current.pollConsole(device.id);
				const now = new Date().toISOString();
				setDevices((prev) =>
					prev.map((d) =>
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
					)
				);
				if (res.online) {
					const extra = res.telemetry?.nowPlaying ? ` • ${res.telemetry.nowPlaying}` : typeof res.telemetry?.cpuTempC === 'number' ? ` • CELL ${res.telemetry.cpuTempC}°C` : '';
					showToast('ok', `${t('toast.pingOnlineNoMs', { name: device.name })}${extra}`);
				} else if (res.consoleState === 'standby') {
					showToast('ok', `${device.name}: Rest Mode (Standby)`);
				} else {
					showToast('err', t('toast.pingOffline', { name: device.name }));
				}
			} catch (err) {
				showToast('err', err instanceof Error ? err.message : t('toast.pingOffline', { name: device.name }));
			} finally {
				setPingingIds((prev) => ({ ...prev, [device.id]: false }));
			}
		},
		[showToast, t]
	);

	useEffect(() => {
		const token = window.localStorage.getItem(STORAGE_TOKEN_KEY);
		if (!token) {
			setAuthReady(true);
			return;
		}
		clientRef.current.setToken(token);
		clientRef.current
			.me()
			.then((res) => {
				setUser(res.user);
				if (res.relayUrl) setRelayUrl(res.relayUrl);
				return refreshData();
			})
			.catch(() => {
				window.localStorage.removeItem(STORAGE_TOKEN_KEY);
				clientRef.current.setToken(null);
			})
			.finally(() => setAuthReady(true));
	}, [refreshData]);

	useEffect(() => {
		if (!user || !relayUrl) return;
		const disconnect = clientRef.current.connectRealtime(
			(msg) => {
				if (msg.type === 'presence:snapshot') {
					const byId = new Map(msg.devices.map((p) => [p.deviceId, p]));
					setDevices((prev) =>
						prev.map((d) => {
							const p = byId.get(d.id);
							if (!p) return d.kind === 'managed' ? { ...d, online: false } : d;
							return {
								...d,
								siteId: p.siteId || d.siteId,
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
										siteId: p.siteId || d.siteId,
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
					setServers((prev) =>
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
					setServers((prev) =>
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
			(connected) => setRelayConnected(connected),
			relayUrl
		);
		return disconnect;
	}, [user, relayUrl]);

	const handleAuthSubmit = async (e: React.FormEvent) => {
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
			const res =
				authMode === 'login'
					? await clientRef.current.login({ username, password })
					: await clientRef.current.register({
							username,
							password,
							displayName: displayName || username,
						});
			window.localStorage.setItem(STORAGE_TOKEN_KEY, res.token);
			setUser(res.user);
			setPassword('');
			const me = await clientRef.current.me();
			if (me.relayUrl) setRelayUrl(me.relayUrl);
			await refreshData();
		} catch (err) {
			setAuthError(err instanceof Error ? err.message : 'Authentication failed');
		} finally {
			setAuthLoading(false);
		}
	};

	const handleLogout = () => {
		window.localStorage.removeItem(STORAGE_TOKEN_KEY);
		clientRef.current.setToken(null);
		setUser(null);
		setSites([]);
		setDevices([]);
		setServers([]);
		setRelayConnected(false);
	};

	const requestDeleteServer = (server: PanelServer) => {
		setConfirmDialog({
			title: `Remove ${server.name}`,
			message: `Remove Panel server "${server.name}" from your Pulse account?`,
			confirmLabel: t('common.delete'),
			danger: true,
			onConfirm: async () => {
				setConfirmDialog(null);
				try {
					await clientRef.current.deleteServer(server.id);
					setServers((prev) => prev.filter((s) => s.id !== server.id));
					showToast('ok', `Removed server ${server.name}`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Failed to remove server');
				}
			},
		});
	};

	const handleCreateSite = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!newSiteName.trim()) return;
		try {
			const { site } = await clientRef.current.createSite({
				name: newSiteName.trim(),
				subnetCidr: newSiteSubnet.trim() || undefined,
				broadcastIp: newSiteBroadcast.trim() || undefined,
			});
			setSites((prev) => [...prev, site]);
			setNewDevSiteId(site.id);
			setScanSiteId(site.id);
			setNewSiteName('');
			setNewSiteSubnet('');
			setNewSiteBroadcast('');
			setShowAddSite(false);
			showToast('ok', t('toast.siteAdded', { name: site.name }));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to create site');
		}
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
					await clientRef.current.deleteSite(site.id);
					setSites((prev) => prev.filter((s) => s.id !== site.id));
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
			const { site } = await clientRef.current.updateSite(siteId, { name: trimmed });
			setSites((prev) => prev.map((s) => (s.id === siteId ? site : s)));
			showToast('ok', t('toast.settingSaved'));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to rename site');
		}
	};

	const handleCreateDevice = async (e: React.FormEvent) => {
		e.preventDefault();
		const targetSite = newDevSiteId || sites[0]?.id;
		if (!targetSite) {
			showToast('err', t('toast.createSiteFirst'));
			return;
		}
		const isConsole = newDevType === 'console' || newDevOs === 'playstation';
		try {
			const { device } = await clientRef.current.createDevice({
				siteId: targetSite,
				name: newDevName.trim(),
				kind: 'generic',
				deviceType: isConsole ? 'console' : newDevType,
				os: isConsole ? 'playstation' : newDevOs,
				consolePlatform: isConsole ? newDevConsolePlatform : undefined,
				psnCredential: isConsole && newDevConsolePlatform !== 'ps3' && newDevPsnCred.trim() ? newDevPsnCred.trim() : undefined,
				macAddress: newDevMac.trim(),
				lanIp: newDevIp.trim() || undefined,
				sshPort: 22,
				rdpPort: 3389,
			});
			setDevices((prev) => [...prev, device]);
			setScanResults((prev) => prev.map((x) => (x.macAddress.toUpperCase() === device.macAddress.toUpperCase() ? { ...x, alreadySaved: true } : x)));
			setNewDevName('');
			setNewDevMac('');
			setNewDevIp('');
			setNewDevPsnCred('');
			setShowAddDevice(false);
			showToast('ok', t('toast.deviceSavedCloud', { name: device.name }));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : t('toast.checkMac'));
		}
	};

	const handleWake = async (device: Device) => {
		setPendingActions((prev) => ({
			...prev,
			[device.id]: { action: 'wake', name: device.name, phase: 'starting', startedAt: Date.now() },
		}));
		showToast('pending', t('action.wakePending', { name: device.name }));
		try {
			const res = await clientRef.current.wakeDevice(device);
			if (res.bridgeNames && res.bridgeNames.length > 0) {
				showToast('pending', `${t('action.wakePending', { name: device.name })} (${res.bridgeNames.join(', ')})`);
			}
		} catch (err) {
			setPendingActions((prev) => {
				const next = { ...prev };
				delete next[device.id];
				return next;
			});
			showToast('err', err instanceof Error ? err.message : 'Wake-on-LAN failed');
		}
	};

	const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({});

	const requestRemoteUpdate = (device: Device) => {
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
					await clientRef.current.sendPowerAction(device.id, action);
				} catch (err) {
					setPendingActions((prev) => {
						const next = { ...prev };
						delete next[device.id];
						return next;
					});
					showToast('err', err instanceof Error ? err.message : 'Power action failed');
				}
			},
		});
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
					await clientRef.current.deleteDevice(device.id);
					setDevices((prev) => prev.filter((d) => d.id !== device.id));
					showToast('ok', t('toast.deviceDeleted', { name: device.name }));
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Delete failed');
				}
			},
		});
	};

	const handleRemoteScan = async () => {
		const targetSite = scanSiteId || sites[0]?.id;
		if (!targetSite) {
			showToast('err', t('toast.createSiteFirst'));
			return;
		}
		setScanning(true);
		setScanResults([]);
		try {
			const res = await clientRef.current.scanSite(targetSite);
			setScanResults(res.devices);
			// Reflect any DHCP IP updates discovered by the remote bridge
			const ipByMac = new Map(res.devices.filter((d) => d.ip).map((d) => [d.macAddress.toUpperCase(), d.ip]));
			if (ipByMac.size > 0) {
				setDevices((prev) =>
					prev.map((d) => {
						const freshIp = ipByMac.get(d.macAddress.toUpperCase());
						return freshIp && freshIp !== d.lanIp ? { ...d, lanIp: freshIp } : d;
					})
				);
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Remote LAN scan failed');
		} finally {
			setScanning(false);
		}
	};

	const handleSaveScanned = async (item: DiscoveredLanDevice) => {
		const targetSite = scanSiteId || sites[0]?.id;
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
			const { device } = await clientRef.current.createDevice({
				siteId: targetSite,
				name: item.hostname || `Device ${item.ip}`,
				hostname: item.hostname,
				kind: item.kind,
				deviceType: item.deviceTypeHint || 'other',
				os: item.osHint || 'unknown',
				osVersion: item.osVersionHint,
				macAddress: item.macAddress,
				lanIp: item.ip,
				sshPort: 22,
				rdpPort: 3389,
			});
			setDevices((prev) => [...prev, device]);
			setScanResults((prev) => prev.map((x) => (x.macAddress === item.macAddress ? { ...x, alreadySaved: true } : x)));
			showToast('ok', t('toast.deviceSavedCloud', { name: device.name }));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Save failed');
		}
	};

	const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

	const visibleDevices = useMemo(() => {
		const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
		return devices.filter((d) => {
			if (selectedSiteId !== 'all' && d.siteId !== selectedSiteId) return false;
			if (tokens.length === 0) return true;
			const siteName = (siteById.get(d.siteId)?.name || '').toLowerCase();
			return tokens.every((tok) => {
				if (tok.startsWith('site:')) return siteName.includes(tok.slice(5));
				if (tok.startsWith('type:')) return d.deviceType.toLowerCase().includes(tok.slice(5));
				if (tok.startsWith('os:')) return `${d.os} ${d.osVersion || ''}`.toLowerCase().includes(tok.slice(3));
				const hay = `${d.name} ${d.hostname || ''} ${d.macAddress} ${d.lanIp || ''} ${d.os} ${d.osVersion || ''} ${d.deviceType} ${siteName}`.toLowerCase();
				return hay.includes(tok);
			});
		});
	}, [devices, selectedSiteId, searchQuery, siteById]);

	const headerIconBtn =
		'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-(--border)/15 bg-(--foreground)/50 text-(--text-muted) transition-all hover:border-(--accent)/40 hover:bg-(--accent)/20 hover:text-(--accent)';

	const suiteBodyStyle: React.CSSProperties = {
		background:
			'radial-gradient(circle at 50% 15%, color-mix(in srgb, var(--accent) 30%, var(--foreground)) 0%, var(--foreground) 75%), linear-gradient(135deg, color-mix(in srgb, var(--accent) 20%, var(--foreground)) 0%, var(--foreground) 50%, color-mix(in srgb, var(--accent) 20%, var(--foreground)) 100%)',
	};

	if (!authReady) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-(--background)">
				<div className="flex items-center gap-3 rounded-full border border-(--border)/10 bg-(--foreground)/40 px-5 py-3 text-sm text-(--text-muted) backdrop-blur-md">
					<Activity className="h-4 w-4 animate-pulse text-(--accent)" />
					<span>{t('common.loading')}</span>
				</div>
			</div>
		);
	}

	if (!user) {
		return (
			<div className="relative flex min-h-screen items-center justify-center p-4" style={suiteBodyStyle}>
				<div className="w-full max-w-md rounded-3xl border border-(--accent)/30 bg-(--background)/75 p-8 shadow-[0_0_40px_color-mix(in_srgb,var(--accent)_18%,transparent)] backdrop-blur-xl">
					<div className="mb-6 flex items-center gap-3.5">
						<div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<XernerxLogo className="h-7 w-7" />
						</div>
						<div>
							<h1 className="text-2xl font-bold tracking-tight text-(--text)">Xernerx Pulse</h1>
							<p className="text-xs text-(--text-muted)">{t('modal.cloudDashboardSub')}</p>
						</div>
					</div>

					<div className="mb-6 grid grid-cols-2 rounded-2xl border border-(--border)/10 bg-(--foreground)/60 p-1 text-sm">
						<button
							type="button"
							onClick={() => setAuthMode('login')}
							className={`cursor-pointer rounded-xl py-2 font-semibold transition ${
								authMode === 'login' ? 'bg-(--accent) text-(--accent-contrast) shadow-sm' : 'text-(--text-muted) hover:text-(--text)'
							}`}
						>
							{t('common.login')}
						</button>
						<button
							type="button"
							onClick={() => setAuthMode('register')}
							className={`cursor-pointer rounded-xl py-2 font-semibold transition ${
								authMode === 'register' ? 'bg-(--accent) text-(--accent-contrast) shadow-sm' : 'text-(--text-muted) hover:text-(--text)'
							}`}
						>
							{t('common.register')}
						</button>
					</div>

					<form onSubmit={handleAuthSubmit} className="space-y-4">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.usernameLabel')}</label>
							<Input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" />
						</div>

						{authMode === 'register' && (
							<div>
								<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.displayNameLabel')}</label>
								<Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Alex" />
							</div>
						)}

						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.passwordLabel')}</label>
							<Input type="password" required minLength={authMode === 'register' ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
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
							<label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-(--border)/12 bg-(--background)/45 px-3 py-2.5 text-xs text-(--text-muted)">
								<input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-(--accent)" />
								<span className="leading-relaxed">
									{t('legal.registerConsent')}{' '}
									<a
										href="https://xernerx.com/terms"
										target="_blank"
										rel="noopener noreferrer"
										className="font-semibold text-(--text) underline decoration-(--border)/40 underline-offset-2 transition hover:text-(--accent)"
									>
										{t('legal.terms')}
									</a>{' '}
									{t('legal.and')}{' '}
									<a
										href="https://xernerx.com/privacy"
										target="_blank"
										rel="noopener noreferrer"
										className="font-semibold text-(--text) underline decoration-(--border)/40 underline-offset-2 transition hover:text-(--accent)"
									>
										{t('legal.privacy')}
									</a>
									.
								</span>
							</label>
						)}

						{authError && (
							<div className="rounded-2xl border border-[var(--accent-red)]/35 bg-[var(--accent-red)]/12 px-4 py-2.5 text-xs font-medium text-[var(--accent-red)]">{authError}</div>
						)}

						<Button type="submit" loading={authLoading} className="w-full" size="lg">
							{authLoading ? t('modal.connectingSyncing') : authMode === 'login' ? t('modal.loginSubmit') : t('modal.registerSubmit')}
						</Button>
					</form>

					<div className="mt-5 space-y-3 border-t border-(--border)/10 pt-4 text-center">
						<button
							type="button"
							onClick={() => setShowDownloads(true)}
							className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-(--border)/15 bg-(--background)/55 px-4 py-2 text-xs font-semibold text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text)"
						>
							<Download className="h-3.5 w-3.5 text-(--accent)" />
							<span>{t('header.downloadApps')}</span>
						</button>
						<div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[10.5px] text-(--text-muted)">
							<a href="https://xernerx.com/terms" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
								{t('legal.termsShort')}
							</a>
							<span aria-hidden="true">·</span>
							<a href="https://xernerx.com/privacy" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
								{t('legal.privacyShort')}
							</a>
							<span aria-hidden="true">·</span>
							<a href="https://xernerx.com/cookies" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
								{t('legal.cookiesShort')}
							</a>
							<span aria-hidden="true">·</span>
							<a href="https://xernerx.com/security" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
								{t('legal.securityShort')}
							</a>
							<span aria-hidden="true">·</span>
							<a href="https://xernerx.com/license" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
								{t('legal.licenseShort')}
							</a>
						</div>
					</div>
				</div>

				<DownloadAppsModal open={showDownloads} onClose={() => setShowDownloads(false)} t={t} />
			</div>
		);
	}

	const navItems: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
		{ id: 'devices', label: t('nav.devices'), icon: Monitor },
		{ id: 'servers', label: t('nav.servers'), icon: Server },
		{ id: 'networks', label: t('nav.networks'), icon: Network },
		{ id: 'scanner', label: t('nav.scanner'), icon: Radar },
	];

	return (
		<div className="flex h-screen flex-col overflow-hidden bg-(--background)">
			{/* Seamless Xernerx Suite Top Header (identical to Desktop) */}
			<div className="shrink-0 bg-(--background)">
				<div className="h-[2px] w-full bg-gradient-to-r from-(--accent) via-(--hover-accent) to-(--accent)/70" />
				<header className="flex h-13 items-center justify-between px-3.5">
					{/* Left: Sidebar Toggle + Xernerx Pulse Brand */}
					<div className="flex items-center gap-3">
						<button
							type="button"
							aria-label={sidebarCollapsed ? t('header.sidebarOpen') : t('header.sidebarCollapse')}
							title={sidebarCollapsed ? t('header.sidebarOpen') : t('header.sidebarCollapse')}
							onClick={() => setSidebarCollapsed((v) => !v)}
							className={headerIconBtn}
						>
							{sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" strokeWidth={2.2} /> : <PanelLeftClose className="h-4 w-4" strokeWidth={2.2} />}
						</button>

						<div className="flex items-center select-none">
							<XernerxBanner label="PULSE" className="h-7 w-auto text-(--accent)" />
						</div>
					</div>

					{/* Right: Quick Actions + In-Place Ctrl+K Search + Refresh */}
					<div className="flex items-center gap-2">
						<button
							type="button"
							title={t('header.scanNetwork')}
							aria-label={t('header.scanNetwork')}
							onClick={() => setActiveTab('scanner')}
							className={`${headerIconBtn} ${activeTab === 'scanner' ? 'border-(--accent)/40 bg-(--accent)/20 text-(--accent)' : ''}`}
						>
							<Radar className="h-3.5 w-3.5" />
						</button>
						<button
							type="button"
							title={t('header.addDevice')}
							aria-label={t('header.addDevice')}
							onClick={() => {
								setActiveTab('devices');
								if (sites.length === 0) setShowAddSite(true);
								else setShowAddDevice(true);
							}}
							className={headerIconBtn}
						>
							<Plus className="h-3.5 w-3.5" />
						</button>
						<HeaderSearch
							open={searchOpen}
							onOpenChange={setSearchOpen}
							query={searchQuery}
							onQueryChange={(val) => {
								setSearchQuery(val);
								if (val && activeTab !== 'devices') setActiveTab('devices');
							}}
							sites={sites}
							devices={devices}
							activeSiteId={selectedSiteId}
							onSelectSite={(id) => {
								setSelectedSiteId(id);
								setActiveTab('devices');
							}}
							onAddSite={() => setShowAddSite(true)}
							onQuickWake={(d) => void handleWake(d)}
							t={t}
						/>
						<button type="button" title={t('header.downloadApps')} aria-label={t('header.downloadApps')} onClick={() => setShowDownloads(true)} className={headerIconBtn}>
							<Download className="h-3.5 w-3.5" />
						</button>
						{(() => {
							const isNl = locale === 'nl';
							const isViewingPanel = activeTab === 'servers' && Boolean(selectedPanelServerId);
							const idleRefreshTitle = isViewingPanel
								? isNl
									? `${selectedPanelServerName || 'Panel'} herladen`
									: `Reload ${selectedPanelServerName || 'Panel'}`
								: t('header.refreshCloud');

							return (
								<RefreshStatusButton
									isRefreshing={refreshTracker.isRefreshing}
									progress={refreshTracker.progress}
									completedTasks={refreshTracker.completedTasks}
									totalTasks={refreshTracker.totalTasks}
									tasks={refreshTracker.tasks}
									lastTasks={refreshTracker.lastTasks}
									syncingTitle={isNl ? 'Synchroniseren...' : 'Syncing...'}
									doneTitle={isNl ? 'Bijgewerkt' : 'Up to date'}
									idleTitle={idleRefreshTitle}
									ariaLabel={t('common.refresh')}
									onTriggerRefresh={() => {
										if (isViewingPanel) {
											setPanelRefreshSignal((n) => n + 1);
											return;
										}
										void refreshData();
										if (activeTab === 'servers') setPanelRefreshSignal((n) => n + 1);
									}}
								/>
							);
						})()}
					</div>
				</header>
			</div>

			<div className="flex min-h-0 flex-1 overflow-hidden bg-(--background)">
				{/* Seamless Xernerx Suite Sidebar (identical to Desktop) */}
				<aside className={`flex shrink-0 flex-col justify-between bg-(--background) pb-3 pt-1 transition-all duration-300 ${sidebarCollapsed ? 'w-16 px-2' : 'w-60 px-3'}`}>
					<nav className="flex flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden pt-2">
						<div className={`mt-1 mb-1 min-w-0 transition-all duration-300 ${sidebarCollapsed ? 'flex justify-center' : 'px-3'}`}>
							{sidebarCollapsed ? (
								<div className="h-px w-7 bg-gradient-to-r from-transparent via-(--border)/35 to-transparent" />
							) : (
								<span className="block truncate text-[10px] font-bold tracking-[0.12em] uppercase text-(--text-muted)">{t('nav.section.navigation')}</span>
							)}
						</div>

						{navItems.map((item) => {
							const Icon = item.icon;
							const active = activeTab === item.id;
							return (
								<React.Fragment key={item.id}>
									<button
										type="button"
										title={item.label}
										onClick={() => {
											if (item.id === 'servers' && activeTab === 'servers') {
												setSelectedPanelServerId(null);
												setSelectedPanelServerName('');
												setPanelSubTab('overview');
											}
											setActiveTab(item.id);
										}}
										className={`group relative flex w-full min-w-0 cursor-pointer items-center rounded-xl text-left text-[13.5px] transition-all duration-200 ${
											active ? 'bg-(--active-accent)/50 font-semibold text-(--text) shadow-xs' : 'font-medium text-(--text-muted) hover:bg-(--foreground)/35 hover:text-(--text)'
										} ${sidebarCollapsed ? 'justify-center px-0 py-2.5' : 'justify-start gap-3 px-3.5 py-2.5'}`}
									>
										{active && !sidebarCollapsed && <div className="absolute left-0 h-5 w-1 rounded-r-full bg-(--accent-readable,var(--accent))" />}
										<Icon className={`h-4 w-4 shrink-0 transition-transform group-hover:scale-110 ${active ? 'text-(--accent)' : ''}`} />
										{!sidebarCollapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
									</button>

									{item.id === 'servers' &&
										active &&
										!sidebarCollapsed &&
										(() => {
											const list =
												sidebarPanelServers.length > 0
													? sidebarPanelServers
													: selectedPanelServerId && selectedPanelServerName
														? [{ id: selectedPanelServerId, name: selectedPanelServerName, online: true }]
														: [];
											if (list.length === 0) return null;
											return (
												<div className="ml-4 mt-0.5 mb-1 flex flex-col gap-0.5 border-l border-(--border)/18 pl-2.5">
													{list.map((srv) => {
														const isSelected = selectedPanelServerId === srv.id;
														return (
															<React.Fragment key={srv.id}>
																<button
																	type="button"
																	title={srv.name}
																	onClick={() => {
																		setSelectedPanelServerId(srv.id);
																		setSelectedPanelServerName(srv.name);
																		setPanelSubTab('overview');
																	}}
																	className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[10.5px] font-bold tracking-wide uppercase transition ${
																		isSelected ? 'bg-(--accent)/12 text-(--accent)' : 'text-(--text-muted) hover:bg-(--foreground)/35 hover:text-(--text)'
																	}`}
																>
																	<span className={`h-1.5 w-1.5 shrink-0 rounded-full ${srv.online ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)/40'}`} />
																	<span className="truncate">{srv.name}</span>
																</button>
																{isSelected &&
																	PANEL_SIDEBAR_ITEMS.filter(
																		(sub) =>
																			!sub.requires ||
																			(sub.requires === 'users' && panelEmbedState.canManageUsers) ||
																			(sub.requires === 'settings' && panelEmbedState.canManageSettings)
																	).map((sub) => {
																		const SubIcon = sub.icon;
																		const subActive = panelSubTab === sub.id;
																		return (
																			<button
																				key={sub.id}
																				type="button"
																				onClick={() => setPanelSubTab(sub.id)}
																				className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
																					subActive
																						? 'bg-(--accent)/18 font-semibold text-(--accent)'
																						: 'font-medium text-(--text-muted) hover:bg-(--foreground)/35 hover:text-(--text)'
																				}`}
																			>
																				<SubIcon className="h-3.5 w-3.5 shrink-0" />
																				<span className="truncate">{sub.label}</span>
																			</button>
																		);
																	})}
															</React.Fragment>
														);
													})}
												</div>
											);
										})()}
								</React.Fragment>
							);
						})}
					</nav>

					{/* Bottom Account & Relay Status Card (identical to Desktop) */}
					<div className="mt-3 shrink-0 border-t border-(--border)/10 pt-3">
						{sidebarCollapsed ? (
							<button
								type="button"
								title={`${user.displayName || user.username} — ${t('common.logout')}`}
								onClick={handleLogout}
								className="mx-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-2xl border border-(--accent)/40 bg-(--accent)/18 text-(--accent) transition hover:border-[var(--accent-red)]/40 hover:text-[var(--accent-red)]"
							>
								<LogOut className="h-4 w-4" />
							</button>
						) : (
							<div
								className="flex items-center justify-between gap-2 rounded-2xl border border-(--accent)/30 p-2.5 shadow-sm"
								style={{
									background: 'linear-gradient(90deg, color-mix(in srgb, var(--accent) 22%, var(--foreground)) 0%, color-mix(in srgb, var(--accent) 36%, var(--foreground)) 100%)',
								}}
							>
								<div className="flex min-w-0 items-center gap-2.5">
									<div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--background)/70 text-(--accent)">
										<Cloud className="h-4 w-4" />
										<span
											className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-(--background) ${
												relayConnected ? 'bg-[var(--accent-green)]' : 'bg-[var(--accent-orange)]'
											}`}
										/>
									</div>
									<div className="min-w-0">
										<div className="truncate text-xs font-bold text-(--text)">{user.displayName || user.username}</div>
										<div className="truncate text-[10px] text-(--text-muted)">{relayConnected ? t('modal.relayLive') : t('modal.relayOffline')}</div>
									</div>
								</div>
								<button
									type="button"
									title={t('common.logout')}
									onClick={handleLogout}
									className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-(--background)/50 text-(--text-muted) transition hover:text-[var(--accent-red)]"
								>
									<LogOut className="h-3.5 w-3.5" />
								</button>
							</div>
						)}
						{!sidebarCollapsed && (
							<div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[10px] text-(--text-muted)">
								<a href="https://xernerx.com/terms" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
									{t('legal.termsShort')}
								</a>
								<span aria-hidden="true">·</span>
								<a href="https://xernerx.com/privacy" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
									{t('legal.privacyShort')}
								</a>
								<span aria-hidden="true">·</span>
								<a href="https://xernerx.com/cookies" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
									{t('legal.cookiesShort')}
								</a>
								<span aria-hidden="true">·</span>
								<a href="https://xernerx.com/security" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
									{t('legal.securityShort')}
								</a>
								<span aria-hidden="true">·</span>
								<a href="https://xernerx.com/license" target="_blank" rel="noopener noreferrer" className="transition hover:text-(--text)">
									{t('legal.licenseShort')}
								</a>
							</div>
						)}
					</div>
				</aside>

				{/* Xernerx Suite Inset Rounded Body Viewport */}
				<div
					id="main-scroll-container"
					className={`relative h-full min-h-0 flex-1 rounded-tl-2xl shadow-inner ${
						activeTab === 'servers' && selectedPanelServerId ? 'overflow-hidden' : 'overflow-y-auto overscroll-y-contain'
					}`}
					style={suiteBodyStyle}
				>
					<main
						className={`relative z-10 ${activeTab === 'servers' && selectedPanelServerId ? 'h-full w-full' : ''}`}
						style={activeTab === 'servers' && selectedPanelServerId ? undefined : { padding: 'var(--ui-gap)' }}
					>
						<div className={activeTab === 'servers' && selectedPanelServerId ? 'h-full w-full' : 'mx-auto w-full max-w-(--page-width)'}>
							{/* TAB 2: SERVERS (XERNERX PANEL EMBED + RELAY FALLBACK) */}
							{activeTab === 'servers' && (
								<ServersView
									cloudServers={servers}
									serverDevices={devices}
									pulseAuthToken={clientRef.current.getToken()}
									loading={loadingData}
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
											panelReloadTaskTokenRef.current = beginTask(locale === 'nl' ? `${name} Panel herladen` : `Reloading ${name} Panel`);
										} else if (panelReloadTaskTokenRef.current) {
											endTask(panelReloadTaskTokenRef.current);
											panelReloadTaskTokenRef.current = null;
										}
									}}
									onPanelStateChange={(st) => {
										setPanelEmbedState(st);
										setPanelSubTab(st.tab);
									}}
									onSyncServerShares={async (payload) => {
										const res = await clientRef.current.syncServerShares(payload).catch(() => null);
										if (res?.server) {
											setServers((prev) => {
												const exists = prev.some((s) => s.id === res.server.id);
												return exists ? prev.map((s) => (s.id === res.server.id ? res.server : s)) : [res.server, ...prev];
											});
										}
									}}
									onUpdateCloudServer={async (srv, patch) => {
										try {
											const res = await clientRef.current.updateServer(srv.id, patch);
											setServers((prev) => prev.map((s) => (s.id === res.server.id ? res.server : s)));
											showToast('ok', `Updated ${res.server.name}`);
										} catch (err) {
											showToast('err', err instanceof Error ? err.message : 'Failed to update server');
										}
									}}
									onDeleteCloudServer={requestDeleteServer}
									renderRelayFallback={(srv) => (
										<ServersTab
											servers={[srv]}
											sites={sites}
											client={clientRef.current}
											relayUrl={relayUrl}
											onRefresh={() => void refreshData()}
											onDeleteServer={requestDeleteServer}
											showToast={showToast}
										/>
									)}
								/>
							)}

							{/* TAB 1: MY DEVICES */}
							{activeTab === 'devices' && (
								<div className="space-y-5">
									{sites.length === 0 ? (
										<div className="flex min-h-[75vh] flex-col items-center justify-center px-6 text-center">
											<Network className="mb-3 h-10 w-10 text-(--accent)" />
											<h2 className="text-base font-bold text-(--text)">{t('modal.firstSiteTitle')}</h2>
											<p className="mx-auto mt-1 max-w-md text-xs text-(--text-muted)">{t('modal.firstSiteBody')}</p>
											<Button className="mt-5" onClick={() => setShowAddSite(true)}>
												<Plus className="h-4 w-4" />
												<span>{t('modal.firstSiteBtn')}</span>
											</Button>
										</div>
									) : visibleDevices.length === 0 ? (
										<div className="flex min-h-[75vh] flex-col items-center justify-center px-6 text-center">
											<Monitor className="mb-3 h-10 w-10 text-(--accent)" />
											<h2 className="text-base font-bold text-(--text)">{devices.length === 0 ? t('devices.emptyTitle') : t('devices.noFilterMatches')}</h2>
											<p className="mx-auto mt-1 max-w-md text-xs text-(--text-muted)">{t('devices.emptyBody')}</p>
											<div className="mt-5 flex flex-wrap justify-center gap-2.5">
												<Button onClick={() => setActiveTab('scanner')}>{t('modal.remoteLanScan')}</Button>
												<Button variant="secondary" onClick={() => setShowAddDevice(true)}>
													{t('devices.addManualBtn')}
												</Button>
											</div>
										</div>
									) : (
										<div className="grid lg:grid-cols-2 xl:grid-cols-3" style={{ gap: 'var(--ui-gap)' }}>
											{visibleDevices.map((device) => (
												<DeviceTile
													key={device.id}
													device={device}
													siteName={siteById.get(device.siteId)?.name || t('common.cloud')}
													osLabel={osLabels[device.os]}
													deviceTypeLabel={deviceTypeLabels[device.deviceType]}
													wakeLabel={t('devices.wakeCloud')}
													pendingActionLabel={getPendingActionLabel(device.id)}
													pingMs={pingMsMap[device.id]}
													isPinging={Boolean(pingingIds[device.id])}
													showPowerControls={device.kind === 'managed' || device.consolePlatform === 'ps3'}
													onWake={() => handleWake(device)}
													onPing={
														device.consolePlatform
															? () => void handlePingConsole(device)
															: device.kind === 'generic' && (device.lanIp || device.tailscaleIp || device.macAddress)
																? () => void handlePingDevice(device)
																: undefined
													}
													onPower={(action) => requestPower(device, action)}
													onOpenUrl={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
													onToggleNotify={() => void handleToggleDeviceNotify(device)}
													onUpdate={device.capabilities.remoteUpdate ? () => requestRemoteUpdate(device) : undefined}
													isUpdating={Boolean(updatingIds[device.id])}
													onDelete={() => requestDeleteDevice(device)}
													t={t}
												/>
											))}
										</div>
									)}
								</div>
							)}

							{/* TAB 2: MY NETWORKS (MESH WEB + TABLE) */}
							{activeTab === 'networks' && (
								<div className="space-y-4">
									{(() => {
										const allBridges = devices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
										const onlineBridgesCount = allBridges.filter((d) => d.online).length;

										return (
											<>
												<div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-(--border)/10 bg-(--foreground)/30 px-3 py-2.5 backdrop-blur-md">
													<div className="flex flex-wrap items-center gap-2.5">
														<div className="grid h-8 grid-cols-2 items-center rounded-xl border border-(--border)/15 bg-(--background)/65 p-0.5 text-xs font-semibold">
															<button
																type="button"
																onClick={() => setNetworksView('mesh')}
																className={`flex h-full cursor-pointer items-center justify-center rounded-lg px-3 transition ${
																	networksView === 'mesh' ? 'bg-(--accent) text-(--accent-contrast)' : 'text-(--text-muted) hover:text-(--text)'
																}`}
															>
																{t('networks.viewMesh')}
															</button>
															<button
																type="button"
																onClick={() => setNetworksView('list')}
																className={`flex h-full cursor-pointer items-center justify-center rounded-lg px-3 transition ${
																	networksView === 'list' ? 'bg-(--accent) text-(--accent-contrast)' : 'text-(--text-muted) hover:text-(--text)'
																}`}
															>
																{t('networks.viewTable')}
															</button>
														</div>

														<Badge variant="accent">
															<Cloud className="h-3 w-3" />
															<span>Via Cloud</span>
														</Badge>

														<Badge variant={onlineBridgesCount > 0 ? 'green' : 'muted'}>
															<Shield className="h-3 w-3" />
															<span>{onlineBridgesCount === 1 ? t('networks.bridgeOnlineSingle') : t('networks.bridgeOnlinePlural', { count: onlineBridgesCount })}</span>
														</Badge>
													</div>

													<Button size="sm" onClick={() => setShowAddSite(true)} className="rounded-xl px-3.5">
														<Plus className="h-3.5 w-3.5" />
														<span>{t('networks.newNetwork')}</span>
													</Button>
												</div>

												{sites.length === 0 ? (
													<div className="flex min-h-[55vh] flex-col items-center justify-center px-6 text-center">
														<Network className="mb-3 h-10 w-10 text-(--accent)" />
														<h2 className="text-base font-bold text-(--text)">{t('networks.emptyTitle')}</h2>
														<p className="mt-1 max-w-md text-xs text-(--text-muted)">{t('networks.emptyBody')}</p>
														<Button className="mt-5" onClick={() => setShowAddSite(true)}>
															<Plus className="h-4 w-4" />
															<span>{t('networks.createFirst')}</span>
														</Button>
													</div>
												) : networksView === 'mesh' ? (
													<NetworkMesh
														sites={sites}
														devices={devices}
														isCloudConnected
														relayLive={relayConnected}
														cloudUsername={user.displayName || user.username}
														viewerMode="cloud"
														onWakeDevice={(d) => void handleWake(d)}
														onPowerDevice={(d, action) => requestPower(d, action)}
														onUpdateDevice={(d) => requestRemoteUpdate(d)}
														onRenameSite={handleRenameSite}
														onDeleteSite={requestDeleteSite}
														onScanSite={(siteId) => {
															setScanSiteId(siteId);
															setActiveTab('scanner');
														}}
														onViewSiteDevices={(siteId) => {
															setSelectedSiteId(siteId);
															setActiveTab('devices');
														}}
														onAddSite={() => setShowAddSite(true)}
														t={t}
													/>
												) : (
													<div className="space-y-4">
														{sites.map((site) => {
															const siteDevices = devices.filter((d) => d.siteId === site.id);
															const siteBridges = siteDevices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
															const onlineCount = siteBridges.filter((d) => d.online).length;

															return (
																<div key={site.id} className="space-y-4 rounded-3xl border border-(--border)/10 bg-(--foreground)/30 p-5 backdrop-blur-md">
																	<div className="flex flex-wrap items-center justify-between gap-3">
																		<div className="flex items-center gap-3">
																			<div
																				className={`flex h-10 w-10 items-center justify-center rounded-2xl border ${
																					onlineCount > 0
																						? 'border-[var(--accent-green)]/35 bg-[var(--accent-green)]/12 text-[var(--accent-green)]'
																						: 'border-(--border)/12 bg-(--background)/55 text-(--accent)'
																				}`}
																			>
																				<Network className="h-5 w-5" />
																			</div>
																			<div>
																				<div className="flex flex-wrap items-center gap-2">
																					<h3 className="text-sm font-bold text-(--text)">{site.name}</h3>
																					{onlineCount > 0 ? (
																						<Badge variant="green">{t('networks.remoteReady', { count: onlineCount })}</Badge>
																					) : siteBridges.length > 0 ? (
																						<Badge variant="orange">{t('networks.noBridgeOnline')}</Badge>
																					) : (
																						<Badge variant="muted">{t('networks.noBridgeSetup')}</Badge>
																					)}
																				</div>
																				<p className="mt-0.5 text-xs text-(--text-muted)">
																					{siteDevices.length}{' '}
																					{siteDevices.length === 1 ? t('common.device').toLowerCase() : t('common.devices').toLowerCase()} •{' '}
																					{siteBridges.length} {siteBridges.length === 1 ? 'bridge' : 'bridges'}
																					{site.subnetCidr ? ` • ${site.subnetCidr}` : ''}
																				</p>
																			</div>
																		</div>

																		<div className="flex items-center gap-2">
																			<Button
																				variant="secondary"
																				size="sm"
																				onClick={() => {
																					setScanSiteId(site.id);
																					setActiveTab('scanner');
																				}}
																				className="rounded-xl"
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
																				className="rounded-xl"
																			>
																				<Monitor className="h-3.5 w-3.5" />
																				<span>{t('networks.devicesAction')}</span>
																			</Button>
																			{siteDevices.length === 0 && (
																				<Button variant="danger" size="sm" onClick={() => requestDeleteSite(site)} className="rounded-xl">
																					<Trash2 className="h-3.5 w-3.5" />
																				</Button>
																			)}
																		</div>
																	</div>

																	{siteBridges.length > 0 && (
																		<div className="overflow-x-auto rounded-2xl border border-(--border)/10 bg-(--background)/40">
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
																					{siteBridges.map((bridge) => (
																						<tr key={bridge.id} className="transition-colors hover:bg-(--foreground)/25">
																							<td className="px-4 py-3 font-semibold text-(--text)">{bridge.name}</td>
																							<td className="whitespace-nowrap px-4 py-3">
																								<Badge variant={bridge.online ? 'green' : 'muted'}>
																									{bridge.online ? t('networks.statusOnline') : t('networks.statusOffline')}
																								</Badge>
																							</td>
																							<td className="whitespace-nowrap px-4 py-3 font-mono">
																								<div className="text-xs text-(--text)">{bridge.lanIp || '-'}</div>
																								<div className="text-[11px] text-(--text-muted)">{bridge.macAddress}</div>
																							</td>
																							<td className="px-4 py-3">
																								<div className="flex flex-wrap gap-1">
																									{bridge.capabilities.wolBridge && (
																										<Badge variant="green">
																											<Shield className="h-3 w-3" /> WOL-Bridge
																										</Badge>
																									)}
																									{bridge.capabilities.lanScanner && <Badge variant="muted">LAN Scanner</Badge>}
																									{bridge.capabilities.remotePower && <Badge variant="muted">Remote Power</Badge>}
																								</div>
																							</td>
																							<td className="whitespace-nowrap px-4 py-3 text-right font-mono text-[11px] text-(--text-muted)">
																								{bridge.telemetry ? `CPU ${bridge.telemetry.cpuPercent}% • RAM ${bridge.telemetry.ramPercent}%` : '-'}
																							</td>
																						</tr>
																					))}
																				</tbody>
																			</table>
																		</div>
																	)}
																</div>
															);
														})}
													</div>
												)}
											</>
										);
									})()}
								</div>
							)}

							{/* TAB 3: NETWORK SCANNER (TABLE RENDER) */}
							{activeTab === 'scanner' && (
								<div className="space-y-4">
									<div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-(--border)/10 bg-(--foreground)/30 p-2.5 backdrop-blur-md">
										<div className="flex flex-wrap items-center gap-2.5">
											<Selector
												size="sm"
												value={scanSiteId}
												options={sites.map((s) => ({ value: s.id, label: t('scanner.sitePrefix', { name: s.name }) }))}
												onChange={setScanSiteId}
												className="min-w-[190px]"
											/>
										</div>

										<Button size="sm" loading={scanning} disabled={sites.length === 0} onClick={handleRemoteScan} className="rounded-xl px-3.5">
											{!scanning && <Radar className="h-3.5 w-3.5" />}
											<span>{scanning ? t('scanner.scanning') : t('scanner.startScan')}</span>
										</Button>
									</div>

									{scanResults.length === 0 ? (
										<div className="flex min-h-[55vh] flex-col items-center justify-center px-6 text-center">
											<Radar className={`mb-3 h-10 w-10 text-(--accent) ${scanning ? 'animate-spin' : ''}`} />
											<h2 className="text-base font-bold text-(--text)">{scanning ? t('scanner.emptyScanningTitle') : t('scanner.emptyTitle')}</h2>
											<p className="mt-1 max-w-md text-xs text-(--text-muted)">{scanning ? t('scanner.emptyScanningBody') : t('scanner.emptyBody')}</p>
										</div>
									) : (
										<div className="overflow-x-auto rounded-3xl border border-(--border)/10 bg-(--foreground)/30 backdrop-blur-md">
											<table className="w-full border-collapse text-left text-xs">
												<thead>
													<tr className="border-b border-(--border)/10 text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">
														<th className="px-4 py-3">{t('scanner.colName')}</th>
														<th className="px-4 py-3">{t('scanner.colIpMac')}</th>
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
														const displayName = item.hostname || `Device ${item.ip}`;

														return (
															<tr key={item.macAddress} className="group transition-colors hover:bg-(--background)/30">
																<td className="px-4 py-3">
																	<div className="flex items-center gap-2.5">
																		<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-(--border)/15 bg-(--background)/60 text-(--accent)">
																			<DeviceTypeIcon type={item.deviceTypeHint || 'other'} className="h-4 w-4" />
																		</div>
																		<div className="min-w-0">
																			<div className="flex items-center gap-1.5">
																				<span className="truncate font-semibold text-(--text)">{displayName}</span>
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
																		<span className="text-xs font-semibold text-(--text)">{item.ip}</span>
																		<button
																			type="button"
																			title={`${t('scanner.openInBrowser')} (http://${item.ip})`}
																			onClick={() => window.open(`http://${item.ip}`, '_blank', 'noopener,noreferrer')}
																			className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-(--text-muted) opacity-45 transition hover:bg-(--accent)/15 hover:text-(--accent) group-hover:opacity-100"
																		>
																			<ExternalLink className="h-3 w-3" />
																		</button>
																	</div>
																	<div className="text-[11px] text-(--text-muted)">{item.macAddress}</div>
																</td>
																<td className="whitespace-nowrap px-4 py-3 text-(--text-muted)">{deviceTypeLabels[item.deviceTypeHint || 'other']}</td>
																<td className="whitespace-nowrap px-4 py-3 text-(--text-muted)">{item.osVersionHint || osLabels[item.osHint || 'unknown']}</td>
																<td className="px-4 py-3">
																	<div className="flex flex-wrap items-center gap-1.5">
																		{webServices.map((svc) => (
																			<button
																				key={`${svc.protocol}-${svc.port}`}
																				type="button"
																				title={`${t('scanner.openInBrowser')}: ${svc.url}${svc.title ? ` — ${svc.title}` : ''}`}
																				onClick={() => svc.url && window.open(svc.url, '_blank', 'noopener,noreferrer')}
																				className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-(--accent)/35 bg-(--accent)/12 px-2.5 py-0.5 text-[11px] font-semibold text-(--accent-readable,var(--accent)) transition hover:border-(--accent) hover:bg-(--accent) hover:text-(--accent-contrast)"
																			>
																				<Globe className="h-3 w-3" />
																				<span>{svc.label}</span>
																			</button>
																		))}
																		{otherServices.map((svc) => (
																			<span
																				key={`${svc.protocol}-${svc.port}`}
																				className="inline-flex items-center rounded-full border border-(--border)/14 bg-(--background)/40 px-2 py-0.5 font-mono text-[10px] text-(--text-muted)"
																			>
																				{svc.label}
																			</span>
																		))}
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
										</div>
									)}
								</div>
							)}
						</div>
					</main>
				</div>
			</div>

			<ToastBanner toast={toast} />

			{/* Add Site Modal */}
			<Modal open={showAddSite} onClose={() => setShowAddSite(false)} title={t('modal.addSiteTitle')} subtitle={t('modal.addSiteSub')} maxWidth="max-w-md">
				<form onSubmit={handleCreateSite} className="space-y-3.5">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.siteNameLabel')}</label>
						<Input required value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} placeholder={t('modal.siteNamePlaceholder')} />
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.subnetLabel')}</label>
							<Input value={newSiteSubnet} onChange={(e) => setNewSiteSubnet(e.target.value)} placeholder="192.168.1.0/24" className="font-mono" />
						</div>
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.broadcastLabel')}</label>
							<Input value={newSiteBroadcast} onChange={(e) => setNewSiteBroadcast(e.target.value)} placeholder="192.168.1.255" className="font-mono" />
						</div>
					</div>
					<div className="flex justify-end gap-2 pt-2">
						<Button variant="secondary" onClick={() => setShowAddSite(false)}>
							{t('common.cancel')}
						</Button>
						<Button type="submit">{t('common.save')}</Button>
					</div>
				</form>
			</Modal>

			{/* Add Device Modal */}
			<Modal open={showAddDevice} onClose={() => setShowAddDevice(false)} title={t('modal.addDeviceTitle')} subtitle={t('modal.addDeviceSubCloud')} maxWidth="max-w-md">
				<form onSubmit={handleCreateDevice} className="space-y-3.5">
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

			<DownloadAppsModal open={showDownloads} onClose={() => setShowDownloads(false)} t={t} />

			{/* Confirm Modal */}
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
		</div>
	);
}
