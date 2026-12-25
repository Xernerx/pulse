/** @format */

import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import type { Device, PowerAction } from '@xernerx/pulse-shared';
import { CloseIcon, MonitorIcon } from '../src/components/PulseIcons';
import { usePulseSidebar } from '../src/components/PulseSidebar';
import { PulseConfirmModal } from '../src/components/PulseUi';
import { usePulseI18n } from '../src/i18n';
import { usePulseSession } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

export default function MobileDashboardScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { ready, user, sites, devices, loading, client, deleteDevice, refresh } = usePulseSession();
	const { selectedSiteId, setSelectedSiteId, openAddDevice, showToast } = usePulseSidebar();

	const [confirmModal, setConfirmModal] = useState<{
		title: string;
		message: string;
		confirmLabel: string;
		danger?: boolean;
		onConfirm: () => Promise<void>;
	} | null>(null);

	const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

	const visibleDevices = useMemo(() => {
		if (selectedSiteId === 'all') return devices;
		return devices.filter((d) => d.siteId === selectedSiteId);
	}, [devices, selectedSiteId]);

	const activeSiteName = selectedSiteId !== 'all' ? siteById.get(selectedSiteId)?.name : null;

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
		try {
			const res = await client.wakeDevice(device);
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			showToast('ok', res.message || t('toast.wakeRelaySent', { name: device.name }));
		} catch (err) {
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
			showToast('err', err instanceof Error ? err.message : 'Wake failed');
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
				try {
					await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
					await client.sendPowerAction(device.id, action);
					showToast('ok', t('toast.powerSent', { action, name: device.name }));
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Power failed');
				}
			},
		});
	};

	if (!ready) {
		return (
			<View style={[styles.center, { backgroundColor: palette.background }]}>
				<ActivityIndicator color={palette.accent} />
			</View>
		);
	}

	return (
		<ScrollView
			style={[styles.root, { backgroundColor: palette.background }]}
			contentContainerStyle={styles.content}
			refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={palette.accent} />}
		>
			{/* Active Site Filter Pill (when filtered via Ctrl+K) */}
			{activeSiteName && (
				<View style={styles.activeFilterRow}>
					<Pressable onPress={() => setSelectedSiteId('all')} style={[styles.activeFilterPill, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
						<Text style={[styles.activeFilterText, { color: palette.accentReadable }]}>Site: {activeSiteName}</Text>
						<CloseIcon size={11} color={palette.accentReadable} />
					</Pressable>
				</View>
			)}

			{/* Device Cards / Empty State (mirrors Desktop) */}
			{visibleDevices.length === 0 ? (
				<View style={styles.emptyState}>
					<View style={styles.emptyIconWrap}>
						<MonitorIcon size={38} color={palette.accent} />
					</View>
					<Text style={[styles.emptyTitle, { color: palette.text }]}>{activeSiteName ? `${t('devices.noFilterMatches')} (${activeSiteName})` : t('devices.emptyTitle')}</Text>
					<Text style={[styles.emptySub, { color: palette.textMuted }]}>{t('devices.emptyBody')}</Text>
					<View style={styles.emptyActions}>
						<Pressable onPress={() => router.replace('/scan')} style={[styles.emptyPrimaryBtn, { backgroundColor: palette.accent }]}>
							<Text style={[styles.emptyPrimaryBtnText, { color: palette.accentContrast }]}>{t('devices.scanLocalBtn')}</Text>
						</Pressable>
						<Pressable onPress={openAddDevice} style={[styles.emptySecondaryBtn, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
							<Text style={[styles.emptySecondaryBtnText, { color: palette.text }]}>{t('devices.addManualBtn')}</Text>
						</Pressable>
					</View>
				</View>
			) : (
				visibleDevices.map((device) => {
					const isManaged = device.kind === 'managed';
					const host = device.tailscaleIp || device.lanIp;
					return (
						<View
							key={device.id}
							style={[
								styles.card,
								{
									backgroundColor: palette.cardSurface,
									borderColor: device.online ? palette.accentBorder : palette.borderSubtle,
								},
							]}
						>
							<View style={styles.cardHeader}>
								<View>
									<View style={styles.titleRow}>
										<View style={[styles.statusDot, { backgroundColor: device.online ? palette.accentGreen : palette.textMuted }]} />
										<Text style={[styles.deviceName, { color: palette.text }]}>{device.name}</Text>
									</View>
									<Text style={[styles.deviceSub, { color: palette.textMuted }]}>
										{siteById.get(device.siteId)?.name || t('common.local')} • {device.lanIp || t('common.noIp')}
									</Text>
								</View>
								<Pressable
									onPress={() =>
										setConfirmModal({
											title: t('devices.deleteTitle'),
											message: t('devices.deleteMessage', { name: device.name, mac: device.macAddress }),
											confirmLabel: t('common.delete'),
											danger: true,
											onConfirm: async () => {
												setConfirmModal(null);
												await deleteDevice(device.id);
												showToast('ok', t('toast.deviceDeleted', { name: device.name }));
											},
										})
									}
									hitSlop={10}
								>
									<Text style={[styles.deleteText, { color: palette.textMuted }]}>✕</Text>
								</Pressable>
							</View>

							<View style={styles.badgeRow}>
								<View
									style={[
										styles.badge,
										{
											backgroundColor: isManaged ? palette.accentSoft : palette.wellSurface,
											borderColor: isManaged ? palette.accentBorder : palette.borderSubtle,
										},
									]}
								>
									<Text style={[styles.badgeText, { color: isManaged ? palette.accentReadable : palette.textMuted }]}>{isManaged ? 'App Device' : 'Generic'}</Text>
								</View>
								<View
									style={[
										styles.badge,
										{
											backgroundColor: device.deviceType === 'server' ? palette.accentOrangeSoft : palette.wellSurface,
											borderColor: device.deviceType === 'server' ? palette.accentOrange : palette.borderSubtle,
										},
									]}
								>
									<Text style={[styles.badgeText, { color: device.deviceType === 'server' ? palette.accentOrange : palette.textMuted }]}>{device.deviceType.toUpperCase()}</Text>
								</View>
								<View style={[styles.badge, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.badgeText, { color: palette.textMuted }]}>{device.osVersion || device.os.toUpperCase()}</Text>
								</View>
							</View>

							<View style={[styles.well, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<Text style={[styles.metaText, { color: palette.text, fontFamily: FONTS.mono }]}>MAC: {device.macAddress}</Text>
								{device.tailscaleIp && <Text style={[styles.metaText, { color: palette.accentReadable, fontFamily: FONTS.mono, marginTop: 3 }]}>TS: {device.tailscaleIp}</Text>}
								{device.telemetry && (
									<Text style={[styles.telemetryText, { color: palette.accentReadable }]}>
										CPU {device.telemetry.cpuPercent}% • RAM {device.telemetry.ramPercent}%
									</Text>
								)}
							</View>

							<Pressable onPress={() => handleWake(device)} style={[styles.primaryBtn, { backgroundColor: palette.accent }]}>
								<Text style={[styles.primaryBtnText, { color: palette.accentContrast }]}>⚡ WAKE-ON-LAN</Text>
							</Pressable>

							{isManaged && user ? (
								<View style={styles.powerRow}>
									<Pressable
										disabled={!device.online || !device.powerPolicy.allowSleep}
										onPress={() => requestPower(device, 'sleep')}
										style={[
											styles.powerBtn,
											{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
											(!device.online || !device.powerPolicy.allowSleep) && styles.disabledBtn,
										]}
									>
										<Text style={[styles.powerBtnText, { color: palette.text }]}>{device.powerPolicy.allowSleep ? 'Sleep' : '🔒 Sleep'}</Text>
									</Pressable>
									<Pressable
										disabled={!device.online || !device.powerPolicy.allowRestart}
										onPress={() => requestPower(device, 'restart')}
										style={[
											styles.powerBtn,
											{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
											(!device.online || !device.powerPolicy.allowRestart) && styles.disabledBtn,
										]}
									>
										<Text style={[styles.powerBtnText, { color: palette.text }]}>{device.powerPolicy.allowRestart ? 'Restart' : '🔒 Restart'}</Text>
									</Pressable>
									<Pressable
										disabled={!device.online || !device.powerPolicy.allowShutdown}
										onPress={() => requestPower(device, 'shutdown')}
										style={[
											styles.powerBtn,
											{ backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed },
											(!device.online || !device.powerPolicy.allowShutdown) && styles.disabledBtn,
										]}
									>
										<Text style={[styles.powerBtnText, { color: palette.accentRed }]}>{device.powerPolicy.allowShutdown ? 'Off' : '🔒 Off'}</Text>
									</Pressable>
								</View>
							) : null}

							{host && (
								<View style={styles.shortcutRow}>
									<Pressable
										onPress={() => Linking.openURL(`ssh://${device.sshUser ? `${device.sshUser}@` : ''}${host}:${device.sshPort}`).catch(() => showToast('ok', `SSH: ssh ${host}`))}
										style={[styles.shortcutBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
									>
										<Text style={[styles.shortcutText, { color: palette.textMuted }]}>SSH ({host})</Text>
									</Pressable>
									<Pressable
										onPress={() => Linking.openURL(`rdp://${host}:${device.rdpPort}`).catch(() => showToast('ok', `RDP: ${host}:${device.rdpPort}`))}
										style={[styles.shortcutBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
									>
										<Text style={[styles.shortcutText, { color: palette.textMuted }]}>RDP</Text>
									</Pressable>
								</View>
							)}
						</View>
					);
				})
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
	center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
	activeFilterRow: {
		flexDirection: 'row',
		marginBottom: 12,
	},
	activeFilterPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 6,
	},
	activeFilterText: { fontSize: 12, fontWeight: '700' },
	emptyState: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 20,
		paddingVertical: 48,
	},
	emptyIconWrap: {
		marginBottom: 14,
	},
	emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
	emptySub: { fontSize: 12, marginTop: 6, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
	emptyActions: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
		gap: 10,
		marginTop: 20,
	},
	emptyPrimaryBtn: {
		borderRadius: RADII.control,
		paddingHorizontal: 16,
		paddingVertical: 11,
	},
	emptyPrimaryBtnText: { fontSize: 13, fontWeight: '800' },
	emptySecondaryBtn: {
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 16,
		paddingVertical: 11,
	},
	emptySecondaryBtnText: { fontSize: 13, fontWeight: '700' },
	card: {
		borderRadius: RADII.card,
		borderWidth: 1,
		padding: SPACING.md,
		marginBottom: 14,
	},
	cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
	titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	statusDot: { width: 8, height: 8, borderRadius: RADII.pill },
	deleteText: { fontSize: 16, paddingHorizontal: 6 },
	deviceName: { fontSize: 16, fontWeight: '800' },
	deviceSub: { fontSize: 12, marginTop: 2 },
	badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
	badge: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
	badgeText: { fontSize: 10, fontWeight: '700' },
	well: { borderRadius: RADII.control, borderWidth: 1, padding: 12, marginTop: 12 },
	metaText: { fontSize: 11 },
	telemetryText: { fontSize: 12, marginTop: 6, fontWeight: '700' },
	primaryBtn: {
		borderRadius: RADII.control,
		paddingVertical: 13,
		alignItems: 'center',
		marginTop: 12,
	},
	primaryBtnText: { fontSize: 14, fontWeight: '800' },
	powerRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
	powerBtn: {
		flex: 1,
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingVertical: 10,
		alignItems: 'center',
	},
	disabledBtn: { opacity: 0.4 },
	powerBtnText: { fontSize: 12, fontWeight: '700' },
	shortcutRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
	shortcutBtn: {
		flex: 1,
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingVertical: 8,
		alignItems: 'center',
	},
	shortcutText: { fontSize: 11, fontWeight: '700' },
});
