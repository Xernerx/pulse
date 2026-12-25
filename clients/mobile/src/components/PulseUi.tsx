/** @format */

import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { RADII, SPACING } from '../theme/tokens';
import { useXernerxTheme } from '../theme/ThemeProvider';

export function PulseConfirmModal({
	visible,
	title,
	message,
	confirmLabel = 'Bevestigen',
	cancelLabel = 'Annuleren',
	danger = false,
	onConfirm,
	onCancel,
}: {
	visible: boolean;
	title: string;
	message: string;
	confirmLabel?: string;
	cancelLabel?: string;
	danger?: boolean;
	onConfirm: () => void;
	onCancel: () => void;
}) {
	const { palette } = useXernerxTheme();

	return (
		<Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
			<Pressable style={styles.backdrop} onPress={onCancel}>
				<Pressable
					style={[
						styles.modalCard,
						{
							backgroundColor: palette.foreground,
							borderColor: palette.borderStrong,
						},
					]}
					onPress={() => {}}
				>
					<Text style={[styles.modalTitle, { color: palette.text }]}>{title}</Text>
					<Text style={[styles.modalMsg, { color: palette.textMuted }]}>{message}</Text>
					<View style={styles.modalActions}>
						<Pressable
							onPress={onCancel}
							style={[
								styles.btn,
								{
									backgroundColor: palette.wellSurface,
									borderWidth: 1,
									borderColor: palette.borderSubtle,
								},
							]}
						>
							<Text style={[styles.btnText, { color: palette.text }]}>{cancelLabel}</Text>
						</Pressable>
						<Pressable
							onPress={onConfirm}
							style={[
								styles.btn,
								{
									backgroundColor: danger ? palette.accentRedSoft : palette.accent,
									borderWidth: danger ? 1 : 0,
									borderColor: danger ? palette.accentRed : 'transparent',
								},
							]}
						>
							<Text style={[styles.btnText, { color: danger ? palette.accentRed : palette.accentContrast }]}>{confirmLabel}</Text>
						</Pressable>
					</View>
				</Pressable>
			</Pressable>
		</Modal>
	);
}

export function PulseToast({ toast }: { toast: { type: 'ok' | 'err'; text: string } | null }) {
	const { palette } = useXernerxTheme();
	if (!toast) return null;

	const isOk = toast.type === 'ok';
	return (
		<View
			style={[
				styles.toast,
				{
					backgroundColor: palette.foreground,
					borderColor: isOk ? palette.accentGreen : palette.accentRed,
				},
			]}
		>
			<Text style={[styles.toastText, { color: isOk ? palette.accentGreen : palette.accentRed }]}>{toast.text}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.65)',
		justifyContent: 'center',
		padding: 20,
	},
	modalCard: {
		borderRadius: RADII.card,
		borderWidth: 1,
		padding: 20,
	},
	modalTitle: { fontSize: 18, fontWeight: '800' },
	modalMsg: { fontSize: 13, marginTop: 8, lineHeight: 19 },
	modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
	btn: {
		borderRadius: RADII.control,
		paddingHorizontal: 16,
		paddingVertical: 10,
	},
	btnText: { fontSize: 13, fontWeight: '700' },
	toast: {
		marginBottom: SPACING.sm,
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 14,
		paddingVertical: 10,
	},
	toastText: { fontSize: 12, fontWeight: '700' },
});
