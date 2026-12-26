/** @format */

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ExternalLink, Loader2, Pencil, Plus, Server, Terminal, Trash2 } from 'lucide-react';
import { normalizePanelUrl, resolvePanelTarget, type Device, type PanelServer, type SyncPanelServerSharesInput } from '@xernerx/pulse-shared';
import { Badge, Button, Input, Modal } from '@xernerx/react-ui';

export type PanelNavTab = 'overview' | 'projects' | 'containers' | 'files' | 'resources' | 'users' | 'settings';

export interface PanelEmbedState {
	tab: PanelNavTab;
	authenticated: boolean;
	canManageUsers: boolean;
	canManageSettings: boolean;
	dockerConnected?: boolean;
}

export const PANEL_SIDEBAR_ITEMS: Array<{
	id: PanelNavTab;
	label: string;
	icon: React.ComponentType<{ className?: string }>;
	requires?: 'users' | 'settings';
}> = [];

export interface LocalPanelServer {
	id: string;
	name: string;
	url: string;
}

const LOCAL_SERVERS_STORAGE_KEY = 'xernerx_pulse_local_panel_servers_v1';

export function loadLocalPanelServers(): LocalPanelServer[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = window.localStorage.getItem(LOCAL_SERVERS_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

export function saveLocalPanelServers(list: LocalPanelServer[]): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(LOCAL_SERVERS_STORAGE_KEY, JSON.stringify(list));
	} catch {
		// ignore
	}
}

function buildEmbedUrl(baseUrl: string, reloadNonce = 0): string {
	const clean = baseUrl.replace(/\/+$/, '');
	const parentOrigin = typeof window !== 'undefined' && window.location?.origin ? `&parentOrigin=${encodeURIComponent(window.location.origin)}` : '';
	const cacheBust = reloadNonce > 0 ? `&_r=${reloadNonce}` : '';
	return `${clean}/?embed=1${parentOrigin}${cacheBust}`;
}

function canEmbedWithoutMixedContent(url: string): boolean {
	if (typeof window === 'undefined') return true;
	if (window.location.protocol !== 'https:') return true;
	return url.startsWith('https://');
}

interface HostMetricPoint {
	ts: number;
	cpuPercent: number;
	memPercent: number;
	memUsedBytes: number;
	memTotalBytes: number;
	diskPercent: number;
	diskUsedBytes: number;
	diskTotalBytes: number;
	netRxBytesPerSec: number;
	netTxBytesPerSec: number;
}

interface HostMetricsSnapshot {
	cores: number;
	loadAvg: [number, number, number];
	current: HostMetricPoint;
	history: HostMetricPoint[];
}

const panelTokenCache = new Map<string, string>();

function formatBytesCompact(bytes?: number): string {
	if (!bytes || bytes <= 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let idx = 0;
	let val = bytes;
	while (val >= 1024 && idx < units.length - 1) {
		val /= 1024;
		idx += 1;
	}
	return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function formatGbCompact(bytes: number): string {
	if (!bytes || bytes <= 0) return '0 GB';
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatRateCompact(bytesPerSec: number): string {
	if (!bytesPerSec || bytesPerSec <= 0) return '0 B/s';
	if (bytesPerSec < 1024) return `${bytesPerSec.toFixed(1)} B/s`;
	if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
	return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

function HeroProgressRing({ percent, color, label, size = 52, stroke = 4.5 }: { percent: number; color: string; label: string; size?: number; stroke?: number }) {
	const clamped = Math.max(0, Math.min(100, percent));
	const radius = (size - stroke) / 2;
	const circumference = 2 * Math.PI * radius;
	const offset = circumference - (clamped / 100) * circumference;

	return (
		<div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
			<svg width={size} height={size} className="-rotate-90">
				<circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-(--border)/15" />
				<circle
					cx={size / 2}
					cy={size / 2}
					r={radius}
					fill="none"
					stroke={color}
					strokeWidth={stroke}
					strokeLinecap="round"
					strokeDasharray={circumference}
					strokeDashoffset={offset}
					style={{ transition: 'stroke-dashoffset 450ms ease' }}
				/>
			</svg>
			<span className="absolute text-[10.5px] font-bold font-mono text-(--text)">{label}</span>
		</div>
	);
}

function HeroSparkline({ values, color, maxFixed, id }: { values: number[]; color: string; maxFixed?: number; id: string }) {
	const width = 220;
	const height = 40;
	const padY = 4;
	const pts = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
	const maxVal = maxFixed ?? Math.max(10, ...pts) * 1.15;

	const coords = pts.map((v, i) => {
		const x = (i / Math.max(1, pts.length - 1)) * width;
		const clamped = Math.max(0, Math.min(maxVal, v));
		const y = height - padY - (clamped / maxVal) * (height - padY * 2);
		return { x, y };
	});

	let lineD = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
	for (let i = 1; i < coords.length; i += 1) {
		const prev = coords[i - 1]!;
		const cur = coords[i]!;
		const cx = ((prev.x + cur.x) / 2).toFixed(1);
		lineD += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${cur.y.toFixed(1)}, ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
	}
	const areaD = `${lineD} L ${width} ${height} L 0 ${height} Z`;

	return (
		<svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="mt-2.5 h-9 w-full overflow-visible">
			<defs>
				<linearGradient id={`srv-grad-${id}`} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor={color} stopOpacity="0.18" />
					<stop offset="100%" stopColor={color} stopOpacity="0.0" />
				</linearGradient>
			</defs>
			<path d={areaD} fill={`url(#srv-grad-${id})`} />
			<path d={lineD} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function ServerStatusHeroRow({
	id,
	name,
	subtitle,
	osVersion,
	online,
	directUrl,
	fallbackCpu,
	fallbackRam,
	pulseAuthToken,
	canEdit,
	canRemove,
	onOpen,
	onEdit,
	onOpenExternal,
	onRemove,
}: {
	id: string;
	name: string;
	subtitle: string;
	osVersion?: string;
	online: boolean;
	directUrl?: string;
	fallbackCpu?: number;
	fallbackRam?: number;
	pulseAuthToken?: string | null;
	canEdit?: boolean;
	canRemove: boolean;
	onOpen: () => void;
	onEdit?: () => void;
	onOpenExternal?: () => void;
	onRemove?: () => void;
}) {
	const [metrics, setMetrics] = useState<HostMetricsSnapshot | null>(null);

	useEffect(() => {
		if (!directUrl || !canEmbedWithoutMixedContent(directUrl)) return;
		const baseUrl = directUrl.replace(/\/+$/, '');
		let cancelled = false;

		const fetchMetrics = async () => {
			try {
				let token = panelTokenCache.get(baseUrl);
				if (!token && pulseAuthToken) {
					const ssoRes = await fetch(`${baseUrl}/api/v1/auth/pulse-sso`, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ pulseToken: pulseAuthToken }),
					});
					if (ssoRes.ok) {
						const data = (await ssoRes.json()) as { token?: string };
						if (data.token) {
							token = data.token;
							panelTokenCache.set(baseUrl, token);
						}
					}
				}
				if (!token || cancelled) return;
				const res = await fetch(`${baseUrl}/api/v1/system/metrics`, {
					headers: { Authorization: `Bearer ${token}` },
				});
				if (res.status === 401) {
					panelTokenCache.delete(baseUrl);
					return;
				}
				if (res.ok) {
					const data = (await res.json()) as { metrics?: HostMetricsSnapshot };
					if (!cancelled && data.metrics) setMetrics(data.metrics);
				}
			} catch {
				// Fallback to Pulse telemetry if direct metrics aren't reachable
			}
		};

		void fetchMetrics();
		const timer = setInterval(() => void fetchMetrics(), 2000);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	}, [directUrl, pulseAuthToken]);

	const cur = metrics?.current;
	const hist = metrics?.history ?? [];
	const isOnline = online || Boolean(metrics);
	const cpuVal = cur?.cpuPercent ?? fallbackCpu ?? 0;
	const memVal = cur?.memPercent ?? fallbackRam ?? 0;
	const diskVal = cur?.diskPercent ?? 0;
	const netInPeak = Math.max(1024, ...hist.map((p) => p.netRxBytesPerSec));
	const netOutPeak = Math.max(1024, ...hist.map((p) => p.netTxBytesPerSec));
	const netInPct = cur ? Math.min(100, (cur.netRxBytesPerSec / netInPeak) * 100) : 0;
	const netOutPct = cur ? Math.min(100, (cur.netTxBytesPerSec / netOutPeak) * 100) : 0;
	const diskColor = diskVal >= 90 ? '#ef4444' : diskVal >= 80 ? '#f59e0b' : '#22c55e';
	const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');

	return (
		<div onClick={onOpen} className="group cursor-pointer rounded-3xl px-3 py-4 -mx-3 transition hover:bg-(--foreground)/30 border-b border-(--border)/12 last:border-b-0">
			{/* Compact Server Identity Header */}
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
				<div className="flex min-w-0 items-center gap-2.5">
					<span
						className={`h-2 w-2 shrink-0 rounded-full ${
							isOnline ? 'bg-[var(--accent-green)] shadow-[0_0_8px_color-mix(in_srgb,var(--accent-green)_55%,transparent)]' : 'bg-(--text-muted)/40'
						}`}
					/>
					<span className="truncate text-sm font-bold text-(--text)">{name}</span>
					<span className="truncate font-mono text-[11px] text-(--text-muted)">{subtitle}</span>
					{osVersion && <span className="hidden md:inline text-[11px] text-(--text-muted)/80">· {osVersion}</span>}
				</div>
				<div className="flex items-center gap-1">
					{canEdit && onEdit && (
						<button
							type="button"
							title="Edit server name / domain"
							onClick={(e) => {
								e.stopPropagation();
								onEdit();
							}}
							className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-(--text-muted) transition hover:bg-(--foreground)/50 hover:text-(--text)"
						>
							<Pencil className="h-3.5 w-3.5" />
						</button>
					)}
					{onOpenExternal && (
						<button
							type="button"
							title="Open in browser"
							onClick={(e) => {
								e.stopPropagation();
								onOpenExternal();
							}}
							className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-(--text-muted) transition hover:bg-(--foreground)/50 hover:text-(--text)"
						>
							<ExternalLink className="h-3.5 w-3.5" />
						</button>
					)}
					{canRemove && onRemove && (
						<button
							type="button"
							title="Remove server"
							onClick={(e) => {
								e.stopPropagation();
								onRemove();
							}}
							className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-(--text-muted) transition hover:bg-(--foreground)/50 hover:text-[var(--accent-red)]"
						>
							<Trash2 className="h-3.5 w-3.5" />
						</button>
					)}
					<span className="inline-flex items-center gap-1 pl-1 text-xs font-semibold text-(--text-muted) transition group-hover:text-(--accent)">
						Open <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
					</span>
				</div>
			</div>

			{/* 5-Column Overview Status Hero */}
			<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 lg:divide-x divide-(--border)/10">
				{/* CPU */}
				<div className="py-2 lg:px-5 lg:first:pl-1 flex flex-col justify-between">
					<div className="flex items-center gap-3">
						<HeroProgressRing percent={cpuVal} color="#f97316" label={`${Math.round(cpuVal)}%`} />
						<div className="min-w-0">
							<div className="text-xs font-semibold text-(--text)">CPU</div>
							<div className="text-xs font-mono font-bold text-[#f97316]">{cpuVal.toFixed(1)}%</div>
							<div className="text-[10.5px] text-(--text-muted) font-mono truncate">
								{metrics ? `${metrics.cores}c · ${metrics.loadAvg.map((n) => n.toFixed(2)).join(', ')}` : online ? 'live' : 'offline'}
							</div>
						</div>
					</div>
					<HeroSparkline id={`${safeId}-cpu`} values={hist.length ? hist.map((p) => p.cpuPercent) : [cpuVal, cpuVal]} color="#f97316" maxFixed={100} />
				</div>

				{/* Memory */}
				<div className="py-2 lg:px-5 flex flex-col justify-between">
					<div className="flex items-center gap-3">
						<HeroProgressRing percent={memVal} color="#3b82f6" label={`${Math.round(memVal)}%`} />
						<div className="min-w-0">
							<div className="text-xs font-semibold text-(--text)">Memory</div>
							<div className="text-xs font-mono font-bold text-[#3b82f6]">{memVal.toFixed(1)}%</div>
							<div className="text-[10.5px] text-(--text-muted) font-mono truncate">
								{cur ? `${formatBytesCompact(cur.memUsedBytes)} / ${formatBytesCompact(cur.memTotalBytes)}` : '—'}
							</div>
						</div>
					</div>
					<HeroSparkline id={`${safeId}-mem`} values={hist.length ? hist.map((p) => p.memPercent) : [memVal, memVal]} color="#3b82f6" maxFixed={100} />
				</div>

				{/* Disk */}
				<div className="py-2 lg:px-5 flex flex-col justify-between">
					<div className="flex items-center gap-3">
						<HeroProgressRing percent={diskVal} color={diskColor} label={`${Math.round(diskVal)}%`} />
						<div className="min-w-0">
							<div className="text-xs font-semibold text-(--text)">Disk</div>
							<div className="text-xs font-mono font-bold" style={{ color: diskColor }}>
								{diskVal.toFixed(1)}%
							</div>
							<div className="text-[10.5px] text-(--text-muted) font-mono truncate">{cur ? `${formatGbCompact(cur.diskUsedBytes)} / ${formatGbCompact(cur.diskTotalBytes)}` : '—'}</div>
						</div>
					</div>
					<HeroSparkline id={`${safeId}-disk`} values={hist.length ? hist.map((p) => p.diskPercent) : [diskVal, diskVal]} color={diskColor} maxFixed={100} />
				</div>

				{/* Network In */}
				<div className="py-2 lg:px-5 flex flex-col justify-between">
					<div className="flex items-center gap-3">
						<HeroProgressRing percent={netInPct} color="#06b6d4" label="IN" />
						<div className="min-w-0">
							<div className="text-xs font-semibold text-(--text)">Network In</div>
							<div className="text-xs font-mono font-bold text-[#06b6d4] truncate">{formatRateCompact(cur?.netRxBytesPerSec ?? 0)}</div>
							<div className="text-[10.5px] text-(--text-muted) truncate">ingress</div>
						</div>
					</div>
					<HeroSparkline id={`${safeId}-netin`} values={hist.length ? hist.map((p) => p.netRxBytesPerSec) : [0, 0]} color="#06b6d4" />
				</div>

				{/* Network Out */}
				<div className="py-2 lg:px-5 lg:last:pr-1 flex flex-col justify-between">
					<div className="flex items-center gap-3">
						<HeroProgressRing percent={netOutPct} color="#8b7cf6" label="OUT" />
						<div className="min-w-0">
							<div className="text-xs font-semibold text-(--text)">Network Out</div>
							<div className="text-xs font-mono font-bold text-(--accent) truncate">{formatRateCompact(cur?.netTxBytesPerSec ?? 0)}</div>
							<div className="text-[10.5px] text-(--text-muted) truncate">egress</div>
						</div>
					</div>
					<HeroSparkline id={`${safeId}-netout`} values={hist.length ? hist.map((p) => p.netTxBytesPerSec) : [0, 0]} color="#8b7cf6" />
				</div>
			</div>
		</div>
	);
}

export interface PanelSidebarServer {
	id: string;
	name: string;
	online: boolean;
}

export interface ServersViewProps {
	cloudServers: PanelServer[];
	serverDevices?: Device[];
	pulseAuthToken?: string | null;
	selectedServerId: string | null;
	onSelectServer: (id: string | null, serverName?: string) => void;
	onServersChange?: (servers: PanelSidebarServer[]) => void;
	loading?: boolean;
	activePanelTab?: PanelNavTab;
	refreshSignal?: number;
	onPanelStateChange?: (state: PanelEmbedState) => void;
	onIframeLoadingChange?: (loading: boolean, serverName?: string) => void;
	probePanelHost?: (ip: string, port: number) => Promise<boolean>;
	onSyncServerShares?: (payload: SyncPanelServerSharesInput) => void | Promise<void>;
	onUpdateCloudServer?: (server: PanelServer, patch: { name?: string; panelPublicUrl?: string | null }) => void | Promise<void>;
	onDeleteCloudServer?: (server: PanelServer) => void;
	onOpenExternal?: (url: string) => void;
	renderRelayFallback?: (server: PanelServer) => React.ReactNode;
}

export function ServersView({
	cloudServers,
	serverDevices = [],
	pulseAuthToken,
	selectedServerId,
	onSelectServer,
	onServersChange,
	loading = false,
	activePanelTab = 'overview',
	refreshSignal = 0,
	onPanelStateChange,
	onIframeLoadingChange,
	probePanelHost,
	onSyncServerShares,
	onUpdateCloudServer,
	onDeleteCloudServer,
	onOpenExternal,
	renderRelayFallback,
}: ServersViewProps) {
	const [localServers, setLocalServers] = useState<LocalPanelServer[]>([]);
	const [initializedLocal, setInitializedLocal] = useState(false);
	const [verifiedDeviceIds, setVerifiedDeviceIds] = useState<Record<string, boolean>>({});
	const [probedKey, setProbedKey] = useState<string>('');
	const [viewMode, setViewMode] = useState<'embed' | 'relay'>('embed');
	const [iframeReloadNonce, setIframeReloadNonce] = useState(0);
	const iframeRef = useRef<HTMLIFrameElement | null>(null);
	const prevRefreshSignalRef = useRef(refreshSignal);
	const iframeLoadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const onPanelStateChangeRef = useRef(onPanelStateChange);
	onPanelStateChangeRef.current = onPanelStateChange;
	const onIframeLoadingChangeRef = useRef(onIframeLoadingChange);
	onIframeLoadingChangeRef.current = onIframeLoadingChange;
	const onSyncServerSharesRef = useRef(onSyncServerShares);
	onSyncServerSharesRef.current = onSyncServerShares;
	const onServersChangeRef = useRef(onServersChange);
	onServersChangeRef.current = onServersChange;
	const lastNotifiedServersKeyRef = useRef<string>('');

	const [showAdd, setShowAdd] = useState(false);
	const [newName, setNewName] = useState('');
	const [newUrl, setNewUrl] = useState('');
	const [editingItem, setEditingItem] = useState<{
		kind: 'cloud' | 'local';
		name: string;
		url: string;
		cloudServer?: PanelServer;
		localServer?: LocalPanelServer;
	} | null>(null);
	const [editName, setEditName] = useState('');
	const [editUrl, setEditUrl] = useState('');
	const [savingEdit, setSavingEdit] = useState(false);

	useEffect(() => {
		setLocalServers(loadLocalPanelServers());
		setInitializedLocal(true);
	}, []);

	// Probe `server` devices on :4060 when desktop IPC probe is available
	const candidateKey = useMemo(() => {
		const enrolledIps = new Set<string>();
		for (const srv of cloudServers) {
			if (srv.lanIp) enrolledIps.add(srv.lanIp);
			if (srv.hostIp) enrolledIps.add(srv.hostIp);
		}
		return serverDevices
			.filter((d) => d.deviceType === 'server')
			.map((d) => ({ id: d.id, ip: d.lanIp || d.tailscaleIp || '' }))
			.filter((d) => Boolean(d.ip) && !enrolledIps.has(d.ip))
			.map((d) => `${d.id}@${d.ip}`)
			.join(',');
	}, [cloudServers, serverDevices]);

	const expectedProbeKey = probePanelHost && candidateKey ? `${candidateKey}#${refreshSignal}` : '';

	useEffect(() => {
		if (!candidateKey) {
			setVerifiedDeviceIds({});
			setProbedKey('');
			return;
		}
		if (!probePanelHost) {
			const map: Record<string, boolean> = {};
			for (const entry of candidateKey.split(',')) {
				const id = entry.split('@')[0];
				if (id) map[id] = true;
			}
			setVerifiedDeviceIds(map);
			setProbedKey('');
			return;
		}

		let cancelled = false;
		const pairs = candidateKey.split(',').map((entry) => {
			const [id, ip] = entry.split('@');
			return { id: id!, ip: ip! };
		});

		void Promise.all(
			pairs.map(async ({ id, ip }) => {
				try {
					const hasPanel = await probePanelHost(ip, 4060);
					return [id, Boolean(hasPanel)] as const;
				} catch {
					return [id, false] as const;
				}
			})
		).then((results) => {
			if (cancelled) return;
			const next: Record<string, boolean> = {};
			for (const [id, ok] of results) {
				if (ok) next[id] = true;
			}
			setVerifiedDeviceIds(next);
			setProbedKey(expectedProbeKey);
		});

		return () => {
			cancelled = true;
		};
	}, [probePanelHost, candidateKey, expectedProbeKey]);

	const isLoading = Boolean(loading) || !initializedLocal || (Boolean(expectedProbeKey) && probedKey !== expectedProbeKey);

	const combined = useMemo(() => {
		const items: Array<{
			id: string;
			kind: 'cloud' | 'device' | 'local';
			name: string;
			subtitle: string;
			directUrl?: string;
			online: boolean;
			cpuPercent?: number;
			ramPercent?: number;
			osVersion?: string;
			containersLabel?: string;
			cloudServer?: PanelServer;
			localServer?: LocalPanelServer;
		}> = [];
		const seenIps = new Set<string>();
		const seenUrls = new Set<string>();

		for (const srv of cloudServers) {
			const target = resolvePanelTarget(srv);
			if (srv.lanIp) seenIps.add(srv.lanIp);
			if (srv.hostIp) seenIps.add(srv.hostIp);
			if (target.directUrl) seenUrls.add(target.directUrl.toLowerCase());
			items.push({
				id: `cloud:${srv.id}`,
				kind: 'cloud',
				name: srv.name,
				subtitle: (target.directUrl || `${srv.hostIp || srv.lanIp || srv.hostname || 'Remote'}:${srv.panelPort}`).replace(/^https?:\/\//i, ''),
				directUrl: target.directUrl,
				online: srv.online,
				cpuPercent: srv.telemetry?.cpuPercent,
				ramPercent: srv.telemetry?.ramPercent,
				osVersion: srv.osVersion || srv.telemetry?.osVersion,
				containersLabel: srv.telemetry ? `${srv.telemetry.containersRunning}/${srv.telemetry.containersTotal}` : undefined,
				cloudServer: srv,
			});
		}

		for (const dev of serverDevices) {
			if (dev.deviceType !== 'server') continue;
			if (!verifiedDeviceIds[dev.id]) continue;
			const ip = dev.lanIp || dev.tailscaleIp;
			if (!ip) continue;
			if (seenIps.has(ip)) continue;
			seenIps.add(ip);
			items.push({
				id: `device:${dev.id}`,
				kind: 'device',
				name: dev.name,
				subtitle: `${ip}:4060`,
				directUrl: `http://${ip}:4060`,
				online: dev.online,
				cpuPercent: dev.telemetry?.cpuPercent,
				ramPercent: dev.telemetry?.ramPercent,
				osVersion: dev.osVersion || dev.telemetry?.osVersion,
			});
		}

		for (const loc of localServers) {
			const normUrl = normalizePanelUrl(loc.url) || loc.url;
			if (seenUrls.has(normUrl.toLowerCase())) continue;
			seenUrls.add(normUrl.toLowerCase());
			items.push({
				id: `local:${loc.id}`,
				kind: 'local',
				name: loc.name,
				subtitle: normUrl.replace(/^https?:\/\//i, ''),
				directUrl: normUrl,
				online: true,
				localServer: loc,
			});
		}

		return items;
	}, [cloudServers, serverDevices, verifiedDeviceIds, localServers]);

	useEffect(() => {
		const summary: PanelSidebarServer[] = combined.map((c) => ({
			id: c.id,
			name: c.name,
			online: c.online,
		}));
		const key = JSON.stringify(summary);
		if (key === lastNotifiedServersKeyRef.current) return;
		lastNotifiedServersKeyRef.current = key;
		onServersChangeRef.current?.(summary);
	}, [combined]);

	const active = selectedServerId ? (combined.find((c) => c.id === selectedServerId) ?? null) : null;

	const ssoRetryTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
	const clearSsoRetryTimers = useCallback(() => {
		for (const timer of ssoRetryTimersRef.current) clearTimeout(timer);
		ssoRetryTimersRef.current = [];
	}, []);

	const sendPulseSsoToIframe = useCallback(() => {
		if (!active?.directUrl || !iframeRef.current?.contentWindow) return;
		try {
			const targetOrigin = new URL(active.directUrl).origin;
			if (pulseAuthToken) {
				iframeRef.current.contentWindow.postMessage({ type: 'xernerx-pulse:sso', pulseToken: pulseAuthToken }, targetOrigin);
			}
			iframeRef.current.contentWindow.postMessage({ type: 'xernerx-pulse:navigate', tab: activePanelTab }, targetOrigin);
		} catch {
			// ignore invalid URL
		}
	}, [pulseAuthToken, active?.directUrl, activePanelTab]);

	const clearIframeLoadTimeout = useCallback(() => {
		if (iframeLoadTimeoutRef.current) {
			clearTimeout(iframeLoadTimeoutRef.current);
			iframeLoadTimeoutRef.current = null;
		}
	}, []);

	const handleIframeLoad = useCallback(() => {
		clearIframeLoadTimeout();
		onIframeLoadingChangeRef.current?.(false, active?.name);
		clearSsoRetryTimers();
		sendPulseSsoToIframe();
		// Retry briefly in case Panel's /api/v1/auth/status completes after iframe onLoad
		ssoRetryTimersRef.current = [250, 800, 1800].map((delay) => setTimeout(() => sendPulseSsoToIframe(), delay));
	}, [active?.name, clearIframeLoadTimeout, clearSsoRetryTimers, sendPulseSsoToIframe]);

	useEffect(() => clearSsoRetryTimers, [active?.id, clearSsoRetryTimers]);

	useEffect(() => {
		if (!active?.directUrl || !iframeRef.current?.contentWindow) return;
		try {
			const targetOrigin = new URL(active.directUrl).origin;
			iframeRef.current.contentWindow.postMessage({ type: 'xernerx-pulse:navigate', tab: activePanelTab }, targetOrigin);
		} catch {
			// ignore
		}
	}, [active?.directUrl, activePanelTab]);

	useEffect(() => {
		if (refreshSignal === prevRefreshSignalRef.current) return;
		prevRefreshSignalRef.current = refreshSignal;
		if (!refreshSignal || !active?.directUrl || viewMode !== 'embed') return;

		onIframeLoadingChangeRef.current?.(true, active.name);
		clearIframeLoadTimeout();
		iframeLoadTimeoutRef.current = setTimeout(() => {
			onIframeLoadingChangeRef.current?.(false, active.name);
		}, 8000);
		setIframeReloadNonce((n) => n + 1);
	}, [refreshSignal, active?.directUrl, active?.name, viewMode, clearIframeLoadTimeout]);

	useEffect(
		() => () => {
			clearIframeLoadTimeout();
			onIframeLoadingChangeRef.current?.(false);
		},
		[active?.id, clearIframeLoadTimeout]
	);

	useEffect(() => {
		if (!active?.directUrl) return;
		let expectedOrigin = '';
		try {
			expectedOrigin = new URL(active.directUrl).origin;
		} catch {
			return;
		}
		const onMsg = (event: MessageEvent) => {
			if (event.origin !== expectedOrigin) return;
			if (iframeRef.current?.contentWindow && event.source !== iframeRef.current.contentWindow) return;
			const data = event.data as {
				type?: string;
				tab?: PanelNavTab;
				authenticated?: boolean;
				canManageUsers?: boolean;
				canManageSettings?: boolean;
				dockerConnected?: boolean;
				sharedWithUsernames?: string[];
			} | null;
			if (data?.type === 'xernerx-panel:ready') {
				sendPulseSsoToIframe();
			} else if (data?.type === 'xernerx-panel:shares' && Array.isArray(data.sharedWithUsernames)) {
				const syncFn = onSyncServerSharesRef.current;
				if (syncFn && active?.directUrl) {
					let hostIp = active.cloudServer?.hostIp || active.cloudServer?.lanIp;
					let panelPort = active.cloudServer?.panelPort || 4060;
					let panelPublicUrl = active.cloudServer?.panelPublicUrl;
					try {
						const parsed = new URL(active.directUrl);
						if (!hostIp) hostIp = parsed.hostname;
						if (parsed.port) panelPort = Number(parsed.port) || 4060;
						if (parsed.protocol === 'https:') panelPublicUrl = parsed.origin;
					} catch {
						// ignore
					}
					void syncFn({
						serverId: active.cloudServer?.id,
						name: active.name,
						hostname: active.cloudServer?.hostname || active.name,
						hostIp,
						lanIp: hostIp,
						panelPort,
						panelPublicUrl,
						os: active.cloudServer?.os || 'linux',
						osVersion: active.osVersion,
						sharedWithUsernames: data.sharedWithUsernames,
					});
				}
			} else if (data?.type === 'xernerx-panel:state' && data.tab) {
				if (data.authenticated) {
					clearSsoRetryTimers();
				}
				onPanelStateChangeRef.current?.({
					tab: data.tab,
					authenticated: Boolean(data.authenticated),
					canManageUsers: Boolean(data.canManageUsers),
					canManageSettings: Boolean(data.canManageSettings),
					dockerConnected: data.dockerConnected,
				});
			}
		};
		window.addEventListener('message', onMsg);
		return () => window.removeEventListener('message', onMsg);
	}, [active?.directUrl, sendPulseSsoToIframe]);

	useEffect(() => {
		if (!active) return;
		if (active.directUrl && canEmbedWithoutMixedContent(active.directUrl)) {
			setViewMode('embed');
		} else if (active.cloudServer && renderRelayFallback) {
			setViewMode('relay');
		} else {
			setViewMode('embed');
		}
	}, [active?.id, active?.directUrl]);

	const handleAddLocal = (e: React.FormEvent) => {
		e.preventDefault();
		const url = normalizePanelUrl(newUrl);
		if (!url) return;
		const entry: LocalPanelServer = {
			id: `${Date.now()}`,
			name: newName.trim() || url.replace(/^https?:\/\//i, ''),
			url,
		};
		const next = [...localServers, entry];
		setLocalServers(next);
		saveLocalPanelServers(next);
		setNewName('');
		setNewUrl('');
		setShowAdd(false);
		onSelectServer(`local:${entry.id}`, entry.name);
	};

	const handleRemoveLocal = (id: string) => {
		const next = localServers.filter((s) => s.id !== id);
		setLocalServers(next);
		saveLocalPanelServers(next);
		if (selectedServerId === `local:${id}`) {
			onSelectServer(null, '');
		}
	};

	const openEditServer = (item: { kind: 'cloud' | 'local'; name: string; directUrl?: string; cloudServer?: PanelServer; localServer?: LocalPanelServer }) => {
		setEditingItem({
			kind: item.kind,
			name: item.name,
			url: item.kind === 'cloud' ? item.cloudServer?.panelPublicUrl || '' : item.localServer?.url || item.directUrl || '',
			cloudServer: item.cloudServer,
			localServer: item.localServer,
		});
		setEditName(item.name);
		setEditUrl(item.kind === 'cloud' ? item.cloudServer?.panelPublicUrl || '' : item.localServer?.url || item.directUrl || '');
	};

	const handleSaveEdit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!editingItem) return;
		const cleanName = editName.trim() || editingItem.name;
		if (editingItem.kind === 'local' && editingItem.localServer) {
			const normalized = normalizePanelUrl(editUrl);
			if (!normalized) return;
			const next = localServers.map((s) => (s.id === editingItem.localServer!.id ? { ...s, name: cleanName, url: normalized } : s));
			setLocalServers(next);
			saveLocalPanelServers(next);
			setEditingItem(null);
			return;
		}
		if (editingItem.kind === 'cloud' && editingItem.cloudServer && onUpdateCloudServer) {
			setSavingEdit(true);
			try {
				const rawUrl = editUrl.trim();
				const normalizedPublic = rawUrl ? normalizePanelUrl(rawUrl) : null;
				await onUpdateCloudServer(editingItem.cloudServer, {
					name: cleanName,
					panelPublicUrl: normalizedPublic,
				});
				setEditingItem(null);
			} finally {
				setSavingEdit(false);
			}
		}
	};

	const openExternal = (url: string) => {
		if (onOpenExternal) onOpenExternal(url);
		else window.open(url, '_blank', 'noopener,noreferrer');
	};

	// VIEW 2: Inside a selected server (pure edge-to-edge embedded Panel filling the full inset viewport)
	if (active) {
		return (
			<div className="flex h-full w-full flex-col">
				{viewMode === 'relay' && active.cloudServer && renderRelayFallback ? (
					<div className="min-h-0 flex-1 overflow-y-auto" style={{ padding: 'var(--ui-gap)' }}>
						<div className="mx-auto w-full max-w-(--page-width)">{renderRelayFallback(active.cloudServer)}</div>
					</div>
				) : active.directUrl ? (
					<div className="relative min-h-0 flex-1 overflow-hidden bg-transparent">
						{!canEmbedWithoutMixedContent(active.directUrl) && (
							<div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-(--border)/15 bg-(--background)/80 px-4 py-2 text-xs text-(--text-muted)">
								<span>
									Browser blocks plain <code>http://</code> iframes on <code>https://</code> pages. Use Pulse Desktop, set an HTTPS Cloudflare domain, or switch to Relay mode.
								</span>
								<div className="flex items-center gap-2">
									{active.cloudServer && renderRelayFallback && (
										<Button size="sm" onClick={() => setViewMode('relay')}>
											<Terminal className="h-3.5 w-3.5" /> Switch to Relay Console
										</Button>
									)}
									<Button size="sm" variant="secondary" onClick={() => openExternal(active.directUrl!)}>
										<ExternalLink className="h-3.5 w-3.5" /> Open Directly
									</Button>
								</div>
							</div>
						)}
						<iframe
							ref={iframeRef}
							key={`${active.id}:${iframeReloadNonce}`}
							src={buildEmbedUrl(active.directUrl, iframeReloadNonce)}
							title={`Xernerx Panel — ${active.name}`}
							className="h-full w-full border-0 bg-transparent"
							referrerPolicy="origin"
							allow="clipboard-read; clipboard-write"
							onLoad={handleIframeLoad}
						/>
					</div>
				) : (
					<div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-(--border)/15 bg-(--background)/65 p-8 text-center">
						<Badge variant="orange">No Direct URL</Badge>
						<p className="mt-2 text-xs text-(--text-muted)">This server has no direct URL configured.</p>
					</div>
				)}
			</div>
		);
	}

	// VIEW 1 (DEFAULT): Clean Server List with Overview Status Hero -> Clickthrough to any Panel server
	return (
		<div className="space-y-5">
			<div className="flex items-center justify-between gap-3">
				<h1 className="text-xl font-bold text-(--text)">Servers</h1>
				<Button size="sm" onClick={() => setShowAdd(true)}>
					<Plus className="h-4 w-4" /> Add Server
				</Button>
			</div>

			{isLoading && combined.length === 0 ? (
				<div className="space-y-4">
					<div className="flex items-center gap-2.5 text-xs font-semibold text-(--text-muted)">
						<Loader2 className="h-4 w-4 animate-spin text-(--accent)" />
						<span>Loading Xernerx Panel servers...</span>
					</div>
					<div className="space-y-4">
						{[0, 1].map((idx) => (
							<div key={idx} className="animate-pulse border-b border-(--border)/10 pb-5">
								<div className="mb-3 h-4 w-44 rounded-full bg-(--border)/15" />
								<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
									{[0, 1, 2, 3, 4].map((c) => (
										<div key={c} className="space-y-3">
											<div className="flex items-center gap-3">
												<div className="h-12 w-12 rounded-full bg-(--border)/12" />
												<div className="space-y-1.5 flex-1">
													<div className="h-3 w-12 rounded-full bg-(--border)/15" />
													<div className="h-3 w-16 rounded-full bg-(--border)/10" />
												</div>
											</div>
											<div className="h-8 w-full rounded-lg bg-(--border)/8" />
										</div>
									))}
								</div>
							</div>
						))}
					</div>
				</div>
			) : combined.length === 0 ? (
				<div className="flex min-h-[60vh] flex-col items-center justify-center p-8 text-center">
					<Server className="mb-3 h-8 w-8 text-(--accent)/75" />
					<h2 className="text-base font-bold text-(--text)">No Xernerx Panel servers found</h2>
					<p className="mt-1 max-w-md text-xs text-(--text-muted)">
						Add any server running Xernerx Panel (:4060) directly by IP/URL, or complete the Panel Setup Wizard with your Pulse account.
					</p>
					<div className="mt-5">
						<Button size="sm" onClick={() => setShowAdd(true)}>
							<Plus className="h-4 w-4" /> Add Server by IP / URL
						</Button>
					</div>
				</div>
			) : (
				<div className="space-y-2">
					{combined.map((item) => (
						<ServerStatusHeroRow
							key={item.id}
							id={item.id}
							name={item.name}
							subtitle={item.subtitle}
							osVersion={item.osVersion}
							online={item.online}
							directUrl={item.directUrl}
							fallbackCpu={item.cpuPercent}
							fallbackRam={item.ramPercent}
							pulseAuthToken={pulseAuthToken}
							canEdit={item.kind === 'local' || Boolean(item.kind === 'cloud' && onUpdateCloudServer)}
							canRemove={item.kind !== 'device'}
							onOpen={() => onSelectServer(item.id, item.name)}
							onEdit={
								item.kind === 'local' || (item.kind === 'cloud' && onUpdateCloudServer)
									? () =>
											openEditServer({
												kind: item.kind as 'cloud' | 'local',
												name: item.name,
												directUrl: item.directUrl,
												cloudServer: item.cloudServer,
												localServer: item.localServer,
											})
									: undefined
							}
							onOpenExternal={item.directUrl ? () => openExternal(item.directUrl!) : undefined}
							onRemove={() => {
								if (item.kind === 'local' && item.localServer) handleRemoveLocal(item.localServer.id);
								else if (item.cloudServer && onDeleteCloudServer) onDeleteCloudServer(item.cloudServer);
							}}
						/>
					))}
				</div>
			)}

			<Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add Panel Server" subtitle="Connect by public HTTPS domain (Cloudflare Tunnel) or local IP (:4060).">
				<form onSubmit={handleAddLocal} className="space-y-4">
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-(--text-muted)">Server Name</label>
						<Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="lynx" />
					</div>
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-(--text-muted)">Domain, URL, or IP Address</label>
						<Input required value={newUrl} onChange={(e) => setNewUrl(e.target.value)} placeholder="lynx.hosting.xernerx.com or 192.168.1.10:4060" className="font-mono" />
						{newUrl.trim() && (
							<div className="text-[11px] font-mono text-(--text-muted)">
								Will connect to: <span className="text-(--accent)">{normalizePanelUrl(newUrl)}</span>
							</div>
						)}
					</div>
					<div className="flex justify-end gap-2 pt-2">
						<Button variant="secondary" onClick={() => setShowAdd(false)}>
							Cancel
						</Button>
						<Button type="submit">Connect Server</Button>
					</div>
				</form>
			</Modal>

			<Modal
				open={Boolean(editingItem)}
				onClose={() => setEditingItem(null)}
				title="Edit Panel Server"
				subtitle={
					editingItem?.kind === 'cloud'
						? 'Set a public HTTPS domain (e.g. lynx.hosting.xernerx.com) to access this Panel from anywhere, or leave blank to use LAN/IP.'
						: 'Update server display name or domain / IP address.'
				}
			>
				<form onSubmit={handleSaveEdit} className="space-y-4">
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-(--text-muted)">Server Name</label>
						<Input required value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="lynx" />
					</div>
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-(--text-muted)">{editingItem?.kind === 'cloud' ? 'Public Domain / URL (optional)' : 'Domain, URL, or IP Address'}</label>
						<Input required={editingItem?.kind === 'local'} value={editUrl} onChange={(e) => setEditUrl(e.target.value)} placeholder="lynx.hosting.xernerx.com" className="font-mono" />
						{editUrl.trim() && (
							<div className="text-[11px] font-mono text-(--text-muted)">
								Normalized URL: <span className="text-(--accent)">{normalizePanelUrl(editUrl)}</span>
							</div>
						)}
					</div>
					<div className="flex justify-end gap-2 pt-2">
						<Button type="button" variant="secondary" onClick={() => setEditingItem(null)}>
							Cancel
						</Button>
						<Button type="submit" loading={savingEdit}>
							Save
						</Button>
					</div>
				</form>
			</Modal>
		</div>
	);
}
