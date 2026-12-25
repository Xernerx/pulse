/** @format */

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Cpu, HardDrive, Laptop, Lock, LogOut, Monitor, Moon, Network, Plus, Power, Radar, RefreshCw, RotateCcw, Server, Shield, Terminal, Trash2, Wifi, WifiOff, Zap } from 'lucide-react';
import {
	createTranslator,
	createWolClient,
	detectSystemLocale,
	getPasswordChecks,
	type Device,
	type DeviceOs,
	type DeviceType,
	type DiscoveredLanDevice,
	type NetworkSite,
	type PowerAction,
	type PulseLocale,
	type UserProfile,
} from '@xernerx/pulse-shared';
import { Badge, Button, ConfirmModal, Input, Modal, Selector, ToastBanner, XernerxLogo } from '@xernerx/pulse-ui';

const STORAGE_TOKEN_KEY = 'xernerx_pulse_token';

const DEVICE_TYPE_OPTIONS: Array<{ value: DeviceType; label: string }> = [
	{ value: 'workstation', label: 'Workstation' },
	{ value: 'server', label: 'Server' },
	{ value: 'desktop', label: 'Desktop' },
	{ value: 'laptop', label: 'Laptop' },
	{ value: 'nas', label: 'NAS' },
	{ value: 'other', label: 'Overig' },
];

const OS_OPTIONS: Array<{ value: DeviceOs; label: string }> = [
	{ value: 'windows', label: 'Windows' },
	{ value: 'linux', label: 'Linux' },
	{ value: 'macos', label: 'macOS' },
	{ value: 'unknown', label: 'Onbekend OS' },
];

const DEVICE_TYPE_LABELS = Object.fromEntries(DEVICE_TYPE_OPTIONS.map((o) => [o.value, o.label])) as Record<DeviceType, string>;
const OS_LABELS = Object.fromEntries(OS_OPTIONS.map((o) => [o.value, o.label])) as Record<DeviceOs, string>;

function formatUptime(seconds?: number): string {
	if (!seconds || seconds <= 0) return '-';
	const days = Math.floor(seconds / 86400);
	const hours = Math.floor((seconds % 86400) / 3600);
	const mins = Math.floor((seconds % 3600) / 60);
	if (days > 0) return `${days}d ${hours}u`;
	if (hours > 0) return `${hours}u ${mins}m`;
	return `${mins}m`;
}

function DeviceTypeIcon({ type, className }: { type: DeviceType; className?: string }) {
	switch (type) {
		case 'server':
			return <Server className={className} />;
		case 'laptop':
			return <Laptop className={className} />;
		case 'nas':
			return <HardDrive className={className} />;
		default:
			return <Monitor className={className} />;
	}
}

export default function PulseCloudDashboard() {
	const [locale, setLocale] = useState<PulseLocale>('en');
	const t = useMemo(() => createTranslator(locale), [locale]);

	useEffect(() => {
		setLocale(detectSystemLocale());
	}, []);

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
	const [username, setUsername] = useState('Dummi');
	const [password, setPassword] = useState('');
	const [displayName, setDisplayName] = useState('Dummi');
	const [authError, setAuthError] = useState<string | null>(null);
	const [authLoading, setAuthLoading] = useState(false);

	// Data
	const [sites, setSites] = useState<NetworkSite[]>([]);
	const [devices, setDevices] = useState<Device[]>([]);
	const [loadingData, setLoadingData] = useState(false);
	const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

	// Filters & Search
	const [searchQuery, setSearchQuery] = useState('');
	const [selectedSiteId, setSelectedSiteId] = useState<string>('all');
	const [typeFilter, setTypeFilter] = useState<string>('all');
	const [osFilter, setOsFilter] = useState<string>('all');

	// Confirm dialog (no native window.confirm!)
	const [confirmDialog, setConfirmDialog] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		danger?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);

	// Modals
	const [showAddSite, setShowAddSite] = useState(false);
	const [newSiteName, setNewSiteName] = useState('');
	const [newSiteSubnet, setNewSiteSubnet] = useState('192.168.1.0/24');
	const [newSiteBroadcast, setNewSiteBroadcast] = useState('192.168.1.255');

	const [showAddDevice, setShowAddDevice] = useState(false);
	const [newDevSiteId, setNewDevSiteId] = useState('');
	const [newDevName, setNewDevName] = useState('');
	const [newDevMac, setNewDevMac] = useState('');
	const [newDevIp, setNewDevIp] = useState('');
	const [newDevType, setNewDevType] = useState<DeviceType>('workstation');
	const [newDevOs, setNewDevOs] = useState<DeviceOs>('windows');

	// Scanner modal
	const [showScanner, setShowScanner] = useState(false);
	const [scanSiteId, setScanSiteId] = useState('');
	const [scanning, setScanning] = useState(false);
	const [scanResults, setScanResults] = useState<DiscoveredLanDevice[]>([]);
	const [scanError, setScanError] = useState<string | null>(null);

	const showToast = useCallback((type: 'ok' | 'err', text: string) => {
		setToast({ type, text });
		setTimeout(() => {
			setToast((prev) => (prev?.text === text ? null : prev));
		}, 4500);
	}, []);

	const refreshData = useCallback(async () => {
		setLoadingData(true);
		try {
			const [sitesRes, devicesRes] = await Promise.all([clientRef.current.listSites(), clientRef.current.listDevices()]);
			setSites(sitesRes.sites);
			setDevices(devicesRes.devices);
			if (sitesRes.sites.length > 0) {
				setNewDevSiteId((prev) => prev || sitesRes.sites[0]!.id);
				setScanSiteId((prev) => prev || sitesRes.sites[0]!.id);
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Laden mislukt');
		} finally {
			setLoadingData(false);
		}
	}, [showToast]);

	useEffect(() => {
		const savedToken = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_TOKEN_KEY) : null;
		if (!savedToken) {
			setAuthReady(true);
			return;
		}

		clientRef.current.setToken(savedToken);
		clientRef.current
			.me()
			.then((res) => {
				setUser(res.user);
				if (res.relayUrl) {
					setRelayUrl(res.relayUrl);
					clientRef.current.setBaseUrls({ relayWsUrl: res.relayUrl });
				}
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
								online: p.online,
								lastSeenAt: p.lastSeenAt,
								telemetry: p.telemetry ?? d.telemetry,
								capabilities: p.capabilities ?? d.capabilities,
								powerPolicy: p.powerPolicy ?? d.powerPolicy,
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
										online: p.online,
										lastSeenAt: p.lastSeenAt,
										telemetry: p.telemetry ?? d.telemetry,
										capabilities: p.capabilities ?? d.capabilities,
										powerPolicy: p.powerPolicy ?? d.powerPolicy,
									}
								: d
						)
					);
				}
			},
			(connected) => setRelayConnected(connected),
			relayUrl
		);
	}, [user, relayUrl]);

	const handleAuthSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setAuthError(null);
		setAuthLoading(true);
		try {
			const res = authMode === 'login' ? await clientRef.current.login({ username, password }) : await clientRef.current.register({ username, password, displayName });

			window.localStorage.setItem(STORAGE_TOKEN_KEY, res.token);
			setUser(res.user);
			const me = await clientRef.current.me();
			if (me.relayUrl) {
				setRelayUrl(me.relayUrl);
				clientRef.current.setBaseUrls({ relayWsUrl: me.relayUrl });
			}
			await refreshData();
		} catch (err) {
			setAuthError(err instanceof Error ? err.message : 'Authenticatie mislukt');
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
		setRelayConnected(false);
	};

	const handleCreateSite = async (e: React.FormEvent) => {
		e.preventDefault();
		try {
			const { site } = await clientRef.current.createSite({
				name: newSiteName,
				subnetCidr: newSiteSubnet || undefined,
				broadcastIp: newSiteBroadcast || undefined,
			});
			setSites((prev) => [...prev, site]);
			setNewSiteName('');
			setShowAddSite(false);
			setNewDevSiteId(site.id);
			setScanSiteId(site.id);
			showToast('ok', `Netwerk "${site.name}" toegevoegd`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Site aanmaken mislukt');
		}
	};

	const handleCreateGenericDevice = async (e: React.FormEvent) => {
		e.preventDefault();
		try {
			const { device } = await clientRef.current.createDevice({
				siteId: newDevSiteId,
				name: newDevName,
				kind: 'generic',
				deviceType: newDevType,
				os: newDevOs,
				macAddress: newDevMac,
				lanIp: newDevIp || undefined,
				sshPort: 22,
				rdpPort: 3389,
			});
			setDevices((prev) => [...prev, device]);
			setNewDevName('');
			setNewDevMac('');
			setNewDevIp('');
			setShowAddDevice(false);
			showToast('ok', `Apparaat "${device.name}" opgeslagen`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Apparaat opslaan mislukt');
		}
	};

	const handleWake = async (device: Device) => {
		try {
			const res = await clientRef.current.wakeDevice(device);
			showToast('ok', res.message || `WOL Magic Packet verstuurd naar ${device.name}`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Wake-on-LAN mislukt');
		}
	};

	const requestPower = (device: Device, action: PowerAction) => {
		setConfirmDialog({
			title: `${action.toUpperCase()} bevestigen`,
			message: `Weet je zeker dat je "${action.toUpperCase()}" wilt sturen naar ${device.name}?`,
			confirmLabel: action.toUpperCase(),
			danger: action === 'shutdown',
			onConfirm: async () => {
				setConfirmDialog(null);
				try {
					const res = await clientRef.current.sendPowerAction(device.id, action);
					showToast('ok', res.message || `${action} verstuurd naar ${device.name}`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : `Power actie "${action}" mislukt`);
				}
			},
		});
	};

	const requestDeleteDevice = (device: Device) => {
		setConfirmDialog({
			title: 'Apparaat verwijderen',
			message: `Wil je "${device.name}" (${device.macAddress}) definitief uit je account verwijderen?`,
			confirmLabel: 'Verwijderen',
			danger: true,
			onConfirm: async () => {
				setConfirmDialog(null);
				try {
					await clientRef.current.deleteDevice(device.id);
					setDevices((prev) => prev.filter((d) => d.id !== device.id));
					showToast('ok', `"${device.name}" verwijderd`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Verwijderen mislukt');
				}
			},
		});
	};

	const handleRemoteScan = async () => {
		if (!scanSiteId) return;
		setScanning(true);
		setScanError(null);
		setScanResults([]);
		try {
			const res = await clientRef.current.scanSite(scanSiteId);
			setScanResults(res.devices);
		} catch (err) {
			setScanError(err instanceof Error ? err.message : 'Remote LAN scan mislukt');
		} finally {
			setScanning(false);
		}
	};

	const handleSaveDiscovered = async (item: DiscoveredLanDevice) => {
		try {
			const { device } = await clientRef.current.createDevice({
				siteId: scanSiteId,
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
			showToast('ok', `"${device.name}" opgeslagen in je account`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Opslaan mislukt');
		}
	};

	const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

	const filteredDevices = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return devices.filter((d) => {
			if (selectedSiteId !== 'all' && d.siteId !== selectedSiteId) return false;
			if (typeFilter === 'generic' && d.kind !== 'generic') return false;
			if (typeFilter !== 'all' && typeFilter !== 'generic' && d.deviceType !== typeFilter) return false;
			if (osFilter !== 'all' && d.os !== osFilter) return false;
			if (q) {
				const hay = `${d.name} ${d.hostname || ''} ${d.macAddress} ${d.lanIp || ''} ${d.osVersion || ''}`.toLowerCase();
				if (!hay.includes(q)) return false;
			}
			return true;
		});
	}, [devices, selectedSiteId, typeFilter, osFilter, searchQuery]);

	if (!authReady) {
		return (
			<div className="flex min-h-screen items-center justify-center">
				<div className="flex items-center gap-3 rounded-full border border-(--border)/10 bg-(--foreground)/40 px-5 py-3 text-sm text-(--text-muted) backdrop-blur-md">
					<Activity className="h-4 w-4 animate-pulse text-(--accent)" />
					<span>{t('common.loading')}</span>
				</div>
			</div>
		);
	}

	if (!user) {
		return (
			<div className="relative flex min-h-screen items-center justify-center p-4">
				<div className="w-full max-w-md rounded-3xl border border-(--accent)/30 bg-(--foreground)/40 p-8 shadow-[0_0_40px_color-mix(in_srgb,var(--accent)_18%,transparent)] backdrop-blur-xl">
					<div className="mb-6 flex items-center gap-3.5">
						<div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<XernerxLogo className="h-7 w-7" />
						</div>
						<div>
							<h1 className="text-2xl font-bold tracking-tight text-(--text)">Xernerx Pulse</h1>
							<p className="text-xs text-(--text-muted)">{t('modal.cloudDashboardSub')}</p>
						</div>
					</div>

					<div className="mb-6 grid grid-cols-2 rounded-2xl border border-(--border)/10 bg-(--background)/60 p-1 text-sm">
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
							<Input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Dummi" />
						</div>

						{authMode === 'register' && (
							<div>
								<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.displayNameLabel')}</label>
								<Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Dummi" />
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

						{authError && (
							<div className="rounded-2xl border border-[var(--accent-red)]/35 bg-[var(--accent-red)]/12 px-4 py-2.5 text-xs font-medium text-[var(--accent-red)]">{authError}</div>
						)}

						<Button type="submit" loading={authLoading} className="w-full" size="lg">
							{authLoading ? t('modal.connectingSyncing') : authMode === 'login' ? t('modal.loginSubmit') : t('modal.registerSubmit')}
						</Button>
					</form>
				</div>
			</div>
		);
	}

	return (
		<div className="flex h-screen flex-col overflow-hidden bg-(--background)">
			{/* Seamless Xernerx Suite Top Header */}
			<div className="shrink-0 bg-(--background)">
				<div className="h-[2px] w-full bg-gradient-to-r from-(--accent) via-(--hover-accent) to-(--accent)/70" />
				<header className="mx-auto flex h-13 w-full max-w-(--page-width) items-center justify-between gap-3" style={{ paddingInline: 'var(--ui-gap)' }}>
					<div className="flex items-center gap-2.5">
						<XernerxLogo className="h-6 w-6 text-(--accent)" />
						<div className="flex flex-col leading-none">
							<span className="text-[9px] font-bold tracking-[0.2em] uppercase text-(--accent)">PULSE CLOUD</span>
							<span className="text-base font-bold tracking-tight text-(--text)">xernerx</span>
						</div>
						<Badge variant="muted" className="ml-2 hidden sm:inline-flex">
							{user.displayName || user.username}
						</Badge>
					</div>

					<div className="flex items-center gap-2">
						<Badge variant={relayConnected ? 'green' : 'orange'} className="hidden sm:inline-flex">
							{relayConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
							<span>{relayConnected ? t('modal.relayLive') : t('modal.relayOffline')}</span>
						</Badge>

						<Button variant="secondary" size="sm" onClick={() => refreshData()} title={t('common.refresh')}>
							<RefreshCw className={`h-4 w-4 ${loadingData ? 'animate-spin' : ''}`} />
						</Button>

						<Button variant="ghost" size="sm" onClick={handleLogout}>
							<LogOut className="h-4 w-4" />
							<span className="hidden sm:inline">{t('common.logout')}</span>
						</Button>
					</div>
				</header>
			</div>

			<ToastBanner toast={toast} />

			{/* Xernerx Suite Inset Rounded Body Viewport */}
			<div
				className="relative min-h-0 flex-1 overflow-y-auto overscroll-y-contain rounded-t-2xl shadow-inner"
				style={{
					background:
						'radial-gradient(circle at 50% 15%, color-mix(in srgb, var(--accent) 30%, var(--foreground)) 0%, var(--foreground) 75%), linear-gradient(135deg, color-mix(in srgb, var(--accent) 20%, var(--foreground)) 0%, var(--foreground) 50%, color-mix(in srgb, var(--accent) 20%, var(--foreground)) 100%)',
				}}
			>
				<main className="mx-auto w-full max-w-(--page-width) py-6" style={{ paddingInline: 'var(--ui-gap)' }}>
					{/* Site Bar + Actions */}
					<div className="mb-5 flex flex-wrap items-center justify-between gap-3">
						<div className="flex flex-wrap items-center gap-2">
							<button
								type="button"
								onClick={() => setSelectedSiteId('all')}
								className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold transition ${
									selectedSiteId === 'all'
										? 'bg-(--accent) text-(--accent-contrast) shadow-sm'
										: 'border border-(--border)/12 bg-(--foreground)/35 text-(--text-muted) backdrop-blur-md hover:text-(--text)'
								}`}
							>
								{t('common.all')} {t('common.sites')} ({devices.length})
							</button>

							{sites.map((site) => {
								const count = devices.filter((d) => d.siteId === site.id).length;
								const active = selectedSiteId === site.id;
								return (
									<button
										key={site.id}
										type="button"
										onClick={() => setSelectedSiteId(site.id)}
										className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
											active
												? 'bg-(--accent) text-(--accent-contrast) shadow-sm'
												: 'border border-(--border)/12 bg-(--foreground)/35 text-(--text-muted) backdrop-blur-md hover:text-(--text)'
										}`}
									>
										<Network className="h-3.5 w-3.5" />
										<span>{site.name}</span>
										<span className="opacity-75">({count})</span>
									</button>
								);
							})}

							<button
								type="button"
								onClick={() => setShowAddSite(true)}
								className="flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-(--border)/25 px-3.5 py-1.5 text-xs font-semibold text-(--text-muted) transition hover:border-(--accent)/50 hover:text-(--accent)"
							>
								<Plus className="h-3.5 w-3.5" />
								<span>{t('modal.addSiteTitle')}</span>
							</button>
						</div>

						<div className="flex items-center gap-2">
							<Button
								variant="secondary"
								size="sm"
								disabled={sites.length === 0}
								onClick={() => {
									if (selectedSiteId !== 'all') setScanSiteId(selectedSiteId);
									setShowScanner(true);
								}}
							>
								<Radar className="h-4 w-4 text-(--accent)" />
								<span>{t('modal.remoteLanScan')}</span>
							</Button>

							<Button
								variant="primary"
								size="sm"
								disabled={sites.length === 0}
								onClick={() => {
									if (selectedSiteId !== 'all') setNewDevSiteId(selectedSiteId);
									setShowAddDevice(true);
								}}
							>
								<Plus className="h-4 w-4" />
								<span>{t('common.device')}</span>
							</Button>
						</div>
					</div>

					{/* Search + Filter Glass Panel */}
					<div className="mb-6 flex flex-wrap items-center gap-3 rounded-3xl border border-(--border)/10 bg-(--foreground)/30 p-3.5 backdrop-blur-md">
						<Input
							variant="search"
							shortcut
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder={t('modal.searchCloudPlaceholder')}
							className="min-w-[220px] flex-1"
						/>

						<div className="flex flex-wrap items-center gap-1.5 text-xs">
							{['all', 'workstation', 'server', 'desktop', 'laptop', 'nas', 'generic'].map((typeKey) => (
								<button
									key={typeKey}
									type="button"
									onClick={() => setTypeFilter(typeKey)}
									className={`cursor-pointer rounded-full px-3 py-1 font-semibold capitalize transition ${
										typeFilter === typeKey ? 'border border-(--accent)/35 bg-(--accent)/15 text-(--accent)' : 'text-(--text-muted) hover:text-(--text)'
									}`}
								>
									{typeKey === 'all' ? t('type.all') : typeKey}
								</button>
							))}
						</div>

						<div className="hidden h-5 w-px bg-(--border)/15 lg:block" />

						<div className="flex flex-wrap items-center gap-1.5 text-xs">
							{['all', 'windows', 'linux', 'macos'].map((o) => (
								<button
									key={o}
									type="button"
									onClick={() => setOsFilter(o)}
									className={`cursor-pointer rounded-full px-3 py-1 font-semibold transition ${
										osFilter === o ? 'border border-(--accent)/35 bg-(--accent)/15 text-(--accent)' : 'text-(--text-muted) hover:text-(--text)'
									}`}
								>
									{o === 'all' ? t('os.all') : OS_LABELS[o as DeviceOs]}
								</button>
							))}
						</div>
					</div>

					{/* Devices Grid */}
					{sites.length === 0 ? (
						<div className="flex flex-col items-center justify-center px-6 py-20 text-center">
							<Network className="mb-3 h-10 w-10 text-(--accent)" />
							<h2 className="text-lg font-bold text-(--text)">{t('modal.firstSiteTitle')}</h2>
							<p className="mx-auto mt-1 max-w-md text-sm text-(--text-muted)">{t('modal.firstSiteBody')}</p>
							<Button className="mt-5" onClick={() => setShowAddSite(true)}>
								<Plus className="h-4 w-4" />
								<span>{t('modal.firstSiteBtn')}</span>
							</Button>
						</div>
					) : filteredDevices.length === 0 ? (
						<div className="py-20 text-center text-sm text-(--text-muted)">{t('devices.noFilterMatches')}</div>
					) : (
						<div className="grid md:grid-cols-2 lg:grid-cols-3" style={{ gap: 'var(--ui-gap)' }}>
							{filteredDevices.map((device) => {
								const site = siteById.get(device.siteId);
								const isManaged = device.kind === 'managed';
								return (
									<div
										key={device.id}
										className={`flex flex-col justify-between rounded-3xl border bg-(--foreground)/30 backdrop-blur-md transition ${
											device.online
												? 'border-(--accent)/30 shadow-[0_0_20px_color-mix(in_srgb,var(--accent)_14%,transparent)]'
												: 'border-(--border)/10 hover:border-(--accent)/25'
										}`}
										style={{ padding: 'var(--ui-gap)' }}
									>
										<div>
											<div className="flex items-start justify-between gap-2">
												<div className="flex items-center gap-3">
													<div
														className={`flex h-11 w-11 items-center justify-center rounded-2xl border ${
															device.online
																? 'border-[var(--accent-green)]/35 bg-[var(--accent-green)]/12 text-[var(--accent-green)]'
																: 'border-(--border)/12 bg-(--background)/60 text-(--text-muted)'
														}`}
													>
														<DeviceTypeIcon type={device.deviceType} className="h-5 w-5" />
													</div>
													<div>
														<div className="flex items-center gap-2">
															<h3 className="font-bold text-(--text)">{device.name}</h3>
															<span className={`h-2 w-2 rounded-full ${device.online ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)/40'}`} />
														</div>
														<p className="text-xs text-(--text-muted)">
															{site?.name || 'Site'} • {device.lanIp || 'Geen LAN IP'}
														</p>
													</div>
												</div>

												<button
													type="button"
													onClick={() => requestDeleteDevice(device)}
													className="rounded-full p-2 text-(--text-muted) transition hover:bg-[var(--accent-red)]/12 hover:text-[var(--accent-red)]"
													title="Verwijderen"
												>
													<Trash2 className="h-4 w-4" />
												</button>
											</div>

											<div className="mt-3.5 flex flex-wrap gap-1.5">
												<Badge variant={isManaged ? 'accent' : 'muted'}>{isManaged ? 'App Device' : 'Generic'}</Badge>
												<Badge variant={device.deviceType === 'server' ? 'orange' : 'muted'}>{DEVICE_TYPE_LABELS[device.deviceType]}</Badge>
												<Badge variant="muted">{device.osVersion || OS_LABELS[device.os]}</Badge>
												{device.capabilities.wolBridge && (
													<Badge variant="green">
														<Shield className="h-3 w-3" /> WOL-Bridge
													</Badge>
												)}
											</div>

											<div className="mt-4 space-y-1.5 rounded-2xl border border-(--border)/10 bg-(--background)/50 p-3.5 text-xs text-(--text-muted)">
												<div className="flex justify-between">
													<span>MAC</span>
													<span className="font-mono text-(--text)">{device.macAddress}</span>
												</div>
												{device.tailscaleIp && (
													<div className="flex justify-between">
														<span>Tailscale</span>
														<span className="font-mono text-(--accent)">{device.tailscaleIp}</span>
													</div>
												)}
												{device.telemetry && (
													<div className="mt-2 grid grid-cols-3 gap-2 border-t border-(--border)/10 pt-2 text-center">
														<div>
															<div className="flex items-center justify-center gap-1 text-[10px]">
																<Cpu className="h-3 w-3" /> CPU
															</div>
															<div className="font-bold text-(--text)">{device.telemetry.cpuPercent}%</div>
														</div>
														<div>
															<div className="text-[10px]">RAM</div>
															<div className="font-bold text-(--text)">{device.telemetry.ramPercent}%</div>
														</div>
														<div>
															<div className="text-[10px]">Uptime</div>
															<div className="font-bold text-(--text)">{formatUptime(device.telemetry.uptimeSeconds)}</div>
														</div>
													</div>
												)}
											</div>
										</div>

										<div className="mt-4 space-y-2">
											<Button className="w-full" onClick={() => handleWake(device)}>
												<Zap className="h-4 w-4" />
												<span>Wake-on-LAN</span>
											</Button>

											{isManaged ? (
												<div className="grid grid-cols-3 gap-1.5">
													<Button variant="secondary" size="sm" disabled={!device.online || !device.powerPolicy.allowSleep} onClick={() => requestPower(device, 'sleep')}>
														{device.powerPolicy.allowSleep ? <Moon className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3 text-[var(--accent-orange)]" />}
														<span>Sleep</span>
													</Button>

													<Button variant="secondary" size="sm" disabled={!device.online || !device.powerPolicy.allowRestart} onClick={() => requestPower(device, 'restart')}>
														{device.powerPolicy.allowRestart ? <RotateCcw className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3 text-[var(--accent-orange)]" />}
														<span>Restart</span>
													</Button>

													<Button variant="danger" size="sm" disabled={!device.online || !device.powerPolicy.allowShutdown} onClick={() => requestPower(device, 'shutdown')}>
														{device.powerPolicy.allowShutdown ? <Power className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
														<span>Off</span>
													</Button>
												</div>
											) : (
												<div className="flex items-center justify-center gap-1.5 rounded-2xl border border-(--border)/10 bg-(--background)/40 py-2 text-[11px] text-(--text-muted)">
													<Terminal className="h-3.5 w-3.5" />
													<span>Generic Device — alleen WOL &amp; Ping</span>
												</div>
											)}
										</div>
									</div>
								);
							})}
						</div>
					)}
				</main>
			</div>

			{/* Add Site Modal */}
			<Modal open={showAddSite} onClose={() => setShowAddSite(false)} title="Nieuwe Site toevoegen" subtitle="Bijvoorbeeld Home LAN of Work LAN" maxWidth="max-w-md">
				<form onSubmit={handleCreateSite} className="space-y-3.5">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Sitenaam</label>
						<Input required value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} placeholder="Home LAN" />
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Subnet CIDR</label>
							<Input value={newSiteSubnet} onChange={(e) => setNewSiteSubnet(e.target.value)} placeholder="192.168.1.0/24" className="font-mono" />
						</div>
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Broadcast IP</label>
							<Input value={newSiteBroadcast} onChange={(e) => setNewSiteBroadcast(e.target.value)} placeholder="192.168.1.255" className="font-mono" />
						</div>
					</div>
					<div className="flex justify-end gap-2 pt-2">
						<Button variant="secondary" onClick={() => setShowAddSite(false)}>
							Annuleren
						</Button>
						<Button type="submit">Opslaan</Button>
					</div>
				</form>
			</Modal>

			{/* Add Generic Device Modal */}
			<Modal open={showAddDevice} onClose={() => setShowAddDevice(false)} title="Generic Apparaat toevoegen" subtitle="Voor PC's, servers of NAS zonder Pulse app" maxWidth="max-w-md">
				<form onSubmit={handleCreateGenericDevice} className="space-y-3.5">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Site</label>
						<Selector value={newDevSiteId} options={sites.map((s) => ({ value: s.id, label: s.name }))} onChange={setNewDevSiteId} />
					</div>
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Naam</label>
						<Input required value={newDevName} onChange={(e) => setNewDevName(e.target.value)} placeholder="Synology NAS" />
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">MAC-adres</label>
							<Input required value={newDevMac} onChange={(e) => setNewDevMac(e.target.value)} placeholder="C8:7F:54:CE:8B:4F" className="font-mono" />
						</div>
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">LAN IP</label>
							<Input value={newDevIp} onChange={(e) => setNewDevIp(e.target.value)} placeholder="192.168.1.50" className="font-mono" />
						</div>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Type</label>
							<Selector value={newDevType} options={DEVICE_TYPE_OPTIONS} onChange={setNewDevType} />
						</div>
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">Besturingssysteem</label>
							<Selector value={newDevOs} options={OS_OPTIONS} onChange={setNewDevOs} />
						</div>
					</div>
					<div className="flex justify-end gap-2 pt-2">
						<Button variant="secondary" onClick={() => setShowAddDevice(false)}>
							Annuleren
						</Button>
						<Button type="submit">Opslaan</Button>
					</div>
				</form>
			</Modal>

			{/* Remote LAN Scanner Modal */}
			<Modal
				open={showScanner}
				onClose={() => setShowScanner(false)}
				title="Remote LAN Scanner"
				subtitle="Laat een online WOL-Bridge op de gekozen site het lokale netwerk scannen"
				maxWidth="max-w-2xl"
			>
				<div className="flex flex-wrap gap-2">
					<Selector value={scanSiteId} options={sites.map((s) => ({ value: s.id, label: s.name }))} onChange={setScanSiteId} className="min-w-[200px] flex-1" />
					<Button loading={scanning} onClick={handleRemoteScan}>
						<Radar className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
						<span>{scanning ? 'Scannen...' : 'Start Scan'}</span>
					</Button>
				</div>

				{scanError && <div className="mt-3 rounded-2xl border border-[var(--accent-red)]/35 bg-[var(--accent-red)]/12 px-4 py-2.5 text-xs text-[var(--accent-red)]">{scanError}</div>}

				<div className="mt-4 max-h-80 space-y-2 overflow-y-auto">
					{scanResults.length === 0 && !scanning ? (
						<p className="py-8 text-center text-xs text-(--text-muted)">Klik op &quot;Start Scan&quot; om apparaten op dit netwerk te ontdekken.</p>
					) : (
						scanResults.map((item) => (
							<div key={item.macAddress} className="flex items-center justify-between gap-3 rounded-2xl border border-(--border)/10 bg-(--background)/50 px-4 py-3">
								<div>
									<div className="flex items-center gap-2">
										<span className="text-sm font-bold text-(--text)">{item.hostname || item.ip}</span>
										<Badge variant={item.kind === 'managed' ? 'accent' : 'muted'}>{item.kind === 'managed' ? 'Met App' : 'Generic'}</Badge>
										{item.osHint && item.osHint !== 'unknown' && <Badge variant="muted">{item.osVersionHint || OS_LABELS[item.osHint]}</Badge>}
									</div>
									<p className="mt-0.5 font-mono text-xs text-(--text-muted)">
										{item.ip} • {item.macAddress}
									</p>
								</div>

								{item.alreadySaved ? (
									<Badge variant="green">Opgeslagen</Badge>
								) : (
									<Button size="sm" onClick={() => handleSaveDiscovered(item)}>
										+ Opslaan
									</Button>
								)}
							</div>
						))
					)}
				</div>
			</Modal>

			{/* Glassmorphic Confirm Modal (replaces window.confirm!) */}
			<ConfirmModal
				open={Boolean(confirmDialog)}
				title={confirmDialog?.title || ''}
				message={confirmDialog?.message || ''}
				confirmLabel={confirmDialog?.confirmLabel}
				danger={confirmDialog?.danger}
				onConfirm={() => {
					void confirmDialog?.onConfirm();
				}}
				onCancel={() => setConfirmDialog(null)}
			/>
		</div>
	);
}
