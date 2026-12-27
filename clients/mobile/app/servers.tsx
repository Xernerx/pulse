/** @format */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Activity, ArrowLeft, ArrowUpCircle, Box, ChevronRight, Clock, ExternalLink, RefreshCw, Share2, Trash2 } from 'lucide-react-native';
import { resolvePanelTarget } from '@xernerx/pulse-shared';
import { CloseIcon, DeviceTypeIcon, PlusIcon } from '../src/components/PulseIcons';
import { usePulseSidebar } from '../src/components/PulseSidebar';
import { PulseConfirmModal } from '../src/components/PulseUi';
import { ServerDomainsTab } from '../src/components/servers/ServerDomainsTab';
import { ServerSystemTab } from '../src/components/servers/ServerSystemTab';
import { ServiceDetailModal } from '../src/components/servers/ServiceDetailModal';
import {
	formatBytesCompact,
	formatCompactGb,
	formatRateCompact,
	formatUptime,
	type CloudflareStatusSnapshot,
	type CombinedServerItem,
	type HostMetricsSnapshot,
	type PanelUpdateInfo,
	type RemoteContainer,
	type RemoteContainerStats,
	type RemoteDockerImage,
	type RemoteDockerVolume,
	type RemoteDomainEntry,
	type RemotePanelHostEntry,
	type RemotePortEntry,
	type RemoteProject,
	type RemoteService,
	type ServerSystemInfo,
} from '../src/components/servers/types';
import { usePulseI18n } from '../src/i18n';
import { usePulseSession } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

const panelTokenCache = new Map<string, string>();

type ServerDetailTab = 'projects' | 'containers' | 'domains' | 'system';

function MetricBar({ label, valueText, percent, color }: { label: string; valueText: string; percent: number; color: string }) {
	const { palette } = useXernerxTheme();
	const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
	return (
		<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
			<View style={styles.metricTop}>
				<Text style={[styles.metricLabel, { color: palette.textMuted }]}>{label}</Text>
				<Text numberOfLines={1} style={[styles.metricVal, { color, fontFamily: FONTS.mono }]}>
					{valueText}
				</Text>
			</View>
			<View style={[styles.barTrack, { backgroundColor: palette.cardSurface }]}>
				<View style={[styles.barFill, { width: `${clamped}%`, backgroundColor: color }]} />
			</View>
		</View>
	);
}

export default function MobileServersScreen() {
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { user, servers, localPanelServers, loading, client, addLocalPanelServer, deleteLocalPanelServer, deleteCloudServer, refresh } = usePulseSession();
	const { selectedServerId, setSelectedServerId, showToast } = usePulseSidebar();

	const [showAddModal, setShowAddModal] = useState(false);
	const [newName, setNewName] = useState('');
	const [newUrl, setNewUrl] = useState('');
	const [addingServer, setAddingServer] = useState(false);

	const [confirmModal, setConfirmModal] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		danger?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);

	// Detail view state for a selected server
	const [detailTab, setDetailTab] = useState<ServerDetailTab>('projects');
	const [detailLoading, setDetailLoading] = useState(false);
	const [detailError, setDetailError] = useState<string | null>(null);
	const [searchQuery, setSearchQuery] = useState('');
	const [containerFilter, setContainerFilter] = useState<'all' | 'running' | 'stopped'>('all');

	const [projects, setProjects] = useState<RemoteProject[]>([]);
	const [services, setServices] = useState<RemoteService[]>([]);
	const [containers, setContainers] = useState<RemoteContainer[]>([]);
	const [containerStatsMap, setContainerStatsMap] = useState<Record<string, RemoteContainerStats>>({});
	const [directMetrics, setDirectMetrics] = useState<HostMetricsSnapshot | null>(null);
	const [systemInfo, setSystemInfo] = useState<ServerSystemInfo | null>(null);
	const [updateInfo, setUpdateInfo] = useState<PanelUpdateInfo | null>(null);
	const [cfStatus, setCfStatus] = useState<CloudflareStatusSnapshot | null>(null);
	const [panelHost, setPanelHost] = useState<RemotePanelHostEntry | null>(null);
	const [allDomains, setAllDomains] = useState<RemoteDomainEntry[]>([]);
	const [allPorts, setAllPorts] = useState<RemotePortEntry[]>([]);
	const [images, setImages] = useState<RemoteDockerImage[]>([]);
	const [volumes, setVolumes] = useState<RemoteDockerVolume[]>([]);
	const [busyActionId, setBusyActionId] = useState<string | null>(null);

	// Service Detail modal
	const [selectedService, setSelectedService] = useState<{ service: RemoteService; projectName?: string } | null>(null);

	// Container Logs modal
	const [logsTarget, setLogsTarget] = useState<{ id: string; name: string } | null>(null);
	const [logsLoading, setLogsLoading] = useState(false);
	const [logLines, setLogLines] = useState<Array<{ stream: string; text: string }>>([]);
	const containerLogScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

	const combined = useMemo<CombinedServerItem[]>(() => {
		const list: CombinedServerItem[] = [];
		for (const srv of servers) {
			const target = resolvePanelTarget(srv);
			list.push({
				id: `cloud:${srv.id}`,
				kind: 'cloud',
				name: srv.name,
				subtitle: srv.panelPublicUrl || `${srv.hostIp || srv.lanIp || srv.hostname || 'Remote'}:${srv.panelPort}`,
				directUrl: target.directUrl,
				online: srv.online,
				osVersion: srv.osVersion || srv.telemetry?.osVersion,
				cpuPercent: srv.telemetry?.cpuPercent,
				ramPercent: srv.telemetry?.ramPercent,
				diskPercent: srv.telemetry?.storagePercent,
				containersLabel: srv.telemetry ? `${srv.telemetry.containersRunning}/${srv.telemetry.containersTotal}` : undefined,
				cloudServer: srv,
			});
		}
		for (const loc of localPanelServers) {
			list.push({
				id: `local:${loc.id}`,
				kind: 'local',
				name: loc.name,
				subtitle: loc.url.replace(/^https?:\/\//i, ''),
				directUrl: loc.url,
				online: true,
				localServer: loc,
			});
		}
		return list;
	}, [servers, localPanelServers]);

	const activeServer = useMemo(() => (selectedServerId ? (combined.find((s) => s.id === selectedServerId) ?? null) : null), [combined, selectedServerId]);

	const callPanelApi = useCallback(
		async <T,>(srv: CombinedServerItem, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', apiPath: string, body?: unknown): Promise<T> => {
			// 1. Try direct HTTP/HTTPS to Panel node with automatic Pulse SSO when directUrl is available
			if (srv.directUrl) {
				const base = srv.directUrl.replace(/\/+$/, '');
				try {
					let token = panelTokenCache.get(base);
					const pulseToken = client.getToken();
					if (!token && pulseToken) {
						const ctrl = new AbortController();
						const timer = setTimeout(() => ctrl.abort(), 3500);
						const ssoRes = await fetch(`${base}/api/v1/auth/pulse-sso`, {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({ pulseToken }),
							signal: ctrl.signal,
						});
						clearTimeout(timer);
						if (ssoRes.ok) {
							const data = (await ssoRes.json()) as { token?: string };
							if (data.token) {
								token = data.token;
								panelTokenCache.set(base, token);
							}
						}
					}

					if (token) {
						const ctrl = new AbortController();
						const timer = setTimeout(() => ctrl.abort(), 6000);
						const res = await fetch(`${base}${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`, {
							method,
							headers: {
								Authorization: `Bearer ${token}`,
								...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
							},
							...(body !== undefined ? { body: JSON.stringify(body) } : {}),
							signal: ctrl.signal,
						});
						clearTimeout(timer);
						if (res.status === 401) {
							panelTokenCache.delete(base);
						} else if (res.ok) {
							return (await res.json()) as T;
						}
					}
				} catch {
					// Direct LAN/HTTPS unreachable -> fall back to Pulse Cloud Relay RPC below
				}
			}

			// 2. Fallback: Pulse Cloud Relay RPC proxy (works over 4G/5G without exposing :4060!)
			if (srv.cloudServer && user) {
				return client.panelRpc<T>(srv.cloudServer.id, method, apiPath, body !== undefined ? { body } : undefined);
			}

			throw new Error('Kan Xernerx Panel niet bereiken (niet op lokaal netwerk of niet aangemeld bij Pulse Cloud).');
		},
		[client, user]
	);

	const loadServerDetails = useCallback(
		async (srv: CombinedServerItem) => {
			setDetailLoading(true);
			setDetailError(null);
			try {
				const [projRes, contRes, metricsRes, sysRes, updateRes, domainsRes, cfRes, imgRes, volRes] = await Promise.all([
					callPanelApi<{ projects?: RemoteProject[]; services?: RemoteService[] }>(srv, 'GET', '/api/v1/projects').catch(() => null),
					callPanelApi<{ containers?: RemoteContainer[] }>(srv, 'GET', '/api/v1/containers?all=true').catch(() => null),
					callPanelApi<{ metrics?: HostMetricsSnapshot }>(srv, 'GET', '/api/v1/system/metrics').catch(() => null),
					callPanelApi<ServerSystemInfo>(srv, 'GET', '/api/v1/system/info').catch(() => null),
					callPanelApi<{ update?: PanelUpdateInfo }>(srv, 'GET', '/api/v1/system/update').catch(() => null),
					callPanelApi<{ panelHost?: RemotePanelHostEntry | null; domains?: RemoteDomainEntry[]; ports?: RemotePortEntry[] }>(srv, 'GET', '/api/v1/cloudflare/domains').catch(() => null),
					callPanelApi<{ status?: CloudflareStatusSnapshot }>(srv, 'GET', '/api/v1/cloudflare/status').catch(() => null),
					callPanelApi<{ images?: RemoteDockerImage[] }>(srv, 'GET', '/api/v1/images').catch(() => null),
					callPanelApi<{ volumes?: RemoteDockerVolume[] }>(srv, 'GET', '/api/v1/volumes').catch(() => null),
				]);

				if (!projRes && !contRes && !sysRes) {
					throw new Error('Server offline of niet bereikbaar. Controleer de verbinding of open direct in de browser.');
				}

				setProjects(projRes?.projects ?? []);
				setServices(projRes?.services ?? []);
				setContainers(contRes?.containers ?? []);
				setDirectMetrics(metricsRes?.metrics ?? null);
				setSystemInfo(sysRes ?? null);
				setUpdateInfo(updateRes?.update ?? null);
				setPanelHost(domainsRes?.panelHost ?? null);
				setAllDomains(domainsRes?.domains ?? []);
				setAllPorts(domainsRes?.ports ?? []);
				setCfStatus(cfRes?.status ?? null);
				setImages(imgRes?.images ?? []);
				setVolumes(volRes?.volumes ?? []);
			} catch (err) {
				setDetailError(err instanceof Error ? err.message : 'Laden mislukt');
			} finally {
				setDetailLoading(false);
			}
		},
		[callPanelApi]
	);

	useEffect(() => {
		if (!activeServer) {
			setProjects([]);
			setServices([]);
			setContainers([]);
			setContainerStatsMap({});
			setDirectMetrics(null);
			setSystemInfo(null);
			setUpdateInfo(null);
			setCfStatus(null);
			setPanelHost(null);
			setAllDomains([]);
			setAllPorts([]);
			setImages([]);
			setVolumes([]);
			setDetailError(null);
			setSearchQuery('');
			setDetailTab('projects');
			return;
		}
		void loadServerDetails(activeServer);
	}, [activeServer?.id, loadServerDetails]);

	const handleCheckUpdate = useCallback(async () => {
		if (!activeServer) return;
		const res = await callPanelApi<{ update?: PanelUpdateInfo }>(activeServer, 'GET', '/api/v1/system/update?check=1');
		if (res.update) {
			setUpdateInfo(res.update);
			showToast('ok', res.update.updateAvailable ? `${res.update.behindCount || 1} update(s) beschikbaar` : 'Xernerx Panel is up-to-date');
		}
	}, [activeServer, callPanelApi, showToast]);

	const handleServiceAction = async (srv: CombinedServerItem, svc: RemoteService, action: 'deploy' | 'start' | 'stop' | 'restart') => {
		setBusyActionId(`${svc.id}:${action}`);
		try {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
			if (action === 'deploy') {
				await callPanelApi(srv, 'POST', `/api/v1/services/${svc.id}/deploy`, {});
				showToast('ok', `Deploy gestart voor ${svc.name}`);
			} else {
				await callPanelApi(srv, 'POST', `/api/v1/services/${svc.id}/action`, { action });
				showToast('ok', `${svc.name}: ${action} uitgevoerd`);
			}
			await loadServerDetails(srv);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Actie mislukt');
		} finally {
			setBusyActionId(null);
		}
	};

	const handleContainerAction = async (srv: CombinedServerItem, container: RemoteContainer, action: 'start' | 'stop' | 'restart') => {
		setBusyActionId(`${container.id}:${action}`);
		try {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
			await callPanelApi(srv, 'POST', `/api/v1/containers/${container.id}/${action}`, {});
			showToast('ok', `${container.name}: ${action} uitgevoerd`);
			await loadServerDetails(srv);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Container actie mislukt');
		} finally {
			setBusyActionId(null);
		}
	};

	const handleFetchContainerStats = async (srv: CombinedServerItem, container: RemoteContainer) => {
		setBusyActionId(`${container.id}:stats`);
		try {
			const res = await callPanelApi<{ stats?: RemoteContainerStats }>(srv, 'GET', `/api/v1/containers/${container.id}/stats`);
			if (res.stats) {
				setContainerStatsMap((prev) => ({ ...prev, [container.id]: res.stats! }));
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Kon stats niet ophalen');
		} finally {
			setBusyActionId(null);
		}
	};

	const handleOpenLogs = async (srv: CombinedServerItem, container: { id: string; name: string }) => {
		setLogsTarget(container);
		setLogsLoading(true);
		setLogLines([]);
		try {
			const res = await callPanelApi<{ logs?: Array<{ stream?: string; line?: string; text?: string }> }>(srv, 'GET', `/api/v1/containers/${container.id}/logs?tail=160`);
			setLogLines(
				(res.logs ?? []).map((l) => ({
					stream: l.stream || 'stdout',
					text: l.line ?? l.text ?? '',
				}))
			);
		} catch (err) {
			setLogLines([{ stream: 'stderr', text: err instanceof Error ? err.message : 'Kon logs niet ophalen' }]);
		} finally {
			setLogsLoading(false);
		}
	};

	const handleAddLocal = async () => {
		if (!newUrl.trim()) return;
		setAddingServer(true);
		try {
			const created = await addLocalPanelServer({ name: newName.trim(), url: newUrl.trim() });
			setNewName('');
			setNewUrl('');
			setShowAddModal(false);
			setSelectedServerId(`local:${created.id}`);
			showToast('ok', `${created.name} toegevoegd`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Toevoegen mislukt');
		} finally {
			setAddingServer(false);
		}
	};

	const requestDeleteServer = (item: CombinedServerItem) => {
		setConfirmModal({
			title: 'Server verwijderen',
			message: `Weet je zeker dat je "${item.name}" wilt verwijderen?`,
			confirmLabel: t('common.delete'),
			danger: true,
			onConfirm: async () => {
				setConfirmModal(null);
				try {
					if (item.kind === 'local' && item.localServer) {
						await deleteLocalPanelServer(item.localServer.id);
					} else if (item.cloudServer) {
						await deleteCloudServer(item.cloudServer.id);
					}
					if (selectedServerId === item.id) setSelectedServerId(null);
					showToast('ok', `"${item.name}" verwijderd`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Verwijderen mislukt');
				}
			},
		});
	};

	const domainsByServiceId = useMemo(() => {
		const map = new Map<string, RemoteDomainEntry[]>();
		for (const d of allDomains) {
			const arr = map.get(d.serviceId) ?? [];
			arr.push(d);
			map.set(d.serviceId, arr);
		}
		return map;
	}, [allDomains]);

	// VIEW 2: Inside a selected Xernerx Panel server
	if (activeServer) {
		const cpuVal = directMetrics?.current.cpuPercent ?? activeServer.cpuPercent ?? 0;
		const ramVal = directMetrics?.current.memPercent ?? activeServer.ramPercent ?? 0;
		const diskVal = directMetrics?.current.diskPercent ?? activeServer.diskPercent ?? 0;
		const runningContainers = containers.filter((c) => c.state === 'running').length;

		const q = searchQuery.trim().toLowerCase();
		const filteredProjects = projects.filter((proj) => {
			if (!q) return true;
			if (proj.name.toLowerCase().includes(q) || proj.slug.toLowerCase().includes(q)) return true;
			return services.some((s) => s.projectId === proj.id && (s.name.toLowerCase().includes(q) || (s.image || '').toLowerCase().includes(q)));
		});

		const filteredContainers = containers.filter((c) => {
			if (containerFilter === 'running' && c.state !== 'running') return false;
			if (containerFilter === 'stopped' && c.state === 'running') return false;
			if (!q) return true;
			return c.name.toLowerCase().includes(q) || c.image.toLowerCase().includes(q);
		});

		return (
			<View style={[styles.root, { backgroundColor: palette.background }]}>
				<ScrollView
					style={styles.root}
					contentContainerStyle={styles.content}
					refreshControl={<RefreshControl refreshing={detailLoading} onRefresh={() => void loadServerDetails(activeServer)} tintColor={palette.accent} />}
				>
					{/* Back & Quick Actions Header */}
					<View style={styles.detailHeader}>
						<Pressable
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setSelectedServerId(null);
							}}
							style={[styles.backBtn, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
						>
							<ArrowLeft size={13} color={palette.text} strokeWidth={2.2} />
							<Text style={[styles.backBtnText, { color: palette.text }]}>Servers</Text>
						</Pressable>

						<View style={styles.detailHeaderRight}>
							{updateInfo?.updateAvailable && (
								<Pressable
									onPress={() => setDetailTab('system')}
									style={[styles.openExtBtn, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.accent, borderColor: palette.accent }]}
								>
									<ArrowUpCircle size={13} color={palette.accentContrast} strokeWidth={2.2} />
									<Text style={[styles.openExtText, { color: palette.accentContrast }]}>Update</Text>
								</Pressable>
							)}
							{activeServer.directUrl && (
								<Pressable
									onPress={() => void Linking.openURL(activeServer.directUrl!).catch(() => {})}
									style={[styles.openExtBtn, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}
								>
									<Text style={[styles.openExtText, { color: palette.accentReadable }]}>Panel</Text>
									<ExternalLink size={12} color={palette.accentReadable} strokeWidth={2.2} />
								</Pressable>
							)}
						</View>
					</View>

					{/* Hero Telemetry Card */}
					<View style={[styles.detailIdentityCard, { backgroundColor: palette.cardSurface, borderColor: palette.accentBorder }]}>
						<View style={styles.serverTitleRow}>
							<View style={[styles.statusDot, { backgroundColor: activeServer.online || directMetrics || systemInfo ? palette.accentGreen : palette.textMuted }]} />
							<Text numberOfLines={1} style={[styles.detailTitle, { color: palette.text }]}>
								{activeServer.name}
							</Text>
							{systemInfo?.version && (
								<View style={[styles.verPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.verPillText, { color: palette.textMuted, fontFamily: FONTS.mono }]}>v{systemInfo.version}</Text>
								</View>
							)}
						</View>
						<Text numberOfLines={1} style={[styles.serverSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
							{activeServer.subtitle}
							{activeServer.osVersion ? ` • ${activeServer.osVersion}` : ''}
						</Text>

						{/* Visual Progress Telemetry Bars */}
						<View style={styles.metricsGrid}>
							<MetricBar label="CPU" valueText={`${cpuVal.toFixed(0)}%`} percent={cpuVal} color="#f97316" />
							<MetricBar
								label="RAM"
								valueText={directMetrics ? `${formatCompactGb(directMetrics.current.memUsedBytes)}/${formatCompactGb(directMetrics.current.memTotalBytes)}` : `${ramVal.toFixed(0)}%`}
								percent={ramVal}
								color="#3b82f6"
							/>
							<MetricBar label="DISK" valueText={`${diskVal.toFixed(0)}%`} percent={diskVal} color={diskVal >= 85 ? palette.accentRed : palette.accentGreen} />
						</View>

						{/* Compact Host Status Chips */}
						<View style={styles.chipStrip}>
							<View style={[styles.infoChip, { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Clock size={11} color={palette.textMuted} strokeWidth={2} />
								<Text style={[styles.infoChipText, { color: palette.textMuted, fontFamily: FONTS.mono }]}>{formatUptime(systemInfo?.host?.uptimeSeconds)}</Text>
							</View>
							<View style={[styles.infoChip, { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Box size={11} color={palette.accentReadable} strokeWidth={2} />
								<Text style={[styles.infoChipText, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>
									{runningContainers}/{containers.length}
								</Text>
							</View>
							{directMetrics?.current && (directMetrics.current.netRxBytesPerSec || directMetrics.current.netTxBytesPerSec) ? (
								<View style={[styles.infoChip, { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Activity size={11} color={palette.textMuted} strokeWidth={2} />
									<Text style={[styles.infoChipText, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
										{formatRateCompact(directMetrics.current.netRxBytesPerSec)} / {formatRateCompact(directMetrics.current.netTxBytesPerSec)}
									</Text>
								</View>
							) : null}
							{systemInfo?.docker && (
								<View style={[styles.infoChip, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<View style={[styles.miniDot, { backgroundColor: systemInfo.docker.connected ? palette.accentGreen : palette.accentRed }]} />
									<Text style={[styles.infoChipText, { color: systemInfo.docker.connected ? palette.accentGreen : palette.accentRed }]}>Docker</Text>
								</View>
							)}
						</View>
					</View>

					{/* 4 Sub-tabs: Projects | Containers | Domains | System */}
					<View style={[styles.switchRow, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
						{(
							[
								['projects', `Projects (${projects.length})`],
								['containers', `Containers (${containers.length})`],
								['domains', `Domains`],
								['system', `System`],
							] as const
						).map(([id, label]) => {
							const active = detailTab === id;
							return (
								<Pressable
									key={id}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setDetailTab(id);
									}}
									style={[styles.switchBtn, active && { backgroundColor: palette.accent }]}
								>
									<Text numberOfLines={1} style={[styles.switchText, { color: active ? palette.accentContrast : palette.textMuted }]}>
										{label}
									</Text>
								</Pressable>
							);
						})}
					</View>

					{detailLoading && projects.length === 0 && containers.length === 0 && !systemInfo ? (
						<View style={styles.centerBlock}>
							<ActivityIndicator color={palette.accent} />
							<Text style={[styles.emptySub, { color: palette.textMuted, marginTop: 10 }]}>Verbinden met Xernerx Panel...</Text>
						</View>
					) : detailError ? (
						<View style={[styles.errorCard, { backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed }]}>
							<Text style={[styles.errorCardText, { color: palette.accentRed }]}>{detailError}</Text>
							<View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
								<Pressable onPress={() => void loadServerDetails(activeServer)} style={[styles.smallBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.smallBtnText, { color: palette.text }]}>Opnieuw</Text>
								</Pressable>
								{activeServer.directUrl && (
									<Pressable
										onPress={() => void Linking.openURL(activeServer.directUrl!).catch(() => {})}
										style={[styles.smallBtn, { backgroundColor: palette.accent, borderColor: palette.accent, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
									>
										<Text style={[styles.smallBtnText, { color: palette.accentContrast }]}>Open in Browser</Text>
										<ExternalLink size={12} color={palette.accentContrast} strokeWidth={2.2} />
									</Pressable>
								)}
							</View>
						</View>
					) : detailTab === 'projects' ? (
						<View>
							{projects.length > 1 && (
								<TextInput
									value={searchQuery}
									onChangeText={setSearchQuery}
									placeholder="Zoek project of service..."
									placeholderTextColor={palette.textMuted}
									style={[styles.searchInput, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle, color: palette.text }]}
								/>
							)}

							{filteredProjects.length === 0 ? (
								<View style={styles.centerBlock}>
									<Text style={[styles.emptyTitle, { color: palette.text }]}>Geen projecten</Text>
									<Text style={[styles.emptySub, { color: palette.textMuted }]}>Maak een nieuw project aan via Xernerx Panel om services te deployen.</Text>
								</View>
							) : (
								filteredProjects.map((proj) => {
									const projServices = services.filter((s) => {
										if (s.projectId !== proj.id) return false;
										if (!q || proj.name.toLowerCase().includes(q)) return true;
										return s.name.toLowerCase().includes(q) || (s.image || '').toLowerCase().includes(q);
									});
									return (
										<View key={proj.id} style={[styles.sectionCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
											<View style={styles.projectHeader}>
												<Text style={[styles.projectName, { color: palette.text }]}>{proj.name}</Text>
												<Text style={[styles.projectCount, { color: palette.textMuted }]}>{projServices.length} services</Text>
											</View>
											{proj.description ? <Text style={[styles.projectDesc, { color: palette.textMuted }]}>{proj.description}</Text> : null}

											{projServices.length === 0 ? (
												<Text style={[styles.emptyInline, { color: palette.textMuted }]}>Nog geen services in dit project.</Text>
											) : (
												projServices.map((svc) => {
													const running = svc.lastDeploymentStatus === 'running';
													const svcDomains = domainsByServiceId.get(svc.id) ?? [];
													return (
														<Pressable
															key={svc.id}
															onPress={() => {
																void Haptics.selectionAsync().catch(() => {});
																setSelectedService({ service: svc, projectName: proj.name });
															}}
															style={({ pressed }) => [
																styles.serviceRow,
																{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
																pressed && { opacity: 0.85 },
															]}
														>
															<View style={styles.serviceTop}>
																<View style={styles.serverTitleRow}>
																	<View style={[styles.statusDot, { backgroundColor: running ? palette.accentGreen : palette.textMuted }]} />
																	<Text numberOfLines={1} style={[styles.serviceName, { color: palette.text }]}>
																		{svc.name}
																	</Text>
																</View>
																<View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
																	<Text style={[styles.kindTag, { color: palette.accentReadable }]}>{svc.kind.toUpperCase()}</Text>
																	<ChevronRight size={13} color={palette.accentReadable} strokeWidth={2.2} />
																</View>
															</View>
															<Text numberOfLines={1} style={[styles.serviceMeta, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
																{svc.image || svc.repoUrl || svc.slug}
																{svc.branch ? ` (${svc.branch})` : ''}
															</Text>

															{/* Quick Domain Chips right on the Service card */}
															{svcDomains.length > 0 && (
																<View style={styles.domainChipsRow}>
																	{svcDomains.slice(0, 2).map((d) => {
																		const isDns = d.mode === 'dns';
																		const targetPort = isDns ? d.hostPort || d.containerPort : d.containerPort;
																		const href = isDns ? undefined : `https://${d.hostname}${d.pathPrefix || ''}`;
																		return (
																			<Pressable
																				key={d.id}
																				onPress={(e) => {
																					e.stopPropagation();
																					if (href) void Linking.openURL(href).catch(() => {});
																					else void Share.share({ message: `${d.hostname}:${targetPort}` }).catch(() => {});
																				}}
																				style={[
																					styles.domainChip,
																					{
																						flexDirection: 'row',
																						alignItems: 'center',
																						gap: 4,
																						backgroundColor: palette.accentSoft,
																						borderColor: palette.accentBorder,
																					},
																				]}
																			>
																				<Text numberOfLines={1} style={[styles.domainChipText, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>
																					{d.hostname}
																					{isDns ? `:${targetPort}` : ''}
																				</Text>
																				{!isDns && <ExternalLink size={10} color={palette.accentReadable} strokeWidth={2.2} />}
																			</Pressable>
																		);
																	})}
																</View>
															)}

															<View style={styles.actionChipRow}>
																<Pressable
																	disabled={busyActionId !== null}
																	onPress={(e) => {
																		e.stopPropagation();
																		void handleServiceAction(activeServer, svc, 'deploy');
																	}}
																	style={[styles.smallBtn, { backgroundColor: palette.accent, borderColor: palette.accent }]}
																>
																	<Text style={[styles.smallBtnText, { color: palette.accentContrast }]}>
																		{busyActionId === `${svc.id}:deploy` ? '...' : 'Deploy'}
																	</Text>
																</Pressable>
																<Pressable
																	disabled={busyActionId !== null}
																	onPress={(e) => {
																		e.stopPropagation();
																		void handleServiceAction(activeServer, svc, 'restart');
																	}}
																	style={[styles.smallBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
																>
																	<Text style={[styles.smallBtnText, { color: palette.text }]}>Restart</Text>
																</Pressable>
																<Pressable
																	disabled={busyActionId !== null}
																	onPress={(e) => {
																		e.stopPropagation();
																		void handleServiceAction(activeServer, svc, running ? 'stop' : 'start');
																	}}
																	style={[
																		styles.smallBtn,
																		{
																			backgroundColor: running ? palette.accentRedSoft : palette.accentGreenSoft,
																			borderColor: running ? palette.accentRed : palette.accentGreen,
																		},
																	]}
																>
																	<Text style={[styles.smallBtnText, { color: running ? palette.accentRed : palette.accentGreen }]}>
																		{running ? 'Stop' : 'Start'}
																	</Text>
																</Pressable>
																<Pressable
																	onPress={(e) => {
																		e.stopPropagation();
																		setSelectedService({ service: svc, projectName: proj.name });
																	}}
																	style={[styles.smallBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
																>
																	<Text style={[styles.smallBtnText, { color: palette.textMuted }]}>Logs / Env</Text>
																</Pressable>
															</View>
														</Pressable>
													);
												})
											)}
										</View>
									);
								})
							)}
						</View>
					) : detailTab === 'containers' ? (
						<View>
							{/* Filter & Search Bar */}
							<View style={styles.filterRow}>
								{(
									[
										['all', `All (${containers.length})`],
										['running', `Running (${runningContainers})`],
										['stopped', `Stopped (${containers.length - runningContainers})`],
									] as const
								).map(([id, label]) => {
									const active = containerFilter === id;
									return (
										<Pressable
											key={id}
											onPress={() => setContainerFilter(id)}
											style={[
												styles.filterPill,
												{
													backgroundColor: active ? palette.accentSoft : palette.cardSurface,
													borderColor: active ? palette.accentBorder : palette.borderSubtle,
												},
											]}
										>
											<Text style={[styles.filterPillText, { color: active ? palette.accentReadable : palette.textMuted }]}>{label}</Text>
										</Pressable>
									);
								})}
							</View>
							{containers.length > 3 && (
								<TextInput
									value={searchQuery}
									onChangeText={setSearchQuery}
									placeholder="Filter containers..."
									placeholderTextColor={palette.textMuted}
									style={[styles.searchInput, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle, color: palette.text }]}
								/>
							)}

							{filteredContainers.length === 0 ? (
								<View style={styles.centerBlock}>
									<Text style={[styles.emptyTitle, { color: palette.text }]}>Geen containers</Text>
									<Text style={[styles.emptySub, { color: palette.textMuted }]}>Geen Docker containers voor dit filter.</Text>
								</View>
							) : (
								filteredContainers.map((c) => {
									const isRunning = c.state === 'running';
									const stats = containerStatsMap[c.id];
									return (
										<View key={c.id} style={[styles.sectionCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
											<View style={styles.serviceTop}>
												<View style={styles.serverTitleRow}>
													<View style={[styles.statusDot, { backgroundColor: isRunning ? palette.accentGreen : palette.textMuted }]} />
													<Text numberOfLines={1} style={[styles.serviceName, { color: palette.text }]}>
														{c.name}
													</Text>
												</View>
												<Text style={[styles.kindTag, { color: isRunning ? palette.accentGreen : palette.textMuted }]}>{c.state.toUpperCase()}</Text>
											</View>
											<Text numberOfLines={1} style={[styles.serviceMeta, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
												{c.image} • {c.status}
											</Text>

											{stats && (
												<View style={[styles.statsInline, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
													<Text style={[styles.statsInlineText, { color: '#f97316', fontFamily: FONTS.mono }]}>CPU {(stats.cpuPercent ?? 0).toFixed(1)}%</Text>
													<Text style={[styles.statsInlineText, { color: '#3b82f6', fontFamily: FONTS.mono }]}>
														RAM {formatBytesCompact(stats.memoryUsageBytes)} ({(stats.memoryPercent ?? 0).toFixed(1)}%)
													</Text>
												</View>
											)}

											<View style={styles.actionChipRow}>
												<Pressable
													disabled={busyActionId !== null}
													onPress={() => void handleContainerAction(activeServer, c, isRunning ? 'stop' : 'start')}
													style={[
														styles.smallBtn,
														{
															backgroundColor: isRunning ? palette.accentRedSoft : palette.accentGreenSoft,
															borderColor: isRunning ? palette.accentRed : palette.accentGreen,
														},
													]}
												>
													<Text style={[styles.smallBtnText, { color: isRunning ? palette.accentRed : palette.accentGreen }]}>{isRunning ? 'Stop' : 'Start'}</Text>
												</Pressable>
												<Pressable
													disabled={busyActionId !== null}
													onPress={() => void handleContainerAction(activeServer, c, 'restart')}
													style={[styles.smallBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
												>
													<Text style={[styles.smallBtnText, { color: palette.text }]}>Restart</Text>
												</Pressable>
												<Pressable
													onPress={() => void handleOpenLogs(activeServer, c)}
													style={[styles.smallBtn, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}
												>
													<Text style={[styles.smallBtnText, { color: palette.accentReadable }]}>Logs</Text>
												</Pressable>
												{isRunning && (
													<Pressable
														disabled={busyActionId !== null}
														onPress={() => void handleFetchContainerStats(activeServer, c)}
														style={[styles.smallBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
													>
														<Text style={[styles.smallBtnText, { color: palette.textMuted }]}>{busyActionId === `${c.id}:stats` ? '...' : 'Stats'}</Text>
													</Pressable>
												)}
											</View>
										</View>
									);
								})
							)}
						</View>
					) : detailTab === 'domains' ? (
						<ServerDomainsTab panelHost={panelHost} domains={allDomains} ports={allPorts} showToast={showToast} />
					) : (
						<ServerSystemTab
							server={activeServer}
							systemInfo={systemInfo}
							updateInfo={updateInfo}
							cfStatus={cfStatus}
							images={images}
							volumes={volumes}
							callPanelApi={callPanelApi}
							onRefreshAll={() => loadServerDetails(activeServer)}
							onCheckUpdate={handleCheckUpdate}
							showToast={showToast}
						/>
					)}
				</ScrollView>

				{/* Service Detail Sheet */}
				<ServiceDetailModal
					visible={Boolean(selectedService)}
					server={activeServer}
					service={selectedService?.service ?? null}
					projectName={selectedService?.projectName}
					domains={selectedService ? (domainsByServiceId.get(selectedService.service.id) ?? []) : []}
					containers={containers}
					busyActionId={busyActionId}
					callPanelApi={callPanelApi}
					onServiceAction={handleServiceAction}
					showToast={showToast}
					onClose={() => setSelectedService(null)}
				/>

				{/* Container Logs Modal */}
				<Modal visible={Boolean(logsTarget)} transparent animationType="slide" onRequestClose={() => setLogsTarget(null)}>
					<View style={styles.modalBackdrop}>
						<View style={[styles.logsCard, { backgroundColor: '#0b0b10', borderColor: palette.borderStrong }]}>
							<View style={styles.logsHeader}>
								<Text numberOfLines={1} style={[styles.logsTitle, { color: '#ffffff' }]}>
									Logs — {logsTarget?.name}
								</Text>
								<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
									{logsTarget && (
										<Pressable onPress={() => void handleOpenLogs(activeServer, logsTarget)} style={[styles.logHeaderChip, { borderColor: 'rgba(255,255,255,0.16)' }]}>
											<RefreshCw size={12} color="#e4e4e7" strokeWidth={2} />
										</Pressable>
									)}
									{logLines.length > 0 && (
										<Pressable
											onPress={() => {
												const text = logLines.map((l) => l.text).join('\n');
												void Share.share({ message: text, title: `${logsTarget?.name} logs` }).catch(() => {});
											}}
											style={[styles.logHeaderChip, { borderColor: 'rgba(255,255,255,0.16)' }]}
										>
											<Share2 size={12} color="#e4e4e7" strokeWidth={2} />
										</Pressable>
									)}
									<Pressable onPress={() => setLogsTarget(null)} hitSlop={10} style={styles.logsCloseBtn}>
										<CloseIcon size={13} color="#a1a1aa" />
									</Pressable>
								</View>
							</View>
							{logsLoading ? (
								<View style={styles.centerBlock}>
									<ActivityIndicator color={palette.accent} />
								</View>
							) : (
								<ScrollView ref={containerLogScrollRef} onContentSizeChange={() => containerLogScrollRef.current?.scrollToEnd({ animated: false })} style={styles.logsScroll}>
									{logLines.length === 0 ? (
										<Text style={styles.logEmpty}>Geen logs beschikbaar.</Text>
									) : (
										logLines.map((l, idx) => (
											<Text key={idx} selectable style={[styles.logLine, { color: l.stream === 'stderr' ? '#f87171' : '#e4e4e7', fontFamily: FONTS.mono }]}>
												{l.text}
											</Text>
										))
									)}
								</ScrollView>
							)}
						</View>
					</View>
				</Modal>
			</View>
		);
	}

	// VIEW 1: Server Overview List
	return (
		<View style={[styles.root, { backgroundColor: palette.background }]}>
			<ScrollView style={styles.root} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={palette.accent} />}>
				<View style={styles.toolbar}>
					<Text style={[styles.pageTitle, { color: palette.text }]}>{t('nav.servers')}</Text>
					<Pressable onPress={() => setShowAddModal(true)} style={[styles.newBtn, { backgroundColor: palette.accent }]}>
						<PlusIcon size={13} color={palette.accentContrast} />
						<Text style={[styles.newBtnText, { color: palette.accentContrast }]}>Add Server</Text>
					</Pressable>
				</View>

				{combined.length === 0 ? (
					<View style={styles.emptyState}>
						<View style={styles.emptyIconWrap}>
							<DeviceTypeIcon type="server" size={38} color={palette.accent} />
						</View>
						<Text style={[styles.emptyTitle, { color: palette.text }]}>Geen Xernerx Panel servers gevonden</Text>
						<Text style={[styles.emptySub, { color: palette.textMuted }]}>Voeg een server met Xernerx Panel (:4060) toe via IP/URL of koppel een server aan je Pulse-account.</Text>
						<Pressable onPress={() => setShowAddModal(true)} style={[styles.emptyPrimaryBtn, { backgroundColor: palette.accent }]}>
							<Text style={[styles.emptyPrimaryBtnText, { color: palette.accentContrast }]}>+ Server toevoegen</Text>
						</Pressable>
					</View>
				) : (
					combined.map((item) => (
						<Pressable
							key={item.id}
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setSelectedServerId(item.id);
							}}
							style={({ pressed }) => [
								styles.serverCard,
								{
									backgroundColor: palette.cardSurface,
									borderColor: item.online ? palette.accentBorder : palette.borderSubtle,
								},
								pressed && { opacity: 0.85 },
							]}
						>
							<View style={styles.serverCardHeader}>
								<View style={{ flex: 1 }}>
									<View style={styles.serverTitleRow}>
										<View style={[styles.statusDot, { backgroundColor: item.online ? palette.accentGreen : palette.textMuted }]} />
										<Text numberOfLines={1} style={[styles.serverName, { color: palette.text }]}>
											{item.name}
										</Text>
										{item.containersLabel && (
											<View
												style={[
													styles.verPill,
													{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
												]}
											>
												<Box size={10} color={palette.accentReadable} strokeWidth={2} />
												<Text style={[styles.verPillText, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>{item.containersLabel}</Text>
											</View>
										)}
									</View>
									<Text numberOfLines={1} style={[styles.serverSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
										{item.subtitle}
										{item.osVersion ? ` • ${item.osVersion}` : ''}
									</Text>
								</View>

								<View style={styles.cardHeaderActions}>
									{item.directUrl && (
										<Pressable
											hitSlop={6}
											onPress={(e) => {
												e.stopPropagation();
												void Linking.openURL(item.directUrl!).catch(() => {});
											}}
											style={[styles.iconPillBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
										>
											<ExternalLink size={12} color={palette.textMuted} strokeWidth={2} />
										</Pressable>
									)}
									<Pressable
										hitSlop={6}
										onPress={(e) => {
											e.stopPropagation();
											requestDeleteServer(item);
										}}
										style={[styles.iconPillBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
									>
										<Trash2 size={12} color={palette.textMuted} strokeWidth={2} />
									</Pressable>
								</View>
							</View>

							{/* Visual Telemetry Progress Bars */}
							<View style={styles.metricsGrid}>
								<MetricBar label="CPU" valueText={typeof item.cpuPercent === 'number' ? `${Math.round(item.cpuPercent)}%` : '—'} percent={item.cpuPercent ?? 0} color="#f97316" />
								<MetricBar label="RAM" valueText={typeof item.ramPercent === 'number' ? `${Math.round(item.ramPercent)}%` : '—'} percent={item.ramPercent ?? 0} color="#3b82f6" />
								<MetricBar
									label="DISK"
									valueText={typeof item.diskPercent === 'number' ? `${Math.round(item.diskPercent)}%` : '—'}
									percent={item.diskPercent ?? 0}
									color={(item.diskPercent ?? 0) >= 85 ? palette.accentRed : palette.accentGreen}
								/>
							</View>
						</Pressable>
					))
				)}
			</ScrollView>

			{/* Add Local Panel Server Modal */}
			<Modal visible={showAddModal} transparent animationType="fade" onRequestClose={() => setShowAddModal(false)}>
				<KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
					<Pressable style={StyleSheet.absoluteFill} onPress={() => setShowAddModal(false)} />
					<View style={[styles.modalCard, { backgroundColor: palette.foreground, borderColor: palette.borderStrong }]}>
						<View style={styles.logsHeader}>
							<Text style={[styles.pageTitle, { color: palette.text }]}>Add Panel Server</Text>
							<Pressable onPress={() => setShowAddModal(false)} hitSlop={10}>
								<CloseIcon size={13} color={palette.textMuted} />
							</Pressable>
						</View>
						<Text style={[styles.modalSub, { color: palette.textMuted }]}>Verbind direct met een host met Xernerx Panel (:4060).</Text>

						<Text style={[styles.inputLabel, { color: palette.textMuted }]}>Servernaam</Text>
						<TextInput
							value={newName}
							onChangeText={setNewName}
							placeholder="three-dummi"
							placeholderTextColor={palette.textMuted}
							style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text }]}
						/>

						<Text style={[styles.inputLabel, { color: palette.textMuted }]}>IP-adres of Panel URL</Text>
						<TextInput
							value={newUrl}
							onChangeText={setNewUrl}
							autoCapitalize="none"
							autoCorrect={false}
							placeholder="192.168.1.10:4060 of https://panel.domain.com"
							placeholderTextColor={palette.textMuted}
							style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
						/>

						<View style={styles.modalActions}>
							<Pressable onPress={() => setShowAddModal(false)} style={[styles.modalBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Text style={[styles.modalBtnText, { color: palette.text }]}>{t('common.cancel')}</Text>
							</Pressable>
							<Pressable
								disabled={addingServer || !newUrl.trim()}
								onPress={() => void handleAddLocal()}
								style={[styles.modalBtn, { backgroundColor: palette.accent, borderColor: palette.accent }]}
							>
								<Text style={[styles.modalBtnText, { color: palette.accentContrast }]}>{t('common.save')}</Text>
							</Pressable>
						</View>
					</View>
				</KeyboardAvoidingView>
			</Modal>

			<PulseConfirmModal
				visible={Boolean(confirmModal)}
				title={confirmModal?.title || ''}
				message={confirmModal?.message || ''}
				confirmLabel={confirmModal?.confirmLabel}
				danger={confirmModal?.danger}
				onConfirm={() => {
					void confirmModal?.onConfirm();
				}}
				onCancel={() => setConfirmModal(null)}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	content: { flexGrow: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.xs, paddingBottom: 44 },
	toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
	pageTitle: { fontSize: 18, fontWeight: '800' },
	newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: RADII.control, paddingHorizontal: 13, paddingVertical: 8 },
	newBtnText: { fontSize: 12, fontWeight: '800' },
	emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 56 },
	emptyIconWrap: { marginBottom: 14 },
	emptyTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
	emptySub: { fontSize: 12, marginTop: 6, textAlign: 'center', lineHeight: 18, maxWidth: 300 },
	emptyPrimaryBtn: { marginTop: 18, borderRadius: RADII.control, paddingHorizontal: 18, paddingVertical: 11 },
	emptyPrimaryBtnText: { fontSize: 13, fontWeight: '800' },
	serverCard: { borderRadius: RADII.card, borderWidth: 1, padding: 14, marginBottom: 12 },
	serverCardHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
	serverTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
	statusDot: { width: 8, height: 8, borderRadius: 99 },
	serverName: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
	serverSub: { fontSize: 11, marginTop: 3 },
	verPill: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2 },
	verPillText: { fontSize: 10, fontWeight: '700' },
	cardHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	iconPillBtn: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	iconPillText: { fontSize: 13, fontWeight: '800' },
	metricsGrid: { flexDirection: 'row', gap: 8, marginTop: 12 },
	metricBox: { flex: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 8 },
	metricTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
	metricLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
	metricVal: { fontSize: 10, fontWeight: '800' },
	barTrack: { height: 4, borderRadius: 99, overflow: 'hidden', marginTop: 6 },
	barFill: { height: '100%', borderRadius: 99 },
	chipStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
	infoChip: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4 },
	infoChipText: { fontSize: 10, fontWeight: '700' },
	miniDot: { width: 6, height: 6, borderRadius: 99 },
	detailHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
	detailHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	backBtn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 7 },
	backBtnText: { fontSize: 12, fontWeight: '700' },
	openExtBtn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 7 },
	openExtText: { fontSize: 12, fontWeight: '800' },
	detailIdentityCard: { borderRadius: RADII.card, borderWidth: 1, padding: 14, marginBottom: 12 },
	detailTitle: { fontSize: 17, fontWeight: '800', flexShrink: 1 },
	switchRow: { flexDirection: 'row', borderRadius: RADII.control, borderWidth: 1, padding: 3, marginBottom: 12 },
	switchBtn: { flex: 1, paddingVertical: 8, paddingHorizontal: 4, alignItems: 'center', borderRadius: RADII.row },
	switchText: { fontSize: 11, fontWeight: '700' },
	searchInput: { borderRadius: RADII.control, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, fontSize: 12, marginBottom: 10 },
	filterRow: { flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap' },
	filterPill: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 5 },
	filterPillText: { fontSize: 11, fontWeight: '700' },
	centerBlock: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
	errorCard: { borderRadius: RADII.card, borderWidth: 1, padding: 14 },
	errorCardText: { fontSize: 12, fontWeight: '600', lineHeight: 18 },
	sectionCard: { borderRadius: RADII.card, borderWidth: 1, padding: 14, marginBottom: 12 },
	projectHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
	projectName: { fontSize: 15, fontWeight: '800' },
	projectCount: { fontSize: 11, fontWeight: '700' },
	projectDesc: { fontSize: 12, marginBottom: 10 },
	emptyInline: { fontSize: 12, paddingVertical: 6 },
	serviceRow: { borderRadius: 14, borderWidth: 1, padding: 11, marginTop: 8 },
	serviceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
	serviceName: { fontSize: 13, fontWeight: '800', flex: 1 },
	kindTag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
	serviceMeta: { fontSize: 11, marginTop: 4 },
	domainChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
	domainChip: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4, maxWidth: '100%' },
	domainChipText: { fontSize: 10, fontWeight: '700' },
	statsInline: { flexDirection: 'row', gap: 12, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6, marginTop: 8 },
	statsInlineText: { fontSize: 11, fontWeight: '800' },
	actionChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
	smallBtn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
	smallBtnText: { fontSize: 11, fontWeight: '800' },
	modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'center', padding: 18 },
	modalCard: { borderRadius: RADII.card, borderWidth: 1, padding: 18 },
	modalSub: { fontSize: 12, marginTop: 4, marginBottom: 12 },
	inputLabel: { fontSize: 11, fontWeight: '700', marginBottom: 5, marginTop: 8 },
	input: { borderRadius: RADII.control, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
	modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
	modalBtn: { borderRadius: RADII.control, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10 },
	modalBtnText: { fontSize: 13, fontWeight: '700' },
	logsCard: { height: '80%', borderRadius: RADII.card, borderWidth: 1, overflow: 'hidden' },
	logsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12 },
	logsTitle: { fontSize: 14, fontWeight: '800', flex: 1 },
	logHeaderChip: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4 },
	logsCloseBtn: { padding: 4 },
	logsScroll: { flex: 1, paddingHorizontal: 12, paddingBottom: 12 },
	logLine: { fontSize: 11, lineHeight: 16, marginBottom: 2 },
	logEmpty: { color: '#71717a', fontSize: 12, padding: 12 },
});
