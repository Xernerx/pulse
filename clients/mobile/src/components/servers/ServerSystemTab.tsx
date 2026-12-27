/** @format */

import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Cloud, Download, HardDrive, Radio, RefreshCw, Trash2 } from 'lucide-react-native';
import { FONTS, RADII } from '../../theme/tokens';
import { useXernerxTheme } from '../../theme/ThemeProvider';
import {
	formatBytesCompact,
	formatUptime,
	type CloudflareStatusSnapshot,
	type CombinedServerItem,
	type PanelApiCaller,
	type PanelUpdateInfo,
	type RemoteDockerImage,
	type RemoteDockerVolume,
	type ServerSystemInfo,
} from './types';

interface ServerSystemTabProps {
	server: CombinedServerItem;
	systemInfo: ServerSystemInfo | null;
	updateInfo: PanelUpdateInfo | null;
	cfStatus: CloudflareStatusSnapshot | null;
	images: RemoteDockerImage[];
	volumes: RemoteDockerVolume[];
	callPanelApi: PanelApiCaller;
	onRefreshAll: () => Promise<void>;
	onCheckUpdate: () => Promise<void>;
	showToast: (type: 'ok' | 'err' | 'pending', text: string) => void;
}

export function ServerSystemTab({ server, systemInfo, updateInfo, cfStatus, images, volumes, callPanelApi, onRefreshAll, onCheckUpdate, showToast }: ServerSystemTabProps) {
	const { palette } = useXernerxTheme();
	const [busyKey, setBusyKey] = useState<string | null>(null);

	const runAction = async (key: string, fn: () => Promise<void>) => {
		setBusyKey(key);
		try {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
			await fn();
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Actie mislukt');
		} finally {
			setBusyKey(null);
		}
	};

	const totalImagesBytes = images.reduce((acc, img) => acc + (img.size || 0), 0);
	const headless = systemInfo?.headless;
	const host = systemInfo?.host;
	const docker = systemInfo?.docker;

	return (
		<View>
			{/* Xernerx Panel Updates */}
			<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: updateInfo?.updateAvailable ? palette.accentBorder : palette.borderSubtle }]}>
				<View style={styles.cardHeader}>
					<View style={{ flex: 1 }}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
							<Download size={15} color={palette.accentReadable} strokeWidth={2.2} />
							<Text style={[styles.cardTitle, { color: palette.text }]}>Xernerx Panel Updates</Text>
						</View>
						<Text style={[styles.monoSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
							v{updateInfo?.currentVersion || systemInfo?.version || '0.1.0'}
							{updateInfo?.currentCommit ? ` (${updateInfo.currentCommit})` : ''}
							{updateInfo?.latestCommit && updateInfo.latestCommit !== updateInfo.currentCommit ? ` → ${updateInfo.latestCommit}` : ''}
						</Text>
					</View>
					<View
						style={[
							styles.pill,
							{
								backgroundColor: updateInfo?.updating ? palette.accentOrangeSoft : updateInfo?.updateAvailable ? palette.accentSoft : palette.accentGreenSoft,
								borderColor: updateInfo?.updating ? palette.accentOrange : updateInfo?.updateAvailable ? palette.accentBorder : palette.accentGreen,
							},
						]}
					>
						<Text
							style={[
								styles.pillText,
								{
									color: updateInfo?.updating ? palette.accentOrange : updateInfo?.updateAvailable ? palette.accentReadable : palette.accentGreen,
								},
							]}
						>
							{updateInfo?.updating
								? 'Updating...'
								: updateInfo?.updateAvailable
									? `${updateInfo.behindCount || 1} update${(updateInfo.behindCount || 1) === 1 ? '' : 's'}`
									: 'Up to date'}
						</Text>
					</View>
				</View>

				{updateInfo?.latestCommitMessage && updateInfo.updateAvailable ? (
					<Text numberOfLines={2} style={[styles.monoNote, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
						Latest: {updateInfo.latestCommitMessage}
					</Text>
				) : null}

				<View style={styles.btnRow}>
					<Pressable
						disabled={busyKey !== null}
						onPress={() => void runAction('check-update', onCheckUpdate)}
						style={[styles.btn, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
					>
						<RefreshCw size={12} color={palette.text} strokeWidth={2} />
						<Text style={[styles.btnText, { color: palette.text }]}>{busyKey === 'check-update' ? 'Checking...' : 'Check Updates'}</Text>
					</Pressable>
					{updateInfo?.canSelfUpdate && (
						<Pressable
							disabled={busyKey !== null || updateInfo.updating}
							onPress={() =>
								void runAction('apply-update', async () => {
									const res = await callPanelApi<{ ok?: boolean; message?: string }>(server, 'POST', '/api/v1/system/update', {
										force: !updateInfo.updateAvailable,
									});
									showToast(res.ok === false ? 'err' : 'ok', res.message || 'Panel update gestart...');
									setTimeout(() => void onRefreshAll(), 3500);
								})
							}
							style={[
								styles.btn,
								{
									backgroundColor: updateInfo.updateAvailable ? palette.accent : palette.wellSurface,
									borderColor: updateInfo.updateAvailable ? palette.accent : palette.borderSubtle,
								},
							]}
						>
							<Text style={[styles.btnText, { color: updateInfo.updateAvailable ? palette.accentContrast : palette.text }]}>
								{busyKey === 'apply-update' ? 'Starten...' : updateInfo.updateAvailable ? 'Update Now' : 'Pull & Rebuild'}
							</Text>
						</Pressable>
					)}
				</View>
			</View>

			{/* Cloudflare Tunnel */}
			{cfStatus && (
				<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
					<View style={styles.cardHeader}>
						<View style={{ flex: 1 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
								<Cloud size={15} color={palette.accentReadable} strokeWidth={2.2} />
								<Text style={[styles.cardTitle, { color: palette.text }]}>Cloudflare Tunnel</Text>
							</View>
							<Text style={[styles.monoSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
								{cfStatus.configured ? cfStatus.tunnelName || cfStatus.tunnelId || 'Configured' : 'Not configured'}
								{cfStatus.defaultZoneName ? ` · ${cfStatus.defaultZoneName}` : ''}
							</Text>
						</View>
						<View
							style={[
								styles.pill,
								{
									backgroundColor:
										cfStatus.configured && cfStatus.containerStatus === 'running' ? palette.accentGreenSoft : cfStatus.configured ? palette.accentOrangeSoft : palette.wellSurface,
									borderColor:
										cfStatus.configured && cfStatus.containerStatus === 'running' ? palette.accentGreen : cfStatus.configured ? palette.accentOrange : palette.borderSubtle,
								},
							]}
						>
							<Text
								style={[
									styles.pillText,
									{
										color: cfStatus.configured && cfStatus.containerStatus === 'running' ? palette.accentGreen : cfStatus.configured ? palette.accentOrange : palette.textMuted,
									},
								]}
							>
								{cfStatus.configured ? cfStatus.containerStatus || 'configured' : 'Off'}
							</Text>
						</View>
					</View>

					{cfStatus.configured && (
						<View style={styles.btnRow}>
							<Pressable
								disabled={busyKey !== null}
								onPress={() =>
									void runAction('cf-sync', async () => {
										await callPanelApi(server, 'POST', '/api/v1/cloudflare/tunnel/sync', {});
										showToast('ok', 'Cloudflare Tunnel ingress gesynct');
										await onRefreshAll();
									})
								}
								style={[styles.btn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
							>
								<Text style={[styles.btnText, { color: palette.text }]}>{busyKey === 'cf-sync' ? '...' : 'Sync Ingress'}</Text>
							</Pressable>
							<Pressable
								disabled={busyKey !== null}
								onPress={() =>
									void runAction('cf-restart', async () => {
										await callPanelApi(server, 'POST', '/api/v1/cloudflare/tunnel/restart', {});
										showToast('ok', 'Cloudflare Tunnel herstart');
										await onRefreshAll();
									})
								}
								style={[styles.btn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
							>
								<Text style={[styles.btnText, { color: palette.text }]}>{busyKey === 'cf-restart' ? '...' : 'Restart Tunnel'}</Text>
							</Pressable>
						</View>
					)}
				</View>
			)}

			{/* Pulse Headless Companion (:4050) */}
			{headless && (
				<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
					<View style={styles.cardHeader}>
						<View style={{ flex: 1 }}>
							<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
								<Radio size={15} color={palette.accentReadable} strokeWidth={2.2} />
								<Text style={[styles.cardTitle, { color: palette.text }]}>Pulse Headless (:{headless.port ?? 4050})</Text>
							</View>
							<Text style={[styles.monoSub, { color: palette.textMuted, fontFamily: FONTS.mono }]}>WOL-bridge &amp; LAN scanner ({headless.mode || 'managed'})</Text>
						</View>
						<View
							style={[
								styles.pill,
								{
									backgroundColor: headless.state === 'running' ? palette.accentGreenSoft : palette.wellSurface,
									borderColor: headless.state === 'running' ? palette.accentGreen : palette.borderSubtle,
								},
							]}
						>
							<Text style={[styles.pillText, { color: headless.state === 'running' ? palette.accentGreen : palette.textMuted }]}>{headless.state || 'unknown'}</Text>
						</View>
					</View>

					<View style={styles.btnRow}>
						<Pressable
							disabled={busyKey !== null}
							onPress={() =>
								void runAction('headless-restart', async () => {
									await callPanelApi(server, 'POST', '/api/v1/pulse/headless/restart', {});
									showToast('ok', 'Pulse Headless wordt herstart...');
									setTimeout(() => void onRefreshAll(), 1500);
								})
							}
							style={[styles.btn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
						>
							<Text style={[styles.btnText, { color: palette.text }]}>{busyKey === 'headless-restart' ? '...' : 'Restart :4050'}</Text>
						</Pressable>
					</View>
				</View>
			)}

			{/* Docker Resources & Maintenance */}
			<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
				<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
					<HardDrive size={15} color={palette.accentReadable} strokeWidth={2.2} />
					<Text style={[styles.cardTitle, { color: palette.text }]}>Docker &amp; Host</Text>
				</View>
				<View style={styles.specGrid}>
					<View style={[styles.specBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.specLabel, { color: palette.textMuted }]}>IMAGES</Text>
						<Text style={[styles.specVal, { color: palette.text, fontFamily: FONTS.mono }]}>
							{images.length} ({formatBytesCompact(totalImagesBytes)})
						</Text>
					</View>
					<View style={[styles.specBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.specLabel, { color: palette.textMuted }]}>VOLUMES</Text>
						<Text style={[styles.specVal, { color: palette.text, fontFamily: FONTS.mono }]}>{volumes.length}</Text>
					</View>
					<View style={[styles.specBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.specLabel, { color: palette.textMuted }]}>UPTIME</Text>
						<Text style={[styles.specVal, { color: palette.text, fontFamily: FONTS.mono }]}>{formatUptime(host?.uptimeSeconds)}</Text>
					</View>
					<View style={[styles.specBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.specLabel, { color: palette.textMuted }]}>DOCKER</Text>
						<Text style={[styles.specVal, { color: docker?.connected ? palette.accentGreen : palette.accentRed, fontFamily: FONTS.mono }]}>
							{docker?.serverVersion || (docker?.connected ? 'Connected' : 'Offline')}
						</Text>
					</View>
				</View>

				{host && (
					<Text style={[styles.monoNote, { color: palette.textMuted, fontFamily: FONTS.mono, marginTop: 8 }]}>
						{host.platform}/{host.arch} · {host.cpus || '?'} cores
						{host.loadAvg?.length ? ` · load ${host.loadAvg.map((n) => n.toFixed(2)).join(' ')}` : ''}
					</Text>
				)}

				<View style={styles.btnRow}>
					<Pressable
						disabled={busyKey !== null}
						onPress={() => {
							Alert.alert('Ongebruikte images opruimen?', 'Alle ongebruikte Docker images worden verwijderd om schijfruimte vrij te maken.', [
								{ text: 'Annuleren', style: 'cancel' },
								{
									text: 'Prune Images',
									style: 'destructive',
									onPress: () =>
										void runAction('prune-images', async () => {
											const res = await callPanelApi<{ spaceReclaimed?: number }>(server, 'POST', '/api/v1/images/prune', {});
											showToast('ok', `Opgeruimd: ${formatBytesCompact(res.spaceReclaimed)} vrijgemaakt`);
											await onRefreshAll();
										}),
								},
							]);
						}}
						style={[styles.btn, { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed }]}
					>
						<Trash2 size={12} color={palette.accentRed} strokeWidth={2} />
						<Text style={[styles.btnText, { color: palette.accentRed }]}>{busyKey === 'prune-images' ? 'Opruimen...' : 'Prune Unused Images'}</Text>
					</Pressable>
				</View>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	card: { borderRadius: RADII.card, borderWidth: 1, padding: 14, marginBottom: 12 },
	cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
	cardTitle: { fontSize: 15, fontWeight: '800' },
	monoSub: { fontSize: 11, marginTop: 2 },
	monoNote: { fontSize: 11, marginTop: 6 },
	pill: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
	pillText: { fontSize: 10, fontWeight: '800' },
	btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
	btn: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 8 },
	btnText: { fontSize: 11, fontWeight: '800' },
	specGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	specBox: { width: '48%', flexGrow: 1, borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
	specLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
	specVal: { fontSize: 12, fontWeight: '800', marginTop: 2 },
});
