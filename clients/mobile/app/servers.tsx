/** @format */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { resolvePanelTarget, type PanelServer } from '@xernerx/pulse-shared';
import { CloseIcon, DeviceTypeIcon, PlusIcon } from '../src/components/PulseIcons';
import { usePulseSidebar } from '../src/components/PulseSidebar';
import { PulseConfirmModal } from '../src/components/PulseUi';
import { usePulseI18n } from '../src/i18n';
import { usePulseSession, type LocalPanelServer } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

interface CombinedServerItem {
	id: string;
	kind: 'cloud' | 'local';
	name: string;
	subtitle: string;
	directUrl?: string;
	online: boolean;
	osVersion?: string;
	cpuPercent?: number;
	ramPercent?: number;
	diskPercent?: number;
	containersLabel?: string;
	cloudServer?: PanelServer;
	localServer?: LocalPanelServer;
}

interface RemoteProject {
	id: string;
	name: string;
	slug: string;
	description?: string;
	servicesCount?: number;
	runningServicesCount?: number;
}

interface RemoteService {
	id: string;
	projectId: string;
	name: string;
	slug: string;
	kind: 'git' | 'image';
	image?: string;
	repoUrl?: string;
	branch?: string;
	lastDeploymentStatus?: string;
	envCount?: number;
}

interface RemoteContainer {
	id: string;
	shortId: string;
	name: string;
	image: string;
	state: string;
	status: string;
}

interface HostMetricsSnapshot {
	cores: number;
	current: {
		cpuPercent: number;
		memPercent: number;
		memUsedBytes: number;
		memTotalBytes: number;
		diskPercent: number;
		diskUsedBytes: number;
		diskTotalBytes: number;
	};
}

const panelTokenCache = new Map<string, string>();

function formatCompactGb(bytes?: number): string {
	if (!bytes || bytes <= 0) return '0G';
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}G`;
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
	const [detailTab, setDetailTab] = useState<'projects' | 'containers'>('projects');
	const [detailLoading, setDetailLoading] = useState(false);
	const [detailError, setDetailError] = useState<string | null>(null);
	const [projects, setProjects] = useState<RemoteProject[]>([]);
	const [services, setServices] = useState<RemoteService[]>([]);
	const [containers, setContainers] = useState<RemoteContainer[]>([]);
	const [directMetrics, setDirectMetrics] = useState<HostMetricsSnapshot | null>(null);
	const [busyActionId, setBusyActionId] = useState<string | null>(null);

	// Container logs modal
	const [logsTarget, setLogsTarget] = useState<{ id: string; name: string } | null>(null);
	const [logsLoading, setLogsLoading] = useState(false);
	const [logLines, setLogLines] = useState<Array<{ stream: string; text: string }>>([]);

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
						const timer = setTimeout(() => ctrl.abort(), 5000);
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
				const [projRes, contRes, metricsRes] = await Promise.all([
					callPanelApi<{ projects?: RemoteProject[]; services?: RemoteService[] }>(srv, 'GET', '/api/v1/projects').catch(() => null),
					callPanelApi<{ containers?: RemoteContainer[] }>(srv, 'GET', '/api/v1/containers?all=true').catch(() => null),
					callPanelApi<{ metrics?: HostMetricsSnapshot }>(srv, 'GET', '/api/v1/system/metrics').catch(() => null),
				]);
				if (!projRes && !contRes) {
					throw new Error('Server offline of niet bereikbaar. Controleer de verbinding of open direct in de browser.');
				}
				setProjects(projRes?.projects ?? []);
				setServices(projRes?.services ?? []);
				setContainers(contRes?.containers ?? []);
				setDirectMetrics(metricsRes?.metrics ?? null);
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
			setDirectMetrics(null);
			setDetailError(null);
			return;
		}
		void loadServerDetails(activeServer);
	}, [activeServer?.id, loadServerDetails]);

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

	const handleOpenLogs = async (srv: CombinedServerItem, container: RemoteContainer) => {
		setLogsTarget({ id: container.id, name: container.name });
		setLogsLoading(true);
		setLogLines([]);
		try {
			const res = await callPanelApi<{ logs?: Array<{ stream?: string; line?: string; text?: string }> }>(srv, 'GET', `/api/v1/containers/${container.id}/logs?tail=120`);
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

	// VIEW 2: Inside a selected Xernerx Panel server
	if (activeServer) {
		const cpuVal = directMetrics?.current.cpuPercent ?? activeServer.cpuPercent ?? 0;
		const ramVal = directMetrics?.current.memPercent ?? activeServer.ramPercent ?? 0;
		const diskVal = directMetrics?.current.diskPercent ?? activeServer.diskPercent ?? 0;

		return (
			<View style={[styles.root, { backgroundColor: palette.background }]}>
				<ScrollView
					style={styles.root}
					contentContainerStyle={styles.content}
					refreshControl={<RefreshControl refreshing={detailLoading} onRefresh={() => void loadServerDetails(activeServer)} tintColor={palette.accent} />}
				>
					{/* Back & Server Header */}
					<View style={styles.detailHeader}>
						<Pressable
							onPress={() => {
								void Haptics.selectionAsync().catch(() => {});
								setSelectedServerId(null);
							}}
							style={[styles.backBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
						>
							<Text style={[styles.backBtnText, { color: palette.text }]}>← Servers</Text>
						</Pressable>

						<View style={styles.detailHeaderRight}>
							{activeServer.directUrl && (
								<Pressable
									onPress={() => void Linking.openURL(activeServer.directUrl!).catch(() => {})}
									style={[styles.openExtBtn, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}
								>
									<Text style={[styles.openExtText, { color: palette.accentReadable }]}>Panel ↗</Text>
								</Pressable>
							)}
						</View>
					</View>

					<View style={[styles.detailIdentityCard, { backgroundColor: palette.cardSurface, borderColor: palette.accentBorder }]}>
						<View style={styles.serverTitleRow}>
							<View style={[styles.statusDot, { backgroundColor: activeServer.online || directMetrics ? palette.accentGreen : palette.textMuted }]} />
							<Text numberOfLines={1} style={[styles.detailTitle, { color: palette.text }]}>
								{activeServer.name}
							</Text>
						</View>
						<Text numberOfLines={1} style={[styles.serverSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
							{activeServer.subtitle}
							{activeServer.osVersion ? ` • ${activeServer.osVersion}` : ''}
						</Text>

						{/* Live Host Telemetry */}
						<View style={styles.metricsGrid}>
							<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Text style={[styles.metricLabel, { color: palette.textMuted }]}>CPU</Text>
								<Text style={[styles.metricVal, { color: '#f97316', fontFamily: FONTS.mono }]}>{cpuVal.toFixed(1)}%</Text>
							</View>
							<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Text style={[styles.metricLabel, { color: palette.textMuted }]}>RAM</Text>
								<Text style={[styles.metricVal, { color: '#3b82f6', fontFamily: FONTS.mono }]}>
									{ramVal.toFixed(0)}%{directMetrics ? ` (${formatCompactGb(directMetrics.current.memUsedBytes)})` : ''}
								</Text>
							</View>
							<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Text style={[styles.metricLabel, { color: palette.textMuted }]}>DISK</Text>
								<Text style={[styles.metricVal, { color: diskVal >= 85 ? palette.accentRed : palette.accentGreen, fontFamily: FONTS.mono }]}>{diskVal.toFixed(0)}%</Text>
							</View>
						</View>
					</View>

					{/* Sub-tabs: Projects | Containers */}
					<View style={[styles.switchRow, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
						<Pressable onPress={() => setDetailTab('projects')} style={[styles.switchBtn, detailTab === 'projects' && { backgroundColor: palette.accent }]}>
							<Text style={[styles.switchText, { color: detailTab === 'projects' ? palette.accentContrast : palette.textMuted }]}>Projects ({projects.length})</Text>
						</Pressable>
						<Pressable onPress={() => setDetailTab('containers')} style={[styles.switchBtn, detailTab === 'containers' && { backgroundColor: palette.accent }]}>
							<Text style={[styles.switchText, { color: detailTab === 'containers' ? palette.accentContrast : palette.textMuted }]}>Containers ({containers.length})</Text>
						</Pressable>
					</View>

					{detailLoading && projects.length === 0 && containers.length === 0 ? (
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
										style={[styles.smallBtn, { backgroundColor: palette.accent, borderColor: palette.accent }]}
									>
										<Text style={[styles.smallBtnText, { color: palette.accentContrast }]}>Open in Browser ↗</Text>
									</Pressable>
								)}
							</View>
						</View>
					) : detailTab === 'projects' ? (
						projects.length === 0 ? (
							<View style={styles.centerBlock}>
								<Text style={[styles.emptyTitle, { color: palette.text }]}>Geen projecten</Text>
								<Text style={[styles.emptySub, { color: palette.textMuted }]}>Maak een nieuw project aan via Xernerx Panel om services te deployen.</Text>
							</View>
						) : (
							projects.map((proj) => {
								const projServices = services.filter((s) => s.projectId === proj.id);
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
												return (
													<View key={svc.id} style={[styles.serviceRow, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
														<View style={styles.serviceTop}>
															<View style={styles.serverTitleRow}>
																<View style={[styles.statusDot, { backgroundColor: running ? palette.accentGreen : palette.textMuted }]} />
																<Text numberOfLines={1} style={[styles.serviceName, { color: palette.text }]}>
																	{svc.name}
																</Text>
															</View>
															<Text style={[styles.kindTag, { color: palette.accentReadable }]}>{svc.kind.toUpperCase()}</Text>
														</View>
														<Text numberOfLines={1} style={[styles.serviceMeta, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
															{svc.image || svc.repoUrl || svc.slug}
															{svc.branch ? ` (${svc.branch})` : ''}
														</Text>

														<View style={styles.actionChipRow}>
															<Pressable
																disabled={busyActionId !== null}
																onPress={() => void handleServiceAction(activeServer, svc, 'deploy')}
																style={[styles.smallBtn, { backgroundColor: palette.accent, borderColor: palette.accent }]}
															>
																<Text style={[styles.smallBtnText, { color: palette.accentContrast }]}>{busyActionId === `${svc.id}:deploy` ? '...' : 'Deploy'}</Text>
															</Pressable>
															<Pressable
																disabled={busyActionId !== null}
																onPress={() => void handleServiceAction(activeServer, svc, 'restart')}
																style={[styles.smallBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
															>
																<Text style={[styles.smallBtnText, { color: palette.text }]}>Restart</Text>
															</Pressable>
															<Pressable
																disabled={busyActionId !== null}
																onPress={() => void handleServiceAction(activeServer, svc, running ? 'stop' : 'start')}
																style={[
																	styles.smallBtn,
																	{
																		backgroundColor: running ? palette.accentRedSoft : palette.accentGreenSoft,
																		borderColor: running ? palette.accentRed : palette.accentGreen,
																	},
																]}
															>
																<Text style={[styles.smallBtnText, { color: running ? palette.accentRed : palette.accentGreen }]}>{running ? 'Stop' : 'Start'}</Text>
															</Pressable>
														</View>
													</View>
												);
											})
										)}
									</View>
								);
							})
						)
					) : containers.length === 0 ? (
						<View style={styles.centerBlock}>
							<Text style={[styles.emptyTitle, { color: palette.text }]}>Geen containers</Text>
							<Text style={[styles.emptySub, { color: palette.textMuted }]}>Er draaien momenteel geen Docker containers op deze server.</Text>
						</View>
					) : (
						containers.map((c) => {
							const isRunning = c.state === 'running';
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
									</View>
								</View>
							);
						})
					)}
				</ScrollView>

				{/* Container Logs Modal */}
				<Modal visible={Boolean(logsTarget)} transparent animationType="slide" onRequestClose={() => setLogsTarget(null)}>
					<View style={styles.modalBackdrop}>
						<View style={[styles.logsCard, { backgroundColor: '#0b0b10', borderColor: palette.borderStrong }]}>
							<View style={styles.logsHeader}>
								<Text numberOfLines={1} style={[styles.logsTitle, { color: '#ffffff' }]}>
									Logs — {logsTarget?.name}
								</Text>
								<Pressable onPress={() => setLogsTarget(null)} hitSlop={10} style={styles.logsCloseBtn}>
									<CloseIcon size={13} color="#a1a1aa" />
								</Pressable>
							</View>
							{logsLoading ? (
								<View style={styles.centerBlock}>
									<ActivityIndicator color={palette.accent} />
								</View>
							) : (
								<ScrollView style={styles.logsScroll}>
									{logLines.length === 0 ? (
										<Text style={styles.logEmpty}>Geen logs beschikbaar.</Text>
									) : (
										logLines.map((l, idx) => (
											<Text key={idx} style={[styles.logLine, { color: l.stream === 'stderr' ? '#f87171' : '#e4e4e7', fontFamily: FONTS.mono }]}>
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
											<Text style={[styles.iconPillText, { color: palette.textMuted }]}>↗</Text>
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
										<CloseIcon size={11} color={palette.textMuted} />
									</Pressable>
								</View>
							</View>

							{/* Telemetry Summary Strip */}
							<View style={styles.metricsGrid}>
								<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.metricLabel, { color: palette.textMuted }]}>CPU</Text>
									<Text style={[styles.metricVal, { color: '#f97316', fontFamily: FONTS.mono }]}>
										{typeof item.cpuPercent === 'number' ? `${Math.round(item.cpuPercent)}%` : '—'}
									</Text>
								</View>
								<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.metricLabel, { color: palette.textMuted }]}>RAM</Text>
									<Text style={[styles.metricVal, { color: '#3b82f6', fontFamily: FONTS.mono }]}>
										{typeof item.ramPercent === 'number' ? `${Math.round(item.ramPercent)}%` : '—'}
									</Text>
								</View>
								<View style={[styles.metricBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.metricLabel, { color: palette.textMuted }]}>CONTAINERS</Text>
									<Text style={[styles.metricVal, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>{item.containersLabel || '—'}</Text>
								</View>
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
	serverName: { fontSize: 15, fontWeight: '800', flex: 1 },
	serverSub: { fontSize: 11, marginTop: 3 },
	cardHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	iconPillBtn: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	iconPillText: { fontSize: 13, fontWeight: '800' },
	metricsGrid: { flexDirection: 'row', gap: 8, marginTop: 12 },
	metricBox: { flex: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
	metricLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
	metricVal: { fontSize: 12, fontWeight: '800', marginTop: 2 },
	detailHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
	detailHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	backBtn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 7 },
	backBtnText: { fontSize: 12, fontWeight: '700' },
	openExtBtn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 7 },
	openExtText: { fontSize: 12, fontWeight: '800' },
	detailIdentityCard: { borderRadius: RADII.card, borderWidth: 1, padding: 14, marginBottom: 12 },
	detailTitle: { fontSize: 17, fontWeight: '800', flex: 1 },
	switchRow: { flexDirection: 'row', borderRadius: RADII.control, borderWidth: 1, padding: 4, marginBottom: 12 },
	switchBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: RADII.row },
	switchText: { fontSize: 12, fontWeight: '700' },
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
	logsCard: { height: '78%', borderRadius: RADII.card, borderWidth: 1, overflow: 'hidden' },
	logsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12 },
	logsTitle: { fontSize: 14, fontWeight: '800', flex: 1 },
	logsCloseBtn: { padding: 4 },
	logsScroll: { flex: 1, paddingHorizontal: 12, paddingBottom: 12 },
	logLine: { fontSize: 11, lineHeight: 16, marginBottom: 2 },
	logEmpty: { color: '#71717a', fontSize: 12, padding: 12 },
});
