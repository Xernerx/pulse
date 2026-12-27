/** @format */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Cloud, ExternalLink } from 'lucide-react-native';
import type { DiscoveredLanDevice } from '@xernerx/pulse-shared';
import { DeviceTypeIcon, RadarIcon } from '../src/components/PulseIcons';
import { usePulseSidebar } from '../src/components/PulseSidebar';
import { usePulseI18n } from '../src/i18n';
import { inferDefaultSubnet, normalizeSubnetPrefix, scanLocalWifiSubnet, type LocalWifiHost } from '../src/lanScan';
import { usePulseSession } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

type ScanMode = 'local' | 'bridge';

export default function MobileScanScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { user, sites, devices, apiBaseUrl, client, addDevice, refresh } = usePulseSession();
	const { selectedSiteId: globalSiteId, showToast } = usePulseSidebar();

	const [scanMode, setScanMode] = useState<ScanMode>(user ? 'bridge' : 'local');

	// Local Wi-Fi scan state
	const inferredSubnet = useMemo(() => inferDefaultSubnet([...devices.map((d) => d.lanIp), apiBaseUrl]), [devices, apiBaseUrl]);
	const [subnetInput, setSubnetInput] = useState(inferredSubnet);
	const [localScanning, setLocalScanning] = useState(false);
	const [localProgress, setLocalProgress] = useState({ scanned: 0, total: 254 });
	const [localResults, setLocalResults] = useState<LocalWifiHost[]>([]);
	const [localScannedOnce, setLocalScannedOnce] = useState(false);
	const [editingIp, setEditingIp] = useState<string | null>(null);
	const [saveName, setSaveName] = useState('');
	const [saveMac, setSaveMac] = useState('');
	const abortRef = useRef<AbortController | null>(null);

	// Bridge scan state
	const initialSiteId = useMemo(() => {
		if (globalSiteId !== 'all' && sites.some((s) => s.id === globalSiteId)) return globalSiteId;
		return sites[0]?.id || '';
	}, [globalSiteId, sites]);

	const [scanSiteId, setScanSiteId] = useState(initialSiteId);
	const [bridgeScanning, setBridgeScanning] = useState(false);
	const [bridgeResults, setBridgeResults] = useState<DiscoveredLanDevice[]>([]);
	const [bridgeScannedOnce, setBridgeScannedOnce] = useState(false);

	useEffect(() => {
		if (globalSiteId !== 'all' && sites.some((s) => s.id === globalSiteId)) {
			setScanSiteId(globalSiteId);
		} else if (!scanSiteId && sites[0]?.id) {
			setScanSiteId(sites[0].id);
		}
	}, [globalSiteId, scanSiteId, sites]);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
		};
	}, []);

	const savedIps = useMemo(() => new Set(devices.map((d) => d.lanIp).filter(Boolean)), [devices]);

	const stopLocalScan = () => {
		abortRef.current?.abort();
		abortRef.current = null;
		setLocalScanning(false);
	};

	const handleLocalScan = async () => {
		const prefix = normalizeSubnetPrefix(subnetInput);
		if (!prefix) {
			showToast('err', 'Vul een geldig subnet in (bijv. 192.168.1).');
			return;
		}
		setSubnetInput(prefix);
		abortRef.current?.abort();
		const controller = new AbortController();
		abortRef.current = controller;

		setLocalScanning(true);
		setLocalScannedOnce(true);
		setLocalResults([]);
		setLocalProgress({ scanned: 0, total: 254 });
		setEditingIp(null);

		try {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
			const found = await scanLocalWifiSubnet({
				subnetPrefix: prefix,
				signal: controller.signal,
				onProgress: (scanned, total) => setLocalProgress({ scanned, total }),
				onFound: (host) => {
					setLocalResults((prev) => {
						if (prev.some((x) => x.ip === host.ip)) return prev;
						return [...prev, host].sort((a, b) => Number(a.ip.split('.')[3]) - Number(b.ip.split('.')[3]));
					});
				},
			});
			if (!controller.signal.aborted) {
				showToast('ok', `${found.length} ${found.length === 1 ? 'apparaat' : 'apparaten'} gevonden op ${prefix}.x`);
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Wi-Fi scan mislukt');
		} finally {
			if (abortRef.current === controller) {
				abortRef.current = null;
			}
			setLocalScanning(false);
		}
	};

	const openLocalSaveForm = (host: LocalWifiHost) => {
		setEditingIp(host.ip);
		const suffix = host.ip.split('.')[3];
		setSaveName(host.osHint === 'windows' ? `Windows PC (${suffix})` : `Host ${suffix}`);
		setSaveMac('');
	};

	const handleSaveLocalHost = async (host: LocalWifiHost) => {
		if (!saveName.trim() || !saveMac.trim()) {
			showToast('err', 'Vul een naam en MAC-adres in.');
			return;
		}
		try {
			await addDevice({
				siteId: scanSiteId || sites[0]?.id || 'local_site_home',
				name: saveName.trim(),
				macAddress: saveMac.trim(),
				lanIp: host.ip,
				deviceType: host.deviceTypeHint || 'other',
				os: host.osHint || 'unknown',
			});
			setEditingIp(null);
			setSaveName('');
			setSaveMac('');
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			showToast('ok', `${saveName.trim()} opgeslagen`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Ongeldig MAC-adres');
		}
	};

	const handleBridgeScan = async () => {
		if (!scanSiteId) {
			showToast('err', 'Maak eerst een Netwerk aan om te scannen.');
			return;
		}
		setBridgeScanning(true);
		setBridgeScannedOnce(true);
		setBridgeResults([]);
		try {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
			const res = await client.scanSite(scanSiteId);
			setBridgeResults(res.devices);
			showToast('ok', `${res.devices.length} ${res.devices.length === 1 ? 'apparaat' : 'apparaten'} gevonden`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Geen online bridge beschikbaar');
		} finally {
			setBridgeScanning(false);
		}
	};

	const handleSaveBridgeDevice = async (item: DiscoveredLanDevice) => {
		try {
			await client.createDevice({
				siteId: scanSiteId,
				name: item.hostname || `Device ${item.ip}`,
				hostname: item.hostname,
				kind: item.kind,
				deviceType: item.deviceTypeHint || 'other',
				os: item.osHint || 'unknown',
				osVersion: item.osVersionHint,
				consolePlatform: item.consolePlatformHint,
				macAddress: item.macAddress,
				lanIp: item.ip,
				sshPort: 22,
				rdpPort: 3389,
			});
			setBridgeResults((prev) => prev.map((x) => (x.macAddress === item.macAddress ? { ...x, alreadySaved: true } : x)));
			await refresh();
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			showToast('ok', 'Apparaat opgeslagen');
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Opslaan mislukt');
		}
	};

	const progressPercent = Math.round((localProgress.scanned / localProgress.total) * 100);

	return (
		<ScrollView style={[styles.root, { backgroundColor: palette.background }]} contentContainerStyle={styles.content}>
			{/* Mode Switch: Local Wi-Fi vs Remote Bridge */}
			<View style={[styles.switchRow, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
				<Pressable
					onPress={() => {
						void Haptics.selectionAsync().catch(() => {});
						setScanMode('local');
					}}
					style={[styles.switchBtn, scanMode === 'local' && { backgroundColor: palette.accent }]}
				>
					<Text style={[styles.switchText, { color: scanMode === 'local' ? palette.accentContrast : palette.textMuted }]}>{t('scanner.localLan')}</Text>
				</Pressable>
				<Pressable
					onPress={() => {
						void Haptics.selectionAsync().catch(() => {});
						setScanMode('bridge');
					}}
					style={[styles.switchBtn, scanMode === 'bridge' && { backgroundColor: palette.accent }]}
				>
					<Text style={[styles.switchText, { color: scanMode === 'bridge' ? palette.accentContrast : palette.textMuted }]}>{t('scanner.remoteBridge')}</Text>
				</Pressable>
			</View>

			{scanMode === 'local' ? (
				<>
					<View style={styles.subnetRow}>
						<View style={[styles.subnetInputWrap, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
							<TextInput
								value={subnetInput}
								onChangeText={setSubnetInput}
								placeholder="192.168.1"
								placeholderTextColor={palette.textMuted}
								keyboardType="numbers-and-punctuation"
								editable={!localScanning}
								style={[styles.subnetInput, { color: palette.text, fontFamily: FONTS.mono }]}
							/>
							<Text style={[styles.subnetSuffix, { color: palette.textMuted, fontFamily: FONTS.mono }]}>.1–254</Text>
						</View>

						{localScanning ? (
							<Pressable onPress={stopLocalScan} style={[styles.inlineScanBtn, { backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed }]}>
								<Text style={[styles.inlineScanBtnText, { color: palette.accentRed }]}>Stop</Text>
							</Pressable>
						) : (
							<Pressable onPress={handleLocalScan} style={[styles.inlineScanBtn, { backgroundColor: palette.accent, borderColor: palette.accent }]}>
								<Text style={[styles.inlineScanBtnText, { color: palette.accentContrast }]}>Scan</Text>
							</Pressable>
						)}
					</View>

					{localScanning && (
						<View style={styles.progressWrap}>
							<View style={[styles.progressTrack, { backgroundColor: palette.cardSurface }]}>
								<View style={[styles.progressFill, { width: `${progressPercent}%`, backgroundColor: palette.accent }]} />
							</View>
							<Text style={[styles.progressLabel, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
								{localProgress.scanned}/{localProgress.total} ({progressPercent}%)
							</Text>
						</View>
					)}

					{localResults.length === 0 ? (
						<View style={styles.emptyState}>
							<View style={styles.emptyIconWrap}>
								<RadarIcon size={36} color={palette.accent} />
							</View>
							<Text style={[styles.emptyTitle, { color: palette.text }]}>
								{localScanning ? t('scanner.emptyScanningTitle') : localScannedOnce ? 'Geen apparaten gevonden' : t('scanner.emptyTitle')}
							</Text>
							<Text style={[styles.emptySub, { color: palette.textMuted }]}>
								{localScannedOnce ? 'Controleer of je op Wi-Fi zit en het juiste subnet hebt ingevuld (bijv. 192.168.1).' : t('scanner.emptyBody')}
							</Text>
						</View>
					) : (
						localResults.map((host) => {
							const alreadySaved = savedIps.has(host.ip);
							const isEditing = editingIp === host.ip;
							return (
								<View key={host.ip} style={[styles.resultCardWrap, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
									<View style={styles.resultRow}>
										<View style={{ flex: 1 }}>
											<Text style={[styles.itemName, { color: palette.text, fontFamily: FONTS.mono }]}>{host.ip}</Text>
											<Text style={[styles.itemMeta, { color: palette.textMuted }]}>
												{host.label} • {host.latencyMs}ms
											</Text>
										</View>
										<Pressable
											onPress={() => void Linking.openURL(`http://${host.ip}`).catch(() => {})}
											style={{
												flexDirection: 'row',
												alignItems: 'center',
												gap: 4,
												paddingHorizontal: 9,
												paddingVertical: 6,
												borderRadius: 999,
												borderWidth: 1,
												borderColor: palette.accentBorder,
												backgroundColor: palette.accentSoft,
											}}
										>
											<Text style={{ fontSize: 11, fontWeight: '700', color: palette.accentReadable }}>Web</Text>
											<ExternalLink size={11} color={palette.accentReadable} strokeWidth={2.2} />
										</Pressable>
										{alreadySaved ? (
											<Text style={[styles.savedLabel, { color: palette.accentGreen }]}>Opgeslagen</Text>
										) : (
											<Pressable
												onPress={() => (isEditing ? setEditingIp(null) : openLocalSaveForm(host))}
												style={[styles.addBtn, { backgroundColor: isEditing ? palette.wellSurface : palette.accent }]}
											>
												<Text style={[styles.addBtnText, { color: isEditing ? palette.textMuted : palette.accentContrast }]}>{isEditing ? 'Sluit' : t('scanner.addBtn')}</Text>
											</Pressable>
										)}
									</View>

									{isEditing && (
										<View style={[styles.inlineSaveBox, { borderTopColor: palette.borderSubtle }]}>
											<Text style={[styles.macHint, { color: palette.textMuted }]}>iOS en Android verbergen MAC-adressen op Wi-Fi — vul het MAC-adres in voor Wake-on-LAN.</Text>
											<TextInput
												value={saveName}
												onChangeText={setSaveName}
												placeholder="Apparaatnaam"
												placeholderTextColor={palette.textMuted}
												style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text }]}
											/>
											<TextInput
												value={saveMac}
												onChangeText={setSaveMac}
												autoCapitalize="characters"
												placeholder="MAC-adres (C8:7F:54:CE:8B:4F)"
												placeholderTextColor={palette.textMuted}
												style={[
													styles.input,
													{
														backgroundColor: palette.wellSurface,
														borderColor: palette.borderSubtle,
														color: palette.text,
														fontFamily: FONTS.mono,
													},
												]}
											/>
											<Pressable onPress={() => handleSaveLocalHost(host)} style={[styles.saveConfirmBtn, { backgroundColor: palette.accent }]}>
												<Text style={[styles.scanBtnText, { color: palette.accentContrast }]}>{t('common.save')}</Text>
											</Pressable>
										</View>
									)}
								</View>
							);
						})
					)}
				</>
			) : !user ? (
				<View style={styles.emptyState}>
					<View style={styles.emptyIconWrap}>
						<RadarIcon size={36} color={palette.accent} />
					</View>
					<Text style={[styles.emptyTitle, { color: palette.text }]}>{t('scanner.remoteBridge')}</Text>
					<Text style={[styles.emptySub, { color: palette.textMuted }]}>
						Een Pulse bridge op je PC of server leest ARP/MAC-adressen en hostnames automatisch uit — ook via 4G/5G. Koppel Cloud Sync om een bridge te scannen.
					</Text>
					<Pressable onPress={() => router.push('/(auth)/login')} style={[styles.connectBtn, { backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
						<Cloud size={14} color={palette.accentContrast} strokeWidth={2.1} />
						<Text style={[styles.scanBtnText, { color: palette.accentContrast }]}>{t('nav.connectCloud')}</Text>
					</Pressable>
				</View>
			) : (
				<>
					{sites.length > 1 && (
						<ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.siteRow}>
							{sites.map((s) => {
								const active = scanSiteId === s.id;
								return (
									<Pressable
										key={s.id}
										onPress={() => setScanSiteId(s.id)}
										style={[
											styles.chip,
											{
												backgroundColor: active ? palette.accent : palette.cardSurface,
												borderColor: active ? palette.accent : palette.borderSubtle,
											},
										]}
									>
										<Text style={[styles.chipText, { color: active ? palette.accentContrast : palette.textMuted }]}>{s.name}</Text>
									</Pressable>
								);
							})}
						</ScrollView>
					)}

					<Pressable onPress={handleBridgeScan} disabled={bridgeScanning} style={[styles.scanBtn, { backgroundColor: palette.accent }]}>
						{bridgeScanning ? <ActivityIndicator color={palette.accentContrast} /> : <Text style={[styles.scanBtnText, { color: palette.accentContrast }]}>{t('scanner.startScan')}</Text>}
					</Pressable>

					{bridgeResults.length === 0 ? (
						<View style={styles.emptyState}>
							<View style={styles.emptyIconWrap}>
								<RadarIcon size={36} color={palette.accent} />
							</View>
							<Text style={[styles.emptyTitle, { color: palette.text }]}>
								{bridgeScanning ? t('scanner.emptyScanningTitle') : bridgeScannedOnce ? 'Geen apparaten gevonden' : t('scanner.emptyTitle')}
							</Text>
							<Text style={[styles.emptySub, { color: palette.textMuted }]}>{bridgeScanning ? t('scanner.emptyScanningBody') : t('scanner.emptyBody')}</Text>
						</View>
					) : (
						bridgeResults.map((item) => {
							const webServices = (item.services || []).filter((s) => Boolean(s.url));
							return (
								<View key={item.macAddress} style={[styles.resultCardWrap, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
									<View style={styles.resultRow}>
										<View
											style={{ marginRight: 10, width: 30, height: 30, borderRadius: 10, backgroundColor: palette.wellSurface, alignItems: 'center', justifyContent: 'center' }}
										>
											<DeviceTypeIcon type={item.deviceTypeHint || 'other'} size={15} color={palette.accent} />
										</View>
										<View style={{ flex: 1 }}>
											<Text style={[styles.itemName, { color: palette.text }]}>
												{item.hostname || item.ip}{' '}
												<Text style={{ color: palette.accentReadable, fontSize: 11 }}>[{item.kind === 'managed' ? t('devices.withApp') : t('devices.generic')}]</Text>
											</Text>
											<Text style={[styles.itemMeta, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
												{item.ip} • {item.osVersionHint || item.deviceTypeHint || 'other'}
											</Text>
										</View>
										{item.alreadySaved ? (
											<Text style={[styles.savedLabel, { color: palette.accentGreen }]}>Opgeslagen</Text>
										) : (
											<Pressable onPress={() => handleSaveBridgeDevice(item)} style={[styles.addBtn, { backgroundColor: palette.accent }]}>
												<Text style={[styles.addBtnText, { color: palette.accentContrast }]}>{t('scanner.addBtn')}</Text>
											</Pressable>
										)}
									</View>
									{webServices.length > 0 && (
										<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: palette.borderSubtle }}>
											{webServices.map((svc) => (
												<Pressable
													key={`${svc.protocol}-${svc.port}`}
													onPress={() => svc.url && void Linking.openURL(svc.url)}
													style={{
														flexDirection: 'row',
														alignItems: 'center',
														gap: 4,
														paddingHorizontal: 10,
														paddingVertical: 4,
														borderRadius: 999,
														borderWidth: 1,
														borderColor: palette.accent,
														backgroundColor: palette.accentSoft,
													}}
												>
													<Text style={{ fontSize: 11, fontWeight: '700', color: palette.accentReadable }}>{svc.label}</Text>
													<ExternalLink size={11} color={palette.accentReadable} strokeWidth={2.2} />
												</Pressable>
											))}
										</View>
									)}
								</View>
							);
						})
					)}
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	content: { flexGrow: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.xs, paddingBottom: 44 },
	switchRow: {
		flexDirection: 'row',
		borderRadius: RADII.control,
		borderWidth: 1,
		padding: 4,
		marginBottom: 14,
	},
	switchBtn: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: RADII.row },
	switchText: { fontSize: 13, fontWeight: '700' },
	subnetRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
	subnetInputWrap: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 14,
		height: 44,
	},
	subnetInput: { flex: 1, fontSize: 14, fontWeight: '600' },
	subnetSuffix: { fontSize: 12 },
	inlineScanBtn: {
		height: 44,
		paddingHorizontal: 20,
		borderRadius: RADII.control,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	inlineScanBtnText: { fontSize: 13, fontWeight: '800' },
	progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
	progressTrack: { flex: 1, height: 6, borderRadius: RADII.pill, overflow: 'hidden' },
	progressFill: { height: '100%', borderRadius: RADII.pill },
	progressLabel: { fontSize: 11 },
	emptyState: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 24,
		paddingVertical: 48,
	},
	emptyIconWrap: { marginBottom: 14 },
	emptyTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
	emptySub: { fontSize: 12, marginTop: 8, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
	connectBtn: {
		marginTop: 18,
		borderRadius: RADII.control,
		paddingHorizontal: 20,
		paddingVertical: 12,
	},
	siteRow: { marginBottom: 12, flexGrow: 0 },
	chip: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, marginRight: 8 },
	chipText: { fontSize: 12, fontWeight: '700' },
	scanBtn: { borderRadius: RADII.control, paddingVertical: 13, alignItems: 'center', marginBottom: 16 },
	scanBtnText: { fontSize: 14, fontWeight: '800' },
	resultCardWrap: {
		borderWidth: 1,
		borderRadius: RADII.card,
		padding: 14,
		marginBottom: 10,
	},
	resultRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	inlineSaveBox: {
		marginTop: 12,
		paddingTop: 12,
		borderTopWidth: 1,
	},
	macHint: { fontSize: 11, lineHeight: 16, marginBottom: 10 },
	input: {
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 9,
		fontSize: 13,
		marginBottom: 8,
	},
	saveConfirmBtn: {
		borderRadius: RADII.control,
		paddingVertical: 11,
		alignItems: 'center',
		marginTop: 2,
	},
	resultCard: {
		flexDirection: 'row',
		alignItems: 'center',
		borderWidth: 1,
		borderRadius: RADII.card,
		padding: 14,
		marginBottom: 10,
		gap: 10,
	},
	itemName: { fontSize: 14, fontWeight: '800' },
	itemMeta: { fontSize: 11, marginTop: 2 },
	savedLabel: { fontSize: 12, fontWeight: '700' },
	addBtn: { borderRadius: RADII.pill, paddingHorizontal: 14, paddingVertical: 8 },
	addBtnText: { fontSize: 12, fontWeight: '800' },
});
