/** @format */

import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Check, Cloud, Pencil, X } from 'lucide-react-native';
import type { Device, PowerAction } from '@xernerx/pulse-shared';
import { MobileNetworkMesh } from '../src/components/MobileNetworkMesh';
import { MonitorIcon, NetworkIcon, PlusIcon, RadarIcon } from '../src/components/PulseIcons';
import { usePulseSidebar } from '../src/components/PulseSidebar';
import { PulseConfirmModal } from '../src/components/PulseUi';
import { usePulseI18n } from '../src/i18n';
import { usePulseSession } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

type NetworksView = 'mesh' | 'list';

export default function MobileNetworksScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { user, relayConnected, sites, devices, loading, client, renameSite, refresh } = usePulseSession();
	const { setSelectedSiteId, openAddSite, showToast } = usePulseSidebar();

	const [viewMode, setViewMode] = useState<NetworksView>('mesh');
	const [isPanningMesh, setIsPanningMesh] = useState(false);
	const [renamingSiteId, setRenamingSiteId] = useState<string | null>(null);
	const [renameInput, setRenameInput] = useState('');
	const [renameBusy, setRenameBusy] = useState(false);
	const [confirmModal, setConfirmModal] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		danger?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);

	const allBridges = useMemo(() => devices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed'), [devices]);
	const onlineBridgesCount = useMemo(() => allBridges.filter((d) => d.online).length, [allBridges]);

	const handleWake = async (device: Device) => {
		await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
		if (!user) {
			setConfirmModal({
				title: t('modal.cloudTitle'),
				message: t('toast.mobileCloudWakeMsg'),
				confirmLabel: 'Cloud Sync',
				onConfirm: async () => {
					setConfirmModal(null);
					router.push('/(auth)/login');
				},
			});
			return;
		}
		showToast('pending', t('action.wakePending', { name: device.name }));
		try {
			const res = await client.wakeDevice(device);
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			showToast('ok', res.message || t('action.wakeDone', { name: device.name }));
		} catch (err) {
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
			showToast('err', err instanceof Error ? err.message : 'Wake mislukt');
		}
	};

	const requestPower = (device: Device, action: PowerAction) => {
		if (!user) {
			showToast('err', t('toast.mobilePowerNeedsCloud'));
			return;
		}
		setConfirmModal({
			title: t('devices.powerConfirmTitle', { action: action.toUpperCase() }),
			message: t('devices.powerConfirmMessage', { action: action.toUpperCase(), name: device.name }),
			confirmLabel: action.toUpperCase(),
			danger: action === 'shutdown',
			onConfirm: async () => {
				setConfirmModal(null);
				showToast(
					'pending',
					action === 'shutdown'
						? t('action.shutdownPending', { name: device.name })
						: action === 'sleep'
							? t('action.sleepPending', { name: device.name })
							: t('action.restartPending', { name: device.name })
				);
				try {
					await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
					await client.sendPowerAction(device.id, action);
					showToast('ok', `"${action}" verzonden naar ${device.name}`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Power actie mislukt');
				}
			},
		});
	};

	const handleRenameSite = async (siteId: string, newName: string) => {
		const updated = await renameSite(siteId, newName);
		await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
		showToast('ok', `Netwerk hernoemd naar "${updated.name}"`);
	};

	const startRename = (siteId: string, currentName: string) => {
		setRenamingSiteId(siteId);
		setRenameInput(currentName);
	};

	const submitRename = async (siteId: string) => {
		if (!renameInput.trim() || renameBusy) return;
		setRenameBusy(true);
		try {
			await handleRenameSite(siteId, renameInput.trim());
			setRenamingSiteId(null);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Hernoemen mislukt');
		} finally {
			setRenameBusy(false);
		}
	};

	const openSiteDevices = (siteId: string) => {
		void Haptics.selectionAsync().catch(() => {});
		setSelectedSiteId(siteId);
		router.replace('/');
	};

	const openSiteScan = (siteId: string) => {
		void Haptics.selectionAsync().catch(() => {});
		setSelectedSiteId(siteId);
		router.replace('/scan');
	};

	return (
		<ScrollView
			scrollEnabled={!isPanningMesh}
			style={[styles.root, { backgroundColor: palette.background }]}
			contentContainerStyle={styles.content}
			refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={palette.accent} />}
		>
			{/* Top Toolbar (mirrors Desktop Networks tab) */}
			<View style={styles.toolbar}>
				<View style={[styles.viewSwitch, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
					<Pressable
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setViewMode('mesh');
						}}
						style={[styles.viewBtn, viewMode === 'mesh' && { backgroundColor: palette.accent }]}
					>
						<Text style={[styles.viewBtnText, { color: viewMode === 'mesh' ? palette.accentContrast : palette.textMuted }]}>{t('networks.viewMesh')}</Text>
					</Pressable>
					<Pressable
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setViewMode('list');
						}}
						style={[styles.viewBtn, viewMode === 'list' && { backgroundColor: palette.accent }]}
					>
						<Text style={[styles.viewBtnText, { color: viewMode === 'list' ? palette.accentContrast : palette.textMuted }]}>{t('networks.viewTable')}</Text>
					</Pressable>
				</View>

				<Pressable onPress={openAddSite} style={[styles.newNetBtn, { backgroundColor: palette.accent }]}>
					<PlusIcon size={13} color={palette.accentContrast} />
					<Text style={[styles.newNetBtnText, { color: palette.accentContrast }]}>{t('networks.newNetwork')}</Text>
				</Pressable>
			</View>

			{sites.length === 0 ? (
				<View style={styles.emptyState}>
					<View style={styles.emptyIconWrap}>
						<NetworkIcon size={38} color={palette.accent} />
					</View>
					<Text style={[styles.emptyTitle, { color: palette.text }]}>{t('networks.emptyTitle')}</Text>
					<Text style={[styles.emptySub, { color: palette.textMuted }]}>{t('networks.emptyBody')}</Text>
					<Pressable onPress={openAddSite} style={[styles.emptyPrimaryBtn, { backgroundColor: palette.accent }]}>
						<Text style={[styles.emptyPrimaryBtnText, { color: palette.accentContrast }]}>+ {t('networks.createFirst')}</Text>
					</Pressable>
				</View>
			) : viewMode === 'mesh' ? (
				<MobileNetworkMesh
					sites={sites}
					devices={devices}
					isCloudConnected={Boolean(user)}
					relayLive={relayConnected}
					cloudUsername={user?.displayName || user?.username}
					onWakeDevice={(d) => void handleWake(d)}
					onPowerDevice={user ? (d, action) => requestPower(d, action) : undefined}
					onRenameSite={handleRenameSite}
					onScanSite={openSiteScan}
					onViewSiteDevices={openSiteDevices}
					onAddSite={openAddSite}
					onOpenCloudSync={() => router.push('/(auth)/login')}
					onPanStateChange={setIsPanningMesh}
					onShowToast={(type, text) => showToast(type, text)}
					t={t}
				/>
			) : (
				/* TABLE / LIST VIEW (mirrors Desktop Table view) */
				<View style={styles.listContainer}>
					<View style={styles.bridgeSummaryRow}>
						<View
							style={[
								styles.bridgeSummaryPill,
								{
									backgroundColor: onlineBridgesCount > 0 ? palette.accentGreenSoft : palette.cardSurface,
									borderColor: onlineBridgesCount > 0 ? palette.accentGreen : palette.borderSubtle,
								},
							]}
						>
							<View style={[styles.dot, { backgroundColor: onlineBridgesCount > 0 ? palette.accentGreen : palette.textMuted }]} />
							<Text style={[styles.bridgeSummaryText, { color: onlineBridgesCount > 0 ? palette.accentGreen : palette.textMuted }]}>
								{onlineBridgesCount === 1 ? t('networks.bridgeOnlineSingle') : t('networks.bridgeOnlinePlural', { count: onlineBridgesCount })}
							</Text>
						</View>
					</View>

					{sites.map((site) => {
						const siteDevices = devices.filter((d) => d.siteId === site.id);
						const siteBridges = siteDevices.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
						const onlineCount = siteBridges.filter((d) => d.online).length;
						const remoteReady = onlineCount > 0 && Boolean(user && relayConnected);
						const isRenaming = renamingSiteId === site.id;

						return (
							<View key={site.id} style={[styles.siteCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
								<View style={styles.siteHeader}>
									<View
										style={[
											styles.siteIconBox,
											{
												backgroundColor: remoteReady ? palette.accentGreenSoft : palette.wellSurface,
												borderColor: remoteReady ? palette.accentGreen : palette.borderSubtle,
											},
										]}
									>
										<NetworkIcon size={16} color={remoteReady ? palette.accentGreen : palette.accent} />
									</View>
									<View style={{ flex: 1 }}>
										{isRenaming ? (
											<View style={styles.renameRow}>
												<TextInput
													value={renameInput}
													onChangeText={setRenameInput}
													autoFocus
													onSubmitEditing={() => void submitRename(site.id)}
													style={[styles.renameInput, { backgroundColor: palette.wellSurface, borderColor: palette.accentBorder, color: palette.text }]}
												/>
												<Pressable onPress={() => void submitRename(site.id)} style={[styles.renameSaveBtn, { backgroundColor: palette.accent }]}>
													<Check size={14} color={palette.accentContrast} strokeWidth={2.5} />
												</Pressable>
												<Pressable onPress={() => setRenamingSiteId(null)} style={[styles.renameCancelBtn, { backgroundColor: palette.wellSurface }]}>
													<X size={14} color={palette.textMuted} strokeWidth={2.2} />
												</Pressable>
											</View>
										) : (
											<View style={styles.siteTitleRow}>
												<Text numberOfLines={1} style={[styles.siteName, { color: palette.text }]}>
													{site.name}
												</Text>
												<Pressable onPress={() => startRename(site.id, site.name)} hitSlop={8} style={styles.editIconBtn}>
													<Pencil size={13} color={palette.textMuted} strokeWidth={2} />
												</Pressable>
											</View>
										)}
										<Text style={[styles.siteMeta, { color: palette.textMuted }]}>
											{siteDevices.length} {siteDevices.length === 1 ? 'apparaat' : 'apparaten'} • {siteBridges.length} {siteBridges.length === 1 ? 'bridge' : 'bridges'}
											{site.subnetCidr ? ` • ${site.subnetCidr}` : ''}
										</Text>
									</View>
								</View>

								<View style={styles.statusTagRow}>
									<View
										style={[
											styles.statusBadge,
											{
												backgroundColor: remoteReady ? palette.accentGreenSoft : siteBridges.length > 0 ? palette.accentOrangeSoft : palette.wellSurface,
												borderColor: remoteReady ? palette.accentGreen : siteBridges.length > 0 ? palette.accentOrange : palette.borderSubtle,
											},
										]}
									>
										<Text
											style={[
												styles.statusBadgeText,
												{
													color: remoteReady ? palette.accentGreen : siteBridges.length > 0 ? palette.accentOrange : palette.textMuted,
												},
											]}
										>
											{remoteReady ? t('networks.remoteReady', { count: onlineCount }) : siteBridges.length > 0 ? t('networks.noBridgeOnline') : t('networks.noBridgeSetup')}
										</Text>
									</View>
								</View>

								<View style={styles.siteActionRow}>
									<Pressable onPress={() => openSiteScan(site.id)} style={[styles.siteActionBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
										<RadarIcon size={13} color={palette.accent} />
										<Text style={[styles.siteActionText, { color: palette.text }]}>{t('networks.scanAction')}</Text>
									</Pressable>
									<Pressable onPress={() => openSiteDevices(site.id)} style={[styles.siteActionBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
										<MonitorIcon size={13} color={palette.textMuted} />
										<Text style={[styles.siteActionText, { color: palette.text }]}>{t('networks.devicesAction')}</Text>
									</Pressable>
								</View>

								{siteBridges.length === 0 ? (
									<View style={[styles.noBridgeBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
										<Text style={[styles.noBridgeText, { color: palette.textMuted }]}>{t('networks.noBridgeHint', { name: site.name })}</Text>
										{!user && (
											<Pressable
												onPress={() => router.push('/(auth)/login')}
												style={[
													styles.cloudInlineBtn,
													{
														backgroundColor: palette.accentSoft,
														borderColor: palette.accentBorder,
														flexDirection: 'row',
														alignItems: 'center',
														gap: 5,
													},
												]}
											>
												<Cloud size={12} color={palette.accentReadable} strokeWidth={2.1} />
												<Text style={[styles.cloudInlineText, { color: palette.accentReadable }]}>Cloud Sync</Text>
											</Pressable>
										)}
									</View>
								) : (
									<View style={styles.bridgeList}>
										{siteBridges.map((bridge) => (
											<View key={bridge.id} style={[styles.bridgeRow, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
												<View style={styles.bridgeRowTop}>
													<View style={styles.bridgeNameWrap}>
														<View style={[styles.dot, { backgroundColor: bridge.online ? palette.accentGreen : palette.textMuted }]} />
														<Text numberOfLines={1} style={[styles.bridgeName, { color: palette.text }]}>
															{bridge.name}
														</Text>
													</View>
													<Text style={[styles.bridgeStateText, { color: bridge.online ? palette.accentGreen : palette.textMuted }]}>
														{bridge.online ? t('networks.statusOnline') : t('networks.statusOffline')}
													</Text>
												</View>

												<Text style={[styles.bridgeMono, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
													{bridge.lanIp || '-'} • {bridge.macAddress}
												</Text>

												<View style={styles.roleChips}>
													{bridge.capabilities.wolBridge && (
														<View style={[styles.miniTag, { backgroundColor: palette.accentGreenSoft, borderColor: palette.accentGreen }]}>
															<Text style={[styles.miniTagText, { color: palette.accentGreen }]}>WOL-Bridge</Text>
														</View>
													)}
													{bridge.capabilities.lanScanner && (
														<View style={[styles.miniTag, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
															<Text style={[styles.miniTagText, { color: palette.textMuted }]}>LAN Scanner</Text>
														</View>
													)}
													{bridge.capabilities.remotePower && (
														<View style={[styles.miniTag, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
															<Text style={[styles.miniTagText, { color: palette.textMuted }]}>Remote Power</Text>
														</View>
													)}
													{bridge.telemetry && (
														<Text style={[styles.telemetryInline, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>
															CPU {bridge.telemetry.cpuPercent}% • RAM {bridge.telemetry.ramPercent}%
														</Text>
													)}
												</View>
											</View>
										))}
									</View>
								)}
							</View>
						);
					})}
				</View>
			)}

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
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	content: { flexGrow: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.xs, paddingBottom: 44 },
	toolbar: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
		marginBottom: 12,
	},
	viewSwitch: {
		flexDirection: 'row',
		borderRadius: RADII.control,
		borderWidth: 1,
		padding: 3,
	},
	viewBtn: {
		paddingHorizontal: 14,
		paddingVertical: 7,
		borderRadius: RADII.row,
	},
	viewBtnText: { fontSize: 12, fontWeight: '700' },
	newNetBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: RADII.control,
		paddingHorizontal: 14,
		paddingVertical: 9,
	},
	newNetBtnText: { fontSize: 12, fontWeight: '800' },
	bridgeSummaryRow: { flexDirection: 'row' },
	bridgeSummaryPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 11,
		paddingVertical: 4,
	},
	bridgeSummaryText: { fontSize: 11, fontWeight: '700' },
	dot: { width: 7, height: 7, borderRadius: RADII.pill },
	emptyState: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 24,
		paddingVertical: 48,
	},
	emptyIconWrap: { marginBottom: 14 },
	emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
	emptySub: { fontSize: 12, marginTop: 6, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
	emptyPrimaryBtn: {
		marginTop: 18,
		borderRadius: RADII.control,
		paddingHorizontal: 18,
		paddingVertical: 11,
	},
	emptyPrimaryBtnText: { fontSize: 13, fontWeight: '800' },
	listContainer: { gap: 12 },
	siteCard: {
		borderRadius: RADII.card,
		borderWidth: 1,
		padding: 15,
	},
	siteHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	siteIconBox: {
		width: 36,
		height: 36,
		borderRadius: RADII.row,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	siteTitleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	siteName: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
	editIconBtn: { paddingHorizontal: 4, paddingVertical: 2 },
	editIconText: { fontSize: 13 },
	renameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	renameInput: {
		flex: 1,
		borderRadius: RADII.row,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 5,
		fontSize: 13,
		fontWeight: '700',
	},
	renameSaveBtn: { width: 28, height: 28, borderRadius: RADII.row, alignItems: 'center', justifyContent: 'center' },
	renameCancelBtn: { width: 28, height: 28, borderRadius: RADII.row, alignItems: 'center', justifyContent: 'center' },
	renameBtnText: { fontSize: 12, fontWeight: '800' },
	siteMeta: { fontSize: 11, fontWeight: '600', marginTop: 2 },
	statusTagRow: { flexDirection: 'row', marginTop: 10 },
	statusBadge: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 3,
	},
	statusBadgeText: { fontSize: 11, fontWeight: '700' },
	siteActionRow: {
		flexDirection: 'row',
		gap: 8,
		marginTop: 12,
	},
	siteActionBtn: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingVertical: 9,
	},
	siteActionText: { fontSize: 12, fontWeight: '700' },
	noBridgeBox: {
		marginTop: 12,
		borderRadius: RADII.control,
		borderWidth: 1,
		borderStyle: 'dashed',
		padding: 12,
	},
	noBridgeText: { fontSize: 11, lineHeight: 17 },
	cloudInlineBtn: {
		alignSelf: 'flex-start',
		marginTop: 10,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 6,
	},
	cloudInlineText: { fontSize: 11, fontWeight: '700' },
	bridgeList: {
		marginTop: 12,
		gap: 8,
	},
	bridgeRow: {
		borderRadius: RADII.control,
		borderWidth: 1,
		padding: 12,
	},
	bridgeRowTop: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	bridgeNameWrap: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
	},
	bridgeName: { fontSize: 13, fontWeight: '800', flexShrink: 1 },
	bridgeStateText: { fontSize: 11, fontWeight: '700' },
	bridgeMono: { fontSize: 11, marginTop: 4 },
	roleChips: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		gap: 6,
		marginTop: 8,
	},
	miniTag: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 8,
		paddingVertical: 2,
	},
	miniTagText: { fontSize: 10, fontWeight: '700' },
	telemetryInline: { fontSize: 10, fontWeight: '700' },
});
