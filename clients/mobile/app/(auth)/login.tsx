/** @format */

import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, Circle } from 'lucide-react-native';
import { getPasswordChecks } from '@xernerx/pulse-shared';
import { usePulseI18n } from '../../src/i18n';
import { DEFAULT_CLOUD_API_URL, DEFAULT_CLOUD_RELAY_URL, usePulseSession } from '../../src/session';
import { FONTS, RADII } from '../../src/theme/tokens';
import { useXernerxTheme } from '../../src/theme/ThemeProvider';

export default function CloudSyncLoginScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { login } = usePulseSession();

	const [mode, setMode] = useState<'login' | 'register'>('login');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [acceptedTerms, setAcceptedTerms] = useState(false);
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
		if (mode === 'register' && !acceptedTerms) {
			setError(t('legal.mustAgreeTerms'));
			return;
		}
		setBusy(true);
		try {
			await login({
				apiBaseUrl: DEFAULT_CLOUD_API_URL,
				relayWsUrl: DEFAULT_CLOUD_RELAY_URL,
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
												flexDirection: 'row',
												alignItems: 'center',
												gap: 5,
												borderRadius: 10,
												borderWidth: 1,
												paddingHorizontal: 9,
												paddingVertical: 4,
												borderColor: ok ? palette.accentGreen : palette.borderSubtle,
												backgroundColor: ok ? palette.accentGreenSoft : palette.wellSurface,
											}}
										>
											{ok ? <Check size={11} color={palette.accentGreen} strokeWidth={2.5} /> : <Circle size={10} color={palette.textMuted} strokeWidth={2} />}
											<Text style={{ fontSize: 11, fontWeight: '600', color: ok ? palette.accentGreen : palette.textMuted }}>{label}</Text>
										</View>
									))}
								</View>
							);
						})()}

					{mode === 'register' && (
						<Pressable
							onPress={() => setAcceptedTerms((v) => !v)}
							style={[
								styles.consentRow,
								{
									backgroundColor: palette.wellSurface,
									borderColor: acceptedTerms ? palette.accent : palette.borderSubtle,
								},
							]}
						>
							<View
								style={[
									styles.checkbox,
									{
										borderColor: acceptedTerms ? palette.accent : palette.textMuted,
										backgroundColor: acceptedTerms ? palette.accent : 'transparent',
									},
								]}
							>
								{acceptedTerms && <Check size={12} color={palette.accentContrast} strokeWidth={3} />}
							</View>
							<Text style={[styles.consentText, { color: palette.textMuted }]}>
								{t('legal.registerConsent')}{' '}
								<Text onPress={() => void Linking.openURL('https://xernerx.com/terms')} style={[styles.legalLink, { color: palette.text }]}>
									{t('legal.terms')}
								</Text>{' '}
								{t('legal.and')}{' '}
								<Text onPress={() => void Linking.openURL('https://xernerx.com/privacy')} style={[styles.legalLink, { color: palette.text }]}>
									{t('legal.privacy')}
								</Text>
								.
							</Text>
						</Pressable>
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
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.termsShort')}</Text>
						</Pressable>
						<Text style={[styles.legalDot, { color: palette.textMuted }]}>·</Text>
						<Pressable onPress={() => void Linking.openURL('https://xernerx.com/privacy')}>
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.privacyShort')}</Text>
						</Pressable>
						<Text style={[styles.legalDot, { color: palette.textMuted }]}>·</Text>
						<Pressable onPress={() => void Linking.openURL('https://xernerx.com/cookies')}>
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.cookiesShort')}</Text>
						</Pressable>
						<Text style={[styles.legalDot, { color: palette.textMuted }]}>·</Text>
						<Pressable onPress={() => void Linking.openURL('https://xernerx.com/security')}>
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.securityShort')}</Text>
						</Pressable>
						<Text style={[styles.legalDot, { color: palette.textMuted }]}>·</Text>
						<Pressable onPress={() => void Linking.openURL('https://xernerx.com/license')}>
							<Text style={[styles.legalLink, { color: palette.textMuted }]}>{t('legal.licenseShort')}</Text>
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
	consentRow: {
		marginTop: 14,
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 10,
		padding: 12,
		borderRadius: RADII.control,
		borderWidth: 1,
	},
	checkbox: {
		width: 18,
		height: 18,
		borderRadius: 5,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 1,
	},
	consentText: { flex: 1, fontSize: 12, lineHeight: 17 },
	errorText: { fontSize: 12, marginTop: 12, fontWeight: '600' },
	primaryBtn: { borderRadius: RADII.control, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
	primaryBtnText: { fontSize: 15, fontWeight: '800' },
	skipBtn: { marginTop: 14, alignItems: 'center', paddingVertical: 8 },
	skipBtnText: { fontSize: 12, fontWeight: '600' },
	legalRow: { marginTop: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6 },
	legalLink: { fontSize: 11, fontWeight: '600', textDecorationLine: 'underline' },
	legalDot: { fontSize: 11 },
});
