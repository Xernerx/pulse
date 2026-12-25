/** @format */

import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { getPasswordChecks } from '@xernerx/pulse-shared';
import { usePulseI18n } from '../../src/i18n';
import { DEFAULT_CLOUD_API_URL, DEFAULT_CLOUD_RELAY_URL, usePulseSession } from '../../src/session';
import { FONTS, RADII } from '../../src/theme/tokens';
import { useXernerxTheme } from '../../src/theme/ThemeProvider';

export default function CloudSyncLoginScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { apiBaseUrl, relayWsUrl, login } = usePulseSession();

	const [mode, setMode] = useState<'login' | 'register'>('login');
	const [showSelfHost, setShowSelfHost] = useState(false);
	const [apiInput, setApiInput] = useState(apiBaseUrl || DEFAULT_CLOUD_API_URL);
	const [relayInput, setRelayInput] = useState(relayWsUrl || DEFAULT_CLOUD_RELAY_URL);
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleSubmit = async () => {
		setError(null);
		if (username.trim().length < 2) {
			setError(t('modal.usernameTooShort'));
			return;
		}
		if (mode === 'register' && !getPasswordChecks(password).valid) {
			setError(t('modal.passwordTooShort'));
			return;
		}
		setBusy(true);
		try {
			await login({
				apiBaseUrl: showSelfHost ? apiInput.trim() : DEFAULT_CLOUD_API_URL,
				relayWsUrl: showSelfHost ? relayInput.trim() : DEFAULT_CLOUD_RELAY_URL,
				username: username.trim(),
				password,
				mode,
			});
			router.replace('/');
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Verbinden mislukt');
		} finally {
			setBusy(false);
		}
	};

	return (
		<KeyboardAvoidingView style={[styles.root, { backgroundColor: palette.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
			<ScrollView contentContainerStyle={styles.container}>
				<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: palette.accentBorder }]}>
					<Text style={[styles.brand, { color: palette.text }]}>{t('modal.cloudTitle')}</Text>
					<Text style={[styles.subtitle, { color: palette.textMuted }]}>{t('modal.cloudSub')}</Text>

					<View style={[styles.switchRow, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Pressable onPress={() => setMode('login')} style={[styles.switchBtn, mode === 'login' && { backgroundColor: palette.accent }]}>
							<Text style={[styles.switchText, { color: mode === 'login' ? palette.accentContrast : palette.textMuted }]}>{t('common.login')}</Text>
						</Pressable>
						<Pressable onPress={() => setMode('register')} style={[styles.switchBtn, mode === 'register' && { backgroundColor: palette.accent }]}>
							<Text style={[styles.switchText, { color: mode === 'register' ? palette.accentContrast : palette.textMuted }]}>{t('common.register')}</Text>
						</Pressable>
					</View>

					<Text style={[styles.label, { color: palette.textMuted }]}>{t('modal.usernameLabel')}</Text>
					<TextInput
						value={username}
						onChangeText={setUsername}
						autoCapitalize="none"
						style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text }]}
						placeholder="username"
						placeholderTextColor={palette.textMuted}
					/>

					<Text style={[styles.label, { color: palette.textMuted }]}>{t('modal.passwordLabel')}</Text>
					<TextInput
						value={password}
						onChangeText={setPassword}
						secureTextEntry
						style={[styles.input, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, color: palette.text }]}
						placeholder="••••••••"
						placeholderTextColor={palette.textMuted}
					/>

					{mode === 'register' &&
						(() => {
							const pw = getPasswordChecks(password);
							const rules = [
								[pw.minLength, t('modal.pwRuleLength')],
								[pw.uppercase, t('modal.pwRuleUpper')],
								[pw.number, t('modal.pwRuleNumber')],
								[pw.special, t('modal.pwRuleSpecial')],
							] as const;
							return (
								<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
									{rules.map(([ok, label]) => (
										<View
											key={label}
											style={{
												borderRadius: 10,
												borderWidth: 1,
												paddingHorizontal: 9,
												paddingVertical: 4,
												borderColor: ok ? palette.accentGreen : palette.borderSubtle,
												backgroundColor: ok ? palette.accentGreenSoft : palette.wellSurface,
											}}
										>
											<Text style={{ fontSize: 11, fontWeight: '600', color: ok ? palette.accentGreen : palette.textMuted }}>
												{ok ? '✓' : '○'} {label}
											</Text>
										</View>
									))}
								</View>
							);
						})()}

					<Pressable onPress={() => setShowSelfHost((v) => !v)} style={styles.advancedToggle}>
						<Text style={[styles.advancedText, { color: palette.textMuted }]}>
							{showSelfHost ? '▾' : '▸'} {t('modal.advancedSelfHost')}
						</Text>
					</Pressable>

					{showSelfHost && (
						<View style={[styles.selfHostBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
							<Text style={[styles.label, { color: palette.textMuted }]}>{t('modal.cloudApiUrl')}</Text>
							<TextInput
								value={apiInput}
								onChangeText={setApiInput}
								autoCapitalize="none"
								autoCorrect={false}
								style={[styles.input, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
							/>
							<Text style={[styles.label, { color: palette.textMuted }]}>{t('modal.relayWsUrl')}</Text>
							<TextInput
								value={relayInput}
								onChangeText={setRelayInput}
								autoCapitalize="none"
								autoCorrect={false}
								style={[styles.input, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle, color: palette.text, fontFamily: FONTS.mono }]}
							/>
						</View>
					)}

					{error && <Text style={[styles.errorText, { color: palette.accentRed }]}>{error}</Text>}

					<Pressable onPress={handleSubmit} disabled={busy} style={[styles.primaryBtn, { backgroundColor: palette.accent }, busy && { opacity: 0.6 }]}>
						{busy ? (
							<ActivityIndicator color={palette.accentContrast} />
						) : (
							<Text style={[styles.primaryBtnText, { color: palette.accentContrast }]}>{mode === 'login' ? t('modal.loginAndSync') : t('modal.registerAndSync')}</Text>
						)}
					</Pressable>

					<Pressable onPress={() => router.back()} style={styles.skipBtn}>
						<Text style={[styles.skipBtnText, { color: palette.textMuted }]}>{t('modal.continueLocal')}</Text>
					</Pressable>

					<View style={styles.legalRow}>
						<Pressable onPress={() => void Linking.openURL('https://xernerx.com/terms')}>
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.terms')}</Text>
						</Pressable>
						<Text style={[styles.legalDot, { color: palette.textMuted }]}>·</Text>
						<Pressable onPress={() => void Linking.openURL('https://xernerx.com/privacy')}>
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.privacy')}</Text>
						</Pressable>
					</View>
				</View>
			</ScrollView>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	container: { flexGrow: 1, justifyContent: 'center', padding: 20 },
	card: { borderRadius: RADII.card, borderWidth: 1, padding: 22 },
	brand: { fontSize: 22, fontWeight: '800' },
	subtitle: { fontSize: 12, marginTop: 4, marginBottom: 18, lineHeight: 18 },
	switchRow: {
		flexDirection: 'row',
		borderRadius: RADII.control,
		borderWidth: 1,
		padding: 4,
		marginBottom: 14,
	},
	switchBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: RADII.row },
	switchText: { fontSize: 13, fontWeight: '700' },
	label: { fontSize: 12, fontWeight: '600', marginBottom: 6, marginTop: 10 },
	input: {
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 14,
		paddingVertical: 10,
		fontSize: 14,
	},
	advancedToggle: { marginTop: 14 },
	advancedText: { fontSize: 12, fontWeight: '600' },
	selfHostBox: { marginTop: 8, padding: 12, borderRadius: RADII.control, borderWidth: 1 },
	errorText: { fontSize: 12, marginTop: 12, fontWeight: '600' },
	primaryBtn: { borderRadius: RADII.control, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
	primaryBtnText: { fontSize: 15, fontWeight: '800' },
	skipBtn: { marginTop: 14, alignItems: 'center', paddingVertical: 8 },
	skipBtnText: { fontSize: 12, fontWeight: '600' },
	legalRow: { marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
	legalLink: { fontSize: 11, fontWeight: '600', textDecorationLine: 'underline' },
	legalDot: { fontSize: 11 },
});
