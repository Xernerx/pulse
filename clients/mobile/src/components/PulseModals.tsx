/** @format */

import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { ConsolePlatform, DeviceOs, DeviceType, NetworkSite } from '@xernerx/pulse-shared';
import { FONTS, RADII, SPACING } from '../theme/tokens';
import { useXernerxTheme } from '../theme/ThemeProvider';
import { CloseIcon } from './PulseIcons';

const DEVICE_TYPES: Array<{ value: DeviceType; label: string }> = [
	{ value: 'workstation', label: 'Workstation' },
	{ value: 'server', label: 'Server' },
	{ value: 'desktop', label: 'Desktop' },
	{ value: 'laptop', label: 'Laptop' },
	{ value: 'nas', label: 'NAS' },
	{ value: 'console', label: 'Console' },
	{ value: 'router', label: 'Router' },
	{ value: 'phone', label: 'Mobiel' },
	{ value: 'tablet', label: 'Tablet' },
	{ value: 'tv', label: 'Smart TV' },
	{ value: 'media', label: 'Media' },
	{ value: 'smarthome', label: 'Smart Home' },
	{ value: 'iot', label: 'IoT' },
	{ value: 'printer', label: 'Printer' },
	{ value: 'camera', label: 'Camera' },
	{ value: 'audio', label: 'Audio' },
	{ value: 'other', label: 'Overig' },
];

const OS_OPTIONS: Array<{ value: DeviceOs; label: string }> = [
	{ value: 'windows', label: 'Windows' },
	{ value: 'linux', label: 'Linux' },
	{ value: 'macos', label: 'macOS' },
	{ value: 'playstation', label: 'PlayStation' },
	{ value: 'unknown', label: 'Onbekend' },
];

const CONSOLE_PLATFORMS: Array<{ value: ConsolePlatform; label: string }> = [
	{ value: 'ps3', label: 'PS3 (HEN + webMAN)' },
	{ value: 'ps4', label: 'PS4 (DDP)' },
	{ value: 'ps5', label: 'PS5 (DDP)' },
];

export function AddDeviceModal({
	visible,
	sites,
	defaultSiteId,
	isSynced,
	onClose,
	onSubmit,
}: {
	visible: boolean;
	sites: NetworkSite[];
	defaultSiteId?: string;
	isSynced: boolean;
	onClose: () => void;
	onSubmit: (input: {
		siteId: string;
		name: string;
		macAddress: string;
		lanIp?: string;
		deviceType: DeviceType;
		os: DeviceOs;
		consolePlatform?: ConsolePlatform;
		psnCredential?: string;
	}) => Promise<void>;
}) {
	const { palette } = useXernerxTheme();
	const [siteId, setSiteId] = useState(defaultSiteId || sites[0]?.id || 'local_site_home');
	const [name, setName] = useState('');
	const [mac, setMac] = useState('');
	const [ip, setIp] = useState('');
	const [deviceType, setDeviceType] = useState<DeviceType>('workstation');
	const [os, setOs] = useState<DeviceOs>('windows');
	const [consolePlatform, setConsolePlatform] = useState<ConsolePlatform>('ps4');
	const [psnCredential, setPsnCredential] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (visible) {
			const fallback = sites[0]?.id || 'local_site_home';
			const validDefault = defaultSiteId && defaultSiteId !== 'all' && sites.some((s) => s.id === defaultSiteId);
			setSiteId(validDefault ? defaultSiteId : fallback);
			setError(null);
		}
	}, [visible, defaultSiteId, sites]);

	const handleSave = async () => {
		if (!name.trim() || !mac.trim()) {
			setError('Vul minimaal een naam en geldig MAC-adres in.');
			return;
		}
		setError(null);
		setBusy(true);
		const isConsole = deviceType === 'console' || os === 'playstation';
		try {
			await onSubmit({
				siteId: siteId || sites[0]?.id || 'local_site_home',
				name: name.trim(),
				macAddress: mac.trim(),
				lanIp: ip.trim() || undefined,
				deviceType: isConsole ? 'console' : deviceType,
				os: isConsole ? 'playstation' : os,
				consolePlatform: isConsole ? consolePlatform : undefined,
				psnCredential: isConsole && consolePlatform !== 'ps3' && psnCredential.trim() ? psnCredential.trim() : undefined,
			});
			setName('');
			setMac('');
			setIp('');
			setPsnCredential('');
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onClose();
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Controleer het MAC-adres');
		} finally {
			setBusy(false);
		}
	};

	return (
		<Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
			<KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
				<View style={[styles.card, { backgroundColor: palette.foreground, borderColor: palette.borderStrong }]}>
					<View style={styles.header}>
						<View style={{ flex: 1 }}>
							<Text style={[styles.title, { color: palette.text }]}>Apparaat toevoegen</Text>
							<Text style={[styles.subtitle, { color: palette.textMuted }]}>{isSynced ? 'Wordt direct gesynct met je account' : 'Wordt lokaal op dit toestel opgeslagen'}</Text>
						</View>
						<Pressable onPress={onClose} hitSlop={10} style={[styles.closeBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
							<CloseIcon size={13} color={palette.textMuted} />
						</Pressable>
					</View>

					<ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.formScroll}>
						{sites.length > 0 && (
							<>
								<Text style={[styles.label, { color: palette.textMuted }]}>Site</Text>
								<ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.siteRow}>
									{sites.map((s) => {
										const active = siteId === s.id;
										return (
											<Pressable
												key={s.id}
												onPress={() => setSiteId(s.id)}
												style={[
													styles.chip,
													{
														backgroundColor: active ? palette.accent : palette.wellSurface,
														borderColor: active ? palette.accent : palette.borderSubtle,
													},
												]}
											>
												<Text style={[styles.chipText, { color: active ? palette.accentContrast : palette.textMuted }]}>{s.name}</Text>
											</Pressable>
										);
									})}
								</ScrollView>
							</>
						)}

						<Text style={[styles.label, { color: palette.textMuted }]}>Naam</Text>
						<TextInput
							value={name}
							onChangeText={setName}
							placeholder="Workstation"
							placeholderTextColor={palette.textMuted}
							style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text }]}
						/>

						<Text style={[styles.label, { color: palette.textMuted }]}>MAC-adres</Text>
						<TextInput
							value={mac}
							onChangeText={setMac}
							autoCapitalize="characters"
							autoCorrect={false}
							placeholder="C8:7F:54:CE:8B:4F"
							placeholderTextColor={palette.textMuted}
							style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
						/>

						<Text style={[styles.label, { color: palette.textMuted }]}>LAN IP (optioneel)</Text>
						<TextInput
							value={ip}
							onChangeText={setIp}
							keyboardType="numbers-and-punctuation"
							placeholder="192.168.1.58"
							placeholderTextColor={palette.textMuted}
							style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
						/>

						<Text style={[styles.label, { color: palette.textMuted }]}>Type</Text>
						<View style={styles.chipWrap}>
							{DEVICE_TYPES.map((t) => {
								const active = deviceType === t.value;
								return (
									<Pressable
										key={t.value}
										onPress={() => {
											setDeviceType(t.value);
											if (t.value === 'console') setOs('playstation');
										}}
										style={[
											styles.chip,
											{
												backgroundColor: active ? palette.accent : palette.wellSurface,
												borderColor: active ? palette.accent : palette.borderSubtle,
											},
										]}
									>
										<Text style={[styles.chipText, { color: active ? palette.accentContrast : palette.textMuted }]}>{t.label}</Text>
									</Pressable>
								);
							})}
						</View>

						<Text style={[styles.label, { color: palette.textMuted }]}>OS</Text>
						<View style={styles.chipWrap}>
							{OS_OPTIONS.map((o) => {
								const active = os === o.value;
								return (
									<Pressable
										key={o.value}
										onPress={() => {
											setOs(o.value);
											if (o.value === 'playstation') setDeviceType('console');
										}}
										style={[
											styles.chip,
											{
												backgroundColor: active ? palette.accent : palette.wellSurface,
												borderColor: active ? palette.accent : palette.borderSubtle,
											},
										]}
									>
										<Text style={[styles.chipText, { color: active ? palette.accentContrast : palette.textMuted }]}>{o.label}</Text>
									</Pressable>
								);
							})}
						</View>

						{(deviceType === 'console' || os === 'playstation') && (
							<>
								<Text style={[styles.label, { color: palette.textMuted }]}>PlayStation Model</Text>
								<View style={styles.chipWrap}>
									{CONSOLE_PLATFORMS.map((p) => {
										const active = consolePlatform === p.value;
										return (
											<Pressable
												key={p.value}
												onPress={() => setConsolePlatform(p.value)}
												style={[
													styles.chip,
													{
														backgroundColor: active ? '#2563eb' : palette.wellSurface,
														borderColor: active ? '#3b82f6' : palette.borderSubtle,
													},
												]}
											>
												<Text style={[styles.chipText, { color: active ? '#ffffff' : palette.textMuted }]}>{p.label}</Text>
											</Pressable>
										);
									})}
								</View>

								{consolePlatform !== 'ps3' && (
									<>
										<Text style={[styles.label, { color: palette.textMuted }]}>PSN Wake Credential (optioneel)</Text>
										<TextInput
											value={psnCredential}
											onChangeText={setPsnCredential}
											autoCapitalize="none"
											autoCorrect={false}
											placeholder="64-hex Second Screen token"
											placeholderTextColor={palette.textMuted}
											style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
										/>
									</>
								)}
							</>
						)}

						{error && <Text style={[styles.errorText, { color: palette.accentRed }]}>{error}</Text>}
					</ScrollView>

					<View style={styles.actions}>
						<Pressable onPress={onClose} style={[styles.btn, { backgroundColor: palette.wellSurface, borderWidth: 1, borderColor: palette.borderSubtle }]}>
							<Text style={[styles.btnText, { color: palette.text }]}>Annuleren</Text>
						</Pressable>
						<Pressable onPress={handleSave} disabled={busy} style={[styles.btn, { backgroundColor: palette.accent }, busy && { opacity: 0.6 }]}>
							<Text style={[styles.btnText, { color: palette.accentContrast }]}>Opslaan</Text>
						</Pressable>
					</View>
				</View>
			</KeyboardAvoidingView>
		</Modal>
	);
}

export function AddSiteModal({ visible, onClose, onSubmit }: { visible: boolean; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
	const { palette } = useXernerxTheme();
	const [name, setName] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (visible) {
			setName('');
			setError(null);
		}
	}, [visible]);

	const handleSave = async () => {
		if (!name.trim()) {
			setError('Vul een sitenaam in.');
			return;
		}
		setError(null);
		setBusy(true);
		try {
			await onSubmit(name.trim());
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
			onClose();
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Site aanmaken mislukt');
		} finally {
			setBusy(false);
		}
	};

	return (
		<Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
			<KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
				<View style={[styles.card, { backgroundColor: palette.foreground, borderColor: palette.borderStrong }]}>
					<View style={styles.header}>
						<Text style={[styles.title, { color: palette.text }]}>Nieuwe Site</Text>
						<Pressable onPress={onClose} hitSlop={10} style={[styles.closeBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
							<CloseIcon size={13} color={palette.textMuted} />
						</Pressable>
					</View>

					<TextInput
						value={name}
						onChangeText={setName}
						autoFocus
						placeholder="Bijv. Home LAN of Work LAN"
						placeholderTextColor={palette.textMuted}
						onSubmitEditing={handleSave}
						style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text }]}
					/>
					{error && <Text style={[styles.errorText, { color: palette.accentRed }]}>{error}</Text>}

					<View style={styles.actions}>
						<Pressable onPress={onClose} style={[styles.btn, { backgroundColor: palette.wellSurface, borderWidth: 1, borderColor: palette.borderSubtle }]}>
							<Text style={[styles.btnText, { color: palette.text }]}>Annuleren</Text>
						</Pressable>
						<Pressable onPress={handleSave} disabled={busy} style={[styles.btn, { backgroundColor: palette.accent }, busy && { opacity: 0.6 }]}>
							<Text style={[styles.btnText, { color: palette.accentContrast }]}>Opslaan</Text>
						</Pressable>
					</View>
				</View>
			</KeyboardAvoidingView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.65)',
		justifyContent: 'center',
		padding: 18,
	},
	card: {
		borderRadius: RADII.card,
		borderWidth: 1,
		padding: 20,
		maxHeight: '86%',
	},
	header: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		justifyContent: 'space-between',
		gap: 12,
		marginBottom: 14,
	},
	title: { fontSize: 18, fontWeight: '800' },
	subtitle: { fontSize: 12, marginTop: 2 },
	closeBtn: {
		width: 30,
		height: 30,
		borderRadius: RADII.pill,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	formScroll: {
		flexGrow: 0,
	},
	label: { fontSize: 11, fontWeight: '700', marginBottom: 6, marginTop: 8 },
	siteRow: { marginBottom: 4 },
	chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
	chip: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 6,
		marginRight: 6,
	},
	chipText: { fontSize: 12, fontWeight: '700' },
	input: {
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 14,
		paddingVertical: 10,
		fontSize: 13,
	},
	errorText: { fontSize: 12, fontWeight: '600', marginTop: 10 },
	actions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		gap: 10,
		marginTop: SPACING.md,
	},
	btn: {
		borderRadius: RADII.control,
		paddingHorizontal: 18,
		paddingVertical: 10,
	},
	btnText: { fontSize: 13, fontWeight: '800' },
});
