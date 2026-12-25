/** @format */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import type { DeviceOs, DeviceType, DiscoveredLanDevice } from '@xernerx/pulse-shared';
import { PulseToast } from '../src/components/PulseUi';
import { inferDefaultSubnet, normalizeSubnetPrefix, scanLocalWifiSubnet, type LocalWifiHost } from '../src/lanScan';
import { usePulseSession } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

type ScanMode = 'local' | 'bridge';

const TYPE_OPTIONS: DeviceType[] = ['workstation', 'server', 'desktop', 'nas', 'other'];
const OS_OPTIONS: DeviceOs[] = ['windows', 'linux', 'macos', 'unknown'];

export default function MobileScanScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { user, sites, devices, apiBaseUrl, client, addDevice, refresh } = usePulseSession();

	const [scanMode, setScanMode] = useState<ScanMode>(user ? 'bridge' : 'local');
	const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
	const [selectedSiteId, setSelectedSiteId] = useState(sites[0]?.id || '');
	const [bridgeScanning, setBridgeScanning] = useState(false);
	const [bridgeResults, setBridgeResults] = useState<DiscoveredLanDevice[]>([]);
	const [selectedType, setSelectedType] = useState<DeviceType>('workstation');
	const [selectedOs, setSelectedOs] = useState<DeviceOs>('windows');

	useEffect(() => {
		if (!selectedSiteId && sites[0]?.id) {
			setSelectedSiteId(sites[0].id);
		}
	}, [selectedSiteId, sites]);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
		};
	}, []);

	const savedIps = useMemo(() => new Set(devices.map((d) => d.lanIp).filter(Boolean)), [devices]);

	const showToast = (type: 'ok' | 'err', text: string) => {
		setToast({ type, text });
		setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 4000);
	};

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
				showToast('ok', `${found.length} apparaat/apparaten gevonden op ${prefix}.x`);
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
				siteId: selectedSiteId || sites[0]?.id || 'local_site_home',
				name: saveName.trim(),
				macAddress: saveMac.trim(),
				lanIp: host.ip,
				deviceType: host.deviceTypeHint || selectedType,
				os: host.osHint || (selectedOs === 'unknown' ? 'windows' : selectedOs),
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
		if (!selectedSiteId) {
			showToast('err', 'Maak eerst een Site aan om te scannen.');
			return;
		}
		setBridgeScanning(true);
		setBridgeResults([]);
		try {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
			const res = await client.scanSite(selectedSiteId);
			setBridgeResults(res.devices);
			showToast('ok', `${res.devices.length} apparaat/apparaten gevonden via Bridge`);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Geen online bridge beschikbaar');
		} finally {
			setBridgeScanning(false);
		}
	};

	const handleSaveBridgeDevice = async (item: DiscoveredLanDevice) => {
		try {
			await client.createDevice({
				siteId: selectedSiteId,
				name: item.hostname || `Device ${item.ip}`,
				hostname: item.hostname,
				kind: item.kind,
				deviceType: item.deviceTypeHint || selectedType,
				os: item.osHint && item.osHint !== 'unknown' ? item.osHint : selectedOs,
				osVersion: item.osVersionHint,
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
			<PulseToast toast={toast} />

			{/* Mode Switch: Direct Local Wi-Fi vs Pulse Bridge */}
			<View style={[styles.switchRow, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
				<Pressable
					onPress={() => {
						void Haptics.selectionAsync().catch(() => {});
						setScanMode('local');
					}}
					style={[styles.switchBtn, scanMode === 'local' && { backgroundColor: palette.accent }]}
				>
					<Text style={[styles.switchText, { color: scanMode === 'local' ? palette.accentContrast : palette.textMuted }]}>Lokaal (Wi-Fi)</Text>
				</Pressable>
				<Pressable
					onPress={() => {
						void Haptics.selectionAsync().catch(() => {});
						setScanMode('bridge');
					}}
					style={[styles.switchBtn, scanMode === 'bridge' && { backgroundColor: palette.accent }]}
				>
					<Text style={[styles.switchText, { color: scanMode === 'bridge' ? palette.accentContrast : palette.textMuted }]}>Via Bridge</Text>
				</Pressable>
			</View>

			{scanMode === 'local' ? (
				<>
					<Text style={[styles.subLabel, { color: palette.textMuted }]}>Scant direct vanaf dit toestel over Wi-Fi (geen account nodig).</Text>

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
							<Text style={[styles.emptyTitle, { color: palette.text }]}>
								{localScanning ? 'Netwerk wordt gescand...' : localScannedOnce ? 'Geen apparaten gevonden' : 'Scan je lokale Wi-Fi netwerk'}
							</Text>
							<Text style={[styles.emptySub, { color: palette.textMuted }]}>
								{localScannedOnce
									? 'Controleer of je op Wi-Fi zit en het juiste subnet hebt ingevuld (bijv. 192.168.1 of 192.168.0).'
									: 'Vindt actieve apparaten direct op je Wi-Fi. Wil je ook automatisch MAC-adressen en hostnames uitlezen? Gebruik dan Via Bridge.'}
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
										{alreadySaved ? (
											<Text style={[styles.savedLabel, { color: palette.accentGreen }]}>Opgeslagen</Text>
										) : (
											<Pressable
												onPress={() => (isEditing ? setEditingIp(null) : openLocalSaveForm(host))}
												style={[styles.addBtn, { backgroundColor: isEditing ? palette.wellSurface : palette.accent }]}
											>
												<Text style={[styles.addBtnText, { color: isEditing ? palette.textMuted : palette.accentContrast }]}>{isEditing ? 'Sluit' : '+ Opslaan'}</Text>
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
												<Text style={[styles.scanBtnText, { color: palette.accentContrast }]}>Opslaan</Text>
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
					<Text style={[styles.emptyTitle, { color: palette.text }]}>Scan via Pulse Bridge</Text>
					<Text style={[styles.emptySub, { color: palette.textMuted }]}>
						Een Pulse Desktop of Headless bridge op je PC/server kan ARP/MAC-adressen en hostnames automatisch uitlezen — ook op afstand via 4G/5G. Koppel Cloud Sync om je bridge aan te
						sturen.
					</Text>
					<Pressable onPress={() => router.push('/(auth)/login')} style={[styles.connectBtn, { backgroundColor: palette.accent }]}>
						<Text style={[styles.scanBtnText, { color: palette.accentContrast }]}>☁ Cloud Sync koppelen</Text>
					</Pressable>
				</View>
			) : (
				<>
					<Text style={[styles.title, { color: palette.text }]}>Kies Site voor Bridge LAN Scan</Text>
					<ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row}>
						{sites.map((s) => {
							const active = selectedSiteId === s.id;
							return (
								<Pressable
									key={s.id}
									onPress={() => setSelectedSiteId(s.id)}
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

					<Text style={[styles.subLabel, { color: palette.textMuted }]}>Standaard Type &amp; OS voor Generic toevoegingen:</Text>
					<View style={styles.rowWrap}>
						{TYPE_OPTIONS.map((t) => {
							const active = selectedType === t;
							return (
								<Pressable
									key={t}
									onPress={() => setSelectedType(t)}
									style={[
										styles.miniChip,
										{
											backgroundColor: active ? palette.accent : palette.cardSurface,
											borderColor: active ? palette.accent : palette.borderSubtle,
										},
									]}
								>
									<Text style={[styles.chipText, { color: active ? palette.accentContrast : palette.textMuted }]}>{t}</Text>
								</Pressable>
							);
						})}
					</View>
					<View style={styles.rowWrap}>
						{OS_OPTIONS.map((o) => {
							const active = selectedOs === o;
							return (
								<Pressable
									key={o}
									onPress={() => setSelectedOs(o)}
									style={[
										styles.miniChip,
										{
											backgroundColor: active ? palette.accent : palette.cardSurface,
											borderColor: active ? palette.accent : palette.borderSubtle,
										},
									]}
								>
									<Text style={[styles.chipText, { color: active ? palette.accentContrast : palette.textMuted }]}>{o}</Text>
								</Pressable>
							);
						})}
					</View>

					<Pressable onPress={handleBridgeScan} disabled={bridgeScanning} style={[styles.scanBtn, { backgroundColor: palette.accent }]}>
						{bridgeScanning ? <ActivityIndicator color={palette.accentContrast} /> : <Text style={[styles.scanBtnText, { color: palette.accentContrast }]}>📡 Start Bridge LAN Scan</Text>}
					</Pressable>

					{bridgeResults.map((item) => (
						<View key={item.macAddress} style={[styles.resultCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
							<View style={{ flex: 1 }}>
								<Text style={[styles.itemName, { color: palette.text }]}>
									{item.hostname || item.ip} <Text style={{ color: palette.accentReadable, fontSize: 11 }}>[{item.kind === 'managed' ? 'Met App' : 'Generic'}]</Text>
								</Text>
								<Text style={[styles.itemMeta, { color: palette.textMuted, fontFamily: FONTS.mono }]}>
									{item.ip} • {item.macAddress}
								</Text>
								{item.osHint && item.osHint !== 'unknown' && (
									<Text style={[styles.itemHint, { color: palette.textMuted }]}>
										Hint: {item.deviceTypeHint || 'other'} / {item.osVersionHint || item.osHint}
									</Text>
								)}
							</View>
							{item.alreadySaved ? (
								<Text style={[styles.savedLabel, { color: palette.accentGreen }]}>Opgeslagen</Text>
							) : (
								<Pressable onPress={() => handleSaveBridgeDevice(item)} style={[styles.addBtn, { backgroundColor: palette.accent }]}>
									<Text style={[styles.addBtnText, { color: palette.accentContrast }]}>+ Opslaan</Text>
								</Pressable>
							)}
						</View>
					))}
				</>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	content: { flexGrow: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.xs, paddingBottom: 40 },
	switchRow: {
		flexDirection: 'row',
		borderRadius: RADII.control,
		borderWidth: 1,
		padding: 4,
		marginBottom: 14,
	},
	switchBtn: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: RADII.row },
	switchText: { fontSize: 13, fontWeight: '700' },
	title: { fontSize: 15, fontWeight: '800', marginBottom: 10 },
	subLabel: { fontSize: 12, marginBottom: 10, lineHeight: 18 },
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
	emptyTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
	emptySub: { fontSize: 12, marginTop: 8, textAlign: 'center', lineHeight: 19, maxWidth: 300 },
	connectBtn: {
		marginTop: 18,
		borderRadius: RADII.control,
		paddingHorizontal: 20,
		paddingVertical: 12,
	},
	row: { marginBottom: 12, flexGrow: 0 },
	rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
	chip: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, marginRight: 8 },
	miniChip: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
	chipText: { fontSize: 12, fontWeight: '700' },
	scanBtn: { borderRadius: RADII.control, paddingVertical: 14, alignItems: 'center', marginTop: 12, marginBottom: 18 },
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
	itemHint: { fontSize: 11, marginTop: 3 },
	savedLabel: { fontSize: 12, fontWeight: '700' },
	addBtn: { borderRadius: RADII.pill, paddingHorizontal: 14, paddingVertical: 8 },
	addBtnText: { fontSize: 12, fontWeight: '800' },
});
