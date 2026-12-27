/** @format */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { ExternalLink, Eye, EyeOff, RefreshCw, Share2, Trash2 } from 'lucide-react-native';
import { FONTS, RADII } from '../../theme/tokens';
import { useXernerxTheme } from '../../theme/ThemeProvider';
import { CloseIcon } from '../PulseIcons';
import { formatRelativeTime, type CombinedServerItem, type PanelApiCaller, type RemoteContainer, type RemoteDeployment, type RemoteDomainEntry, type RemoteEnvVar, type RemoteService } from './types';

interface ServiceDetailModalProps {
	visible: boolean;
	server: CombinedServerItem | null;
	service: RemoteService | null;
	projectName?: string;
	domains: RemoteDomainEntry[];
	containers: RemoteContainer[];
	busyActionId: string | null;
	callPanelApi: PanelApiCaller;
	onServiceAction: (srv: CombinedServerItem, svc: RemoteService, action: 'deploy' | 'start' | 'stop' | 'restart') => Promise<void>;
	showToast: (type: 'ok' | 'err' | 'pending', text: string) => void;
	onClose: () => void;
}

type DetailTab = 'logs' | 'domains' | 'env' | 'deploys';

export function ServiceDetailModal({ visible, server, service, projectName, domains, containers, busyActionId, callPanelApi, onServiceAction, showToast, onClose }: ServiceDetailModalProps) {
	const { palette } = useXernerxTheme();
	const [tab, setTab] = useState<DetailTab>('logs');
	const [logSource, setLogSource] = useState<'process' | 'deploy'>('process');
	const [logsLoading, setLogsLoading] = useState(false);
	const [logLines, setLogLines] = useState<Array<{ stream: string; text: string }>>([]);
	const logScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

	const [envVars, setEnvVars] = useState<RemoteEnvVar[]>([]);
	const [envLoading, setEnvLoading] = useState(false);
	const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
	const [newEnvKey, setNewEnvKey] = useState('');
	const [newEnvVal, setNewEnvVal] = useState('');
	const [savingEnv, setSavingEnv] = useState(false);

	const [deployments, setDeployments] = useState<RemoteDeployment[]>([]);
	const [deploysLoading, setDeploysLoading] = useState(false);
	const [selectedDeployId, setSelectedDeployId] = useState<string | null>(null);

	const matchedContainer = service
		? (containers.find((c) => (service.containerName && (c.name === service.containerName || c.name === `/${service.containerName}`)) || c.name.includes(service.slug)) ?? null)
		: null;

	const loadProcessLogs = useCallback(async () => {
		if (!server || !service) return;
		if (!matchedContainer) {
			setLogLines([{ stream: 'stderr', text: 'Geen draaiende container gevonden voor deze service.' }]);
			return;
		}
		setLogsLoading(true);
		try {
			const res = await callPanelApi<{ logs?: Array<{ stream?: string; line?: string; text?: string }> }>(server, 'GET', `/api/v1/containers/${matchedContainer.id}/logs?tail=160`);
			setLogLines((res.logs ?? []).map((l) => ({ stream: l.stream || 'stdout', text: l.line ?? l.text ?? '' })));
		} catch (err) {
			setLogLines([{ stream: 'stderr', text: err instanceof Error ? err.message : 'Kon proces-logs niet ophalen' }]);
		} finally {
			setLogsLoading(false);
		}
	}, [server, service, matchedContainer, callPanelApi]);

	const loadDeployLogs = useCallback(
		async (deployId?: string) => {
			if (!server || !service) return;
			const targetId = deployId || selectedDeployId || service.lastDeploymentId || deployments[0]?.id;
			if (!targetId) {
				setLogLines([{ stream: 'stderr', text: 'Nog geen deployment logs beschikbaar.' }]);
				return;
			}
			setLogsLoading(true);
			try {
				const res = await callPanelApi<{ logs?: Array<{ stream?: string; line?: string; text?: string }> | string }>(server, 'GET', `/api/v1/deployments/${targetId}`);
				if (typeof res.logs === 'string') {
					setLogLines(
						res.logs
							.split(/\r?\n/)
							.filter(Boolean)
							.map((text) => ({ stream: 'stdout', text }))
					);
				} else {
					setLogLines((res.logs ?? []).map((l) => ({ stream: l.stream || 'stdout', text: l.line ?? l.text ?? '' })));
				}
			} catch (err) {
				setLogLines([{ stream: 'stderr', text: err instanceof Error ? err.message : 'Kon deploy-logs niet ophalen' }]);
			} finally {
				setLogsLoading(false);
			}
		},
		[server, service, selectedDeployId, deployments, callPanelApi]
	);

	const loadEnv = useCallback(async () => {
		if (!server || !service) return;
		setEnvLoading(true);
		try {
			const res = await callPanelApi<{ variables?: RemoteEnvVar[] }>(server, 'GET', `/api/v1/services/${service.id}/env`);
			setEnvVars(res.variables ?? []);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Env vars laden mislukt');
		} finally {
			setEnvLoading(false);
		}
	}, [server, service, callPanelApi, showToast]);

	const loadDeploys = useCallback(async () => {
		if (!server || !service) return;
		setDeploysLoading(true);
		try {
			const res = await callPanelApi<{ deployments?: RemoteDeployment[] }>(server, 'GET', `/api/v1/services/${service.id}/deployments`);
			const list = res.deployments ?? [];
			setDeployments(list);
			if (list[0] && !selectedDeployId) setSelectedDeployId(list[0].id);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Deployments laden mislukt');
		} finally {
			setDeploysLoading(false);
		}
	}, [server, service, selectedDeployId, callPanelApi, showToast]);

	useEffect(() => {
		if (!visible || !server || !service) return;
		setTab('logs');
		setLogSource('process');
		setRevealedMap({});
		setSelectedDeployId(service.lastDeploymentId ?? null);
		setNewEnvKey('');
		setNewEnvVal('');
		void loadProcessLogs();
		void loadDeploys();
	}, [visible, server?.id, service?.id]);

	useEffect(() => {
		if (!visible || !server || !service) return;
		if (tab === 'logs') {
			if (logSource === 'process') void loadProcessLogs();
			else void loadDeployLogs();
		} else if (tab === 'env') {
			void loadEnv();
		} else if (tab === 'deploys') {
			void loadDeploys();
		}
	}, [tab, logSource]);

	const handleRevealEnv = async (v: RemoteEnvVar) => {
		if (!server || !service) return;
		if (revealedMap[v.id] !== undefined) {
			setRevealedMap((prev) => {
				const next = { ...prev };
				delete next[v.id];
				return next;
			});
			return;
		}
		try {
			const res = await callPanelApi<{ variable?: RemoteEnvVar }>(server, 'POST', `/api/v1/services/${service.id}/env/${v.id}/reveal`, {});
			if (res.variable) {
				setRevealedMap((prev) => ({ ...prev, [v.id]: res.variable!.value }));
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Reveal mislukt');
		}
	};

	const handleAddEnv = async () => {
		if (!server || !service) return;
		const key = newEnvKey.trim();
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
			showToast('err', 'Ongeldige key (gebruik letters, cijfers of _)');
			return;
		}
		setSavingEnv(true);
		try {
			await callPanelApi(server, 'PUT', `/api/v1/services/${service.id}/env`, {
				items: [{ key, value: newEnvVal, secret: true, scope: 'both' }],
			});
			setNewEnvKey('');
			setNewEnvVal('');
			showToast('ok', `${key} opgeslagen (redeploy om toe te passen)`);
			await loadEnv();
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Opslaan mislukt');
		} finally {
			setSavingEnv(false);
		}
	};

	const handleDeleteEnv = async (v: RemoteEnvVar) => {
		if (!server || !service) return;
		try {
			await callPanelApi(server, 'DELETE', `/api/v1/services/${service.id}/env/${v.id}`);
			showToast('ok', `${v.key} verwijderd`);
			await loadEnv();
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Verwijderen mislukt');
		}
	};

	if (!server || !service) return null;

	const running = service.lastDeploymentStatus === 'running' || matchedContainer?.state === 'running';

	return (
		<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
			<KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
				<Pressable style={styles.backdropDismiss} onPress={onClose} />
				<View style={[styles.sheet, { backgroundColor: palette.background, borderColor: palette.borderStrong }]}>
					{/* Sheet Header */}
					<View style={[styles.header, { borderBottomColor: palette.borderSubtle }]}>
						<View style={{ flex: 1 }}>
							<View style={styles.titleRow}>
								<View style={[styles.statusDot, { backgroundColor: running ? palette.accentGreen : palette.textMuted }]} />
								<Text numberOfLines={1} style={[styles.title, { color: palette.text }]}>
									{service.name}
								</Text>
								<View style={[styles.kindPill, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
									<Text style={[styles.kindPillText, { color: palette.accentReadable }]}>{service.kind.toUpperCase()}</Text>
								</View>
							</View>
							<Text numberOfLines={1} style={[styles.sub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
								{projectName ? `${projectName} · ` : ''}
								{service.image || service.repoUrl || service.slug}
								{service.branch ? ` (${service.branch})` : ''}
							</Text>
						</View>
						<Pressable onPress={onClose} hitSlop={10} style={[styles.closeBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
							<CloseIcon size={13} color={palette.textMuted} />
						</Pressable>
					</View>

					{/* Quick Actions Bar */}
					<View style={[styles.actionsBar, { borderBottomColor: palette.borderSubtle }]}>
						<Pressable
							disabled={busyActionId !== null}
							onPress={() => void onServiceAction(server, service, 'deploy')}
							style={[styles.actionBtn, { backgroundColor: palette.accent, borderColor: palette.accent }]}
						>
							<Text style={[styles.actionBtnText, { color: palette.accentContrast }]}>{busyActionId === `${service.id}:deploy` ? 'Deploying...' : 'Deploy'}</Text>
						</Pressable>
						<Pressable
							disabled={busyActionId !== null}
							onPress={() => void onServiceAction(server, service, 'restart')}
							style={[styles.actionBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
						>
							<Text style={[styles.actionBtnText, { color: palette.text }]}>{busyActionId === `${service.id}:restart` ? '...' : 'Restart'}</Text>
						</Pressable>
						<Pressable
							disabled={busyActionId !== null}
							onPress={() => void onServiceAction(server, service, running ? 'stop' : 'start')}
							style={[
								styles.actionBtn,
								{
									backgroundColor: running ? palette.accentRedSoft : palette.accentGreenSoft,
									borderColor: running ? palette.accentRed : palette.accentGreen,
								},
							]}
						>
							<Text style={[styles.actionBtnText, { color: running ? palette.accentRed : palette.accentGreen }]}>{running ? 'Stop' : 'Start'}</Text>
						</Pressable>
					</View>

					{/* 4 Inner Tabs */}
					<View style={[styles.tabsRow, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
						{(
							[
								['logs', 'Logs'],
								['domains', `Domains (${domains.length})`],
								['env', `Env (${envVars.length || service.envCount || 0})`],
								['deploys', `Deploys`],
							] as const
						).map(([id, label]) => {
							const active = tab === id;
							return (
								<Pressable
									key={id}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setTab(id);
									}}
									style={[styles.tabBtn, active && { backgroundColor: palette.accent }]}
								>
									<Text numberOfLines={1} style={[styles.tabText, { color: active ? palette.accentContrast : palette.textMuted }]}>
										{label}
									</Text>
								</Pressable>
							);
						})}
					</View>

					{/* Tab Body */}
					{tab === 'logs' ? (
						<View style={styles.tabBody}>
							<View style={styles.logToolbar}>
								<View style={styles.logToggleRow}>
									<Pressable
										onPress={() => setLogSource('process')}
										style={[
											styles.chipBtn,
											{
												backgroundColor: logSource === 'process' ? palette.accentSoft : palette.cardSurface,
												borderColor: logSource === 'process' ? palette.accentBorder : palette.borderSubtle,
											},
										]}
									>
										<Text style={[styles.chipText, { color: logSource === 'process' ? palette.accentReadable : palette.textMuted }]}>Process</Text>
									</Pressable>
									<Pressable
										onPress={() => setLogSource('deploy')}
										style={[
											styles.chipBtn,
											{
												backgroundColor: logSource === 'deploy' ? palette.accentSoft : palette.cardSurface,
												borderColor: logSource === 'deploy' ? palette.accentBorder : palette.borderSubtle,
											},
										]}
									>
										<Text style={[styles.chipText, { color: logSource === 'deploy' ? palette.accentReadable : palette.textMuted }]}>Deploy</Text>
									</Pressable>
								</View>

								<View style={styles.logToggleRow}>
									<Pressable
										onPress={() => {
											if (logSource === 'process') void loadProcessLogs();
											else void loadDeployLogs();
										}}
										style={[styles.chipBtn, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
									>
										<RefreshCw size={11} color={palette.text} strokeWidth={2} />
										<Text style={[styles.chipText, { color: palette.text }]}>Refresh</Text>
									</Pressable>
									{logLines.length > 0 && (
										<Pressable
											onPress={() => {
												const text = logLines.map((l) => l.text).join('\n');
												void Share.share({ message: text, title: `${service.name} logs` }).catch(() => {});
											}}
											style={[styles.chipBtn, { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
										>
											<Share2 size={11} color={palette.textMuted} strokeWidth={2} />
											<Text style={[styles.chipText, { color: palette.textMuted }]}>Deel</Text>
										</Pressable>
									)}
								</View>
							</View>

							<View style={[styles.terminalBox, { borderColor: palette.borderSubtle }]}>
								{logsLoading ? (
									<View style={styles.center}>
										<ActivityIndicator color={palette.accent} />
									</View>
								) : (
									<ScrollView ref={logScrollRef} onContentSizeChange={() => logScrollRef.current?.scrollToEnd({ animated: false })} style={styles.terminalScroll}>
										{logLines.length === 0 ? (
											<Text style={styles.logEmpty}>Geen logregels beschikbaar.</Text>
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
					) : tab === 'domains' ? (
						<ScrollView style={styles.tabBody} contentContainerStyle={styles.scrollPad}>
							{domains.length === 0 ? (
								<Text style={[styles.emptyText, { color: palette.textMuted }]}>Geen publieke domeinen gekoppeld aan deze service.</Text>
							) : (
								domains.map((d) => {
									const isDns = d.mode === 'dns';
									const targetPort = isDns ? d.hostPort || d.containerPort : d.containerPort;
									const addr = isDns ? (d.srv ? d.hostname : `${d.hostname}:${targetPort}`) : `https://${d.hostname}${d.pathPrefix || ''}`;
									return (
										<Pressable
											key={d.id}
											onPress={() => {
												if (isDns) {
													void Share.share({ message: addr }).catch(() => {});
												} else {
													void Linking.openURL(addr).catch(() => {});
												}
											}}
											style={[styles.rowCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
										>
											<View style={styles.rowTop}>
												<View style={[styles.statusDot, { backgroundColor: d.enabled ? palette.accentGreen : palette.textMuted }]} />
												<Text numberOfLines={1} style={[styles.rowMain, { color: palette.text, fontFamily: FONTS.mono }]}>
													{d.hostname}
													{d.pathPrefix || ''}
												</Text>
												{isDns ? (
													<Text style={[styles.badgeText, { color: palette.accentReadable }]}>DNS</Text>
												) : (
													<ExternalLink size={12} color={palette.accentReadable} strokeWidth={2.2} />
												)}
											</View>
											<Text style={[styles.rowSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
												:{targetPort}/{d.protocol} · {isDns ? `Direct A → ${d.targetIp || '—'}` : 'Cloudflare Tunnel'}
											</Text>
										</Pressable>
									);
								})
							)}
						</ScrollView>
					) : tab === 'env' ? (
						<ScrollView style={styles.tabBody} contentContainerStyle={styles.scrollPad}>
							<View style={[styles.rowCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
								<Text style={[styles.sectionMiniTitle, { color: palette.text }]}>Variabele toevoegen / bijwerken</Text>
								<TextInput
									value={newEnvKey}
									onChangeText={setNewEnvKey}
									autoCapitalize="characters"
									autoCorrect={false}
									placeholder="KEY_NAME"
									placeholderTextColor={palette.textMuted}
									style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
								/>
								<TextInput
									value={newEnvVal}
									onChangeText={setNewEnvVal}
									autoCapitalize="none"
									autoCorrect={false}
									placeholder="Waarde"
									placeholderTextColor={palette.textMuted}
									style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
								/>
								<Pressable
									disabled={savingEnv || !newEnvKey.trim()}
									onPress={() => void handleAddEnv()}
									style={[styles.saveEnvBtn, { backgroundColor: palette.accent, opacity: savingEnv || !newEnvKey.trim() ? 0.5 : 1 }]}
								>
									<Text style={[styles.actionBtnText, { color: palette.accentContrast }]}>{savingEnv ? 'Opslaan...' : '+ Opslaan'}</Text>
								</Pressable>
							</View>

							{envLoading ? (
								<View style={styles.center}>
									<ActivityIndicator color={palette.accent} />
								</View>
							) : envVars.length === 0 ? (
								<Text style={[styles.emptyText, { color: palette.textMuted }]}>Geen environment variables ingesteld.</Text>
							) : (
								envVars.map((v) => {
									const revealed = revealedMap[v.id];
									return (
										<View key={v.id} style={[styles.rowCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
											<View style={styles.rowTop}>
												<Text numberOfLines={1} style={[styles.rowMain, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>
													{v.key}
												</Text>
												<View style={styles.logToggleRow}>
													<Pressable
														onPress={() => void handleRevealEnv(v)}
														style={[
															styles.chipBtn,
															{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
														]}
													>
														{revealed !== undefined ? <EyeOff size={11} color={palette.text} strokeWidth={2} /> : <Eye size={11} color={palette.text} strokeWidth={2} />}
														<Text style={[styles.chipText, { color: palette.text }]}>{revealed !== undefined ? 'Verberg' : 'Toon'}</Text>
													</Pressable>
													<Pressable
														onPress={() => void handleDeleteEnv(v)}
														style={[styles.chipBtn, { backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed }]}
													>
														<Trash2 size={11} color={palette.accentRed} strokeWidth={2} />
													</Pressable>
												</View>
											</View>
											<Text selectable numberOfLines={2} style={[styles.rowSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
												{revealed !== undefined ? revealed : v.masked ? '••••••••••••' : v.value}
											</Text>
										</View>
									);
								})
							)}
						</ScrollView>
					) : (
						<ScrollView style={styles.tabBody} contentContainerStyle={styles.scrollPad}>
							{deploysLoading ? (
								<View style={styles.center}>
									<ActivityIndicator color={palette.accent} />
								</View>
							) : deployments.length === 0 ? (
								<Text style={[styles.emptyText, { color: palette.textMuted }]}>Nog geen deployments gevonden.</Text>
							) : (
								deployments.slice(0, 15).map((dep) => {
									const ok = dep.status === 'running' || dep.status === 'success';
									const err = dep.status === 'failed' || dep.status === 'error';
									const dotColor = ok ? palette.accentGreen : err ? palette.accentRed : palette.accentOrange;
									return (
										<Pressable
											key={dep.id}
											onPress={() => {
												setSelectedDeployId(dep.id);
												setLogSource('deploy');
												setTab('logs');
												void loadDeployLogs(dep.id);
											}}
											style={[styles.rowCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}
										>
											<View style={styles.rowTop}>
												<View style={[styles.statusDot, { backgroundColor: dotColor }]} />
												<Text style={[styles.rowMain, { color: palette.text }]}>{dep.status.toUpperCase()}</Text>
												<Text style={[styles.rowSubInline, { color: palette.textMuted }]}>{formatRelativeTime(dep.createdAt)}</Text>
											</View>
											<Text numberOfLines={1} style={[styles.rowSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
												{dep.commitSha ? `${dep.commitSha.slice(0, 7)} · ` : ''}
												{dep.commitMessage || dep.trigger || 'manual deploy'}
												{dep.durationMs ? ` · ${(dep.durationMs / 1000).toFixed(1)}s` : ''}
											</Text>
										</Pressable>
									);
								})
							)}
						</ScrollView>
					)}
				</View>
			</KeyboardAvoidingView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'flex-end' },
	backdropDismiss: { flex: 1 },
	sheet: { height: '84%', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, overflow: 'hidden' },
	header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
	titleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
	statusDot: { width: 8, height: 8, borderRadius: 99 },
	title: { fontSize: 16, fontWeight: '800', flexShrink: 1 },
	kindPill: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2 },
	kindPillText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
	sub: { fontSize: 11, marginTop: 3 },
	closeBtn: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
	actionsBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1 },
	actionBtn: { flex: 1, borderRadius: RADII.pill, borderWidth: 1, paddingVertical: 8, alignItems: 'center' },
	actionBtnText: { fontSize: 12, fontWeight: '800' },
	tabsRow: { flexDirection: 'row', marginHorizontal: 16, marginTop: 10, borderRadius: RADII.control, borderWidth: 1, padding: 3 },
	tabBtn: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: RADII.row },
	tabText: { fontSize: 11, fontWeight: '700' },
	tabBody: { flex: 1, paddingHorizontal: 16, paddingTop: 10 },
	scrollPad: { paddingBottom: 28 },
	logToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
	logToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	chipBtn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
	chipText: { fontSize: 11, fontWeight: '700' },
	terminalBox: { flex: 1, backgroundColor: '#0b0b10', borderRadius: 14, borderWidth: 1, marginBottom: 18, overflow: 'hidden' },
	terminalScroll: { flex: 1, padding: 10 },
	logLine: { fontSize: 11, lineHeight: 16, marginBottom: 2 },
	logEmpty: { color: '#71717a', fontSize: 12, padding: 8 },
	center: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
	emptyText: { fontSize: 12, textAlign: 'center', paddingVertical: 28 },
	rowCard: { borderRadius: 14, borderWidth: 1, padding: 12, marginBottom: 8 },
	rowTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
	rowMain: { fontSize: 12, fontWeight: '800', flex: 1 },
	rowSub: { fontSize: 11, marginTop: 4 },
	rowSubInline: { fontSize: 10, fontWeight: '600' },
	badgeText: { fontSize: 11, fontWeight: '800' },
	sectionMiniTitle: { fontSize: 12, fontWeight: '800', marginBottom: 8 },
	input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8, fontSize: 12, marginBottom: 8 },
	saveEnvBtn: { borderRadius: RADII.pill, paddingVertical: 9, alignItems: 'center' },
});
