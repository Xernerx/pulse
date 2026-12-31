/** @format */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { ChevronRight, Cloud, Monitor, Network, Plus, Radar, Server, Zap } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DeviceOs, DeviceType } from '@xernerx/pulse-shared';
import { RADII, SPACING } from '../theme/tokens';
import { useXernerxTheme } from '../theme/ThemeProvider';
import { CloseIcon, NetworkIcon, PlusIcon, SearchIcon } from './PulseIcons';

export type CommandPaletteIconName = 'zap' | 'network' | 'devices' | 'servers' | 'scanner' | 'plus' | 'cloud';

function CommandPaletteItemIcon({ name, color }: { name: CommandPaletteIconName; color: string }) {
	switch (name) {
		case 'zap':
			return <Zap size={14} color={color} strokeWidth={2.1} />;
		case 'network':
			return <Network size={14} color={color} strokeWidth={2} />;
		case 'devices':
			return <Monitor size={14} color={color} strokeWidth={2} />;
		case 'servers':
			return <Server size={14} color={color} strokeWidth={2} />;
		case 'scanner':
			return <Radar size={14} color={color} strokeWidth={2} />;
		case 'plus':
			return <Plus size={15} color={color} strokeWidth={2.3} />;
		case 'cloud':
			return <Cloud size={14} color={color} strokeWidth={2} />;
	}
}

export interface CommandPaletteFilterChip {
	id: string;
	label: string;
	count?: number;
}

export interface CommandPaletteItem {
	id: string;
	section: string;
	label: string;
	subtitle?: string;
	siteId?: string;
	deviceOnline?: boolean;
	deviceKind?: 'managed' | 'generic';
	deviceType?: DeviceType;
	deviceOs?: DeviceOs;
	icon: CommandPaletteIconName;
	keywords?: string;
	onSelect: () => void;
}

type ExtraFilter = { kind: 'online'; label: string } | { kind: 'managed'; label: string } | { kind: 'type'; value: DeviceType; label: string } | { kind: 'os'; value: DeviceOs; label: string };

const EXTRA_FILTERS: ExtraFilter[] = [
	{ kind: 'online', label: 'Online' },
	{ kind: 'managed', label: 'App Device' },
	{ kind: 'type', value: 'workstation', label: 'Workstation' },
	{ kind: 'type', value: 'server', label: 'Server' },
	{ kind: 'type', value: 'nas', label: 'NAS' },
	{ kind: 'type', value: 'router', label: 'Router' },
	{ kind: 'type', value: 'tv', label: 'Smart TV' },
	{ kind: 'type', value: 'media', label: 'Media' },
	{ kind: 'type', value: 'audio', label: 'Audio' },
	{ kind: 'type', value: 'smarthome', label: 'Smart Home' },
	{ kind: 'type', value: 'iot', label: 'IoT' },
	{ kind: 'type', value: 'phone', label: 'Mobiel' },
	{ kind: 'os', value: 'windows', label: 'Windows' },
	{ kind: 'os', value: 'linux', label: 'Linux' },
	{ kind: 'os', value: 'macos', label: 'macOS' },
];

function extraFilterKey(f: ExtraFilter): string {
	return 'value' in f ? `${f.kind}:${f.value}` : f.kind;
}

export function PulseCommandPalette({
	open,
	onClose,
	items,
	siteFilters = [],
	activeSiteId = 'all',
	onSelectSiteFilter,
	onAddSite,
	placeholder = 'Zoek apparaten, typ site: of kies een filter...',
}: {
	open: boolean;
	onClose: () => void;
	items: CommandPaletteItem[];
	siteFilters?: CommandPaletteFilterChip[];
	activeSiteId?: string;
	onSelectSiteFilter?: (siteId: string) => void;
	onAddSite?: () => void;
	placeholder?: string;
}) {
	const insets = useSafeAreaInsets();
	const { palette } = useXernerxTheme();
	const [query, setQuery] = useState('');
	const [activeExtraKey, setActiveExtraKey] = useState<string | null>(null);
	const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

	useEffect(() => {
		if (!open) {
			setQuery('');
			setActiveExtraKey(null);
			return;
		}
		const timer = setTimeout(() => inputRef.current?.focus(), 80);
		return () => clearTimeout(timer);
	}, [open]);

	const activeExtra = useMemo(() => EXTRA_FILTERS.find((f) => extraFilterKey(f) === activeExtraKey) ?? null, [activeExtraKey]);

	const filteredItems = useMemo(() => {
		const raw = query.trim().toLowerCase();
		const tokens = raw ? raw.split(/\s+/).filter(Boolean) : [];

		return items.filter((item) => {
			if (activeSiteId !== 'all' && item.siteId && item.siteId !== activeSiteId) {
				return false;
			}

			if (activeExtra) {
				// When an extra device filter is active, filter device entries specifically and hide non-device sections
				if (!item.siteId) return false;
				if (activeExtra.kind === 'online' && !item.deviceOnline) return false;
				if (activeExtra.kind === 'managed' && item.deviceKind !== 'managed') return false;
				if (activeExtra.kind === 'type' && item.deviceType !== activeExtra.value) return false;
				if (activeExtra.kind === 'os' && item.deviceOs !== activeExtra.value) return false;
			}

			if (tokens.length === 0) return true;

			const hay = `${item.label} ${item.subtitle || ''} ${item.section} ${item.keywords || ''}`.toLowerCase();
			return tokens.every((tok) => {
				const clean = tok.replace(/^(site|type|os):/i, '');
				return !clean || hay.includes(clean);
			});
		});
	}, [items, query, activeSiteId, activeExtra]);

	const sections = useMemo(() => {
		const order: string[] = [];
		for (const item of filteredItems) {
			if (!order.includes(item.section)) order.push(item.section);
		}
		return order;
	}, [filteredItems]);

	const handleSelectItem = (item: CommandPaletteItem) => {
		void Haptics.selectionAsync().catch(() => {});
		onClose();
		item.onSelect();
	};

	return (
		<Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
			<KeyboardAvoidingView style={[styles.overlay, { paddingTop: Math.max(insets.top, 16) + 14 }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
				<Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

				<View style={[styles.sheet, { backgroundColor: palette.foreground, borderColor: palette.borderStrong }]}>
					{/* Search Header */}
					<View style={[styles.searchRow, { borderBottomColor: palette.borderSubtle, backgroundColor: palette.wellSurface }]}>
						<SearchIcon size={17} color={palette.accent} />
						<TextInput
							ref={inputRef}
							value={query}
							onChangeText={setQuery}
							placeholder={placeholder}
							placeholderTextColor={palette.textMuted}
							returnKeyType="search"
							autoCorrect={false}
							onSubmitEditing={() => {
								if (filteredItems[0]) handleSelectItem(filteredItems[0]);
							}}
							style={[styles.searchInput, { color: palette.text }]}
						/>
						{query.length > 0 ? (
							<Pressable onPress={() => setQuery('')} hitSlop={10} style={[styles.iconCloseBtn, { backgroundColor: palette.cardSurface }]}>
								<CloseIcon size={12} color={palette.textMuted} />
							</Pressable>
						) : (
							<Pressable onPress={onClose} hitSlop={10} style={[styles.iconCloseBtn, { backgroundColor: palette.cardSurface }]}>
								<CloseIcon size={12} color={palette.textMuted} />
							</Pressable>
						)}
					</View>

					{/* Site Filter Bar (mirrors Desktop Ctrl+K) */}
					{(siteFilters.length > 0 || onAddSite) && (
						<View style={[styles.filterBar, { borderBottomColor: palette.borderSubtle }]}>
							<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filterScrollContent}>
								{siteFilters.map((chip) => {
									const active = activeSiteId === chip.id;
									return (
										<Pressable
											key={chip.id}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												onSelectSiteFilter?.(chip.id);
											}}
											style={[
												styles.filterChip,
												{
													backgroundColor: active ? palette.accent : palette.wellSurface,
													borderColor: active ? palette.accent : palette.borderSubtle,
												},
											]}
										>
											{chip.id !== 'all' && <NetworkIcon size={11} color={active ? palette.accentContrast : palette.textMuted} />}
											<Text style={[styles.filterChipText, { color: active ? palette.accentContrast : palette.textMuted }]}>
												{chip.label}
												{typeof chip.count === 'number' ? ` (${chip.count})` : ''}
											</Text>
										</Pressable>
									);
								})}

								{onAddSite && (
									<Pressable
										onPress={() => {
											void Haptics.selectionAsync().catch(() => {});
											onClose();
											onAddSite();
										}}
										style={[styles.addSiteChip, { borderColor: palette.borderStrong }]}
									>
										<PlusIcon size={11} color={palette.textMuted} />
										<Text style={[styles.filterChipText, { color: palette.textMuted }]}>Site</Text>
									</Pressable>
								)}
							</ScrollView>

							{/* Quick Device Filters (Status / Type / OS) */}
							<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.filterScrollContent, { marginTop: 7 }]}>
								{EXTRA_FILTERS.map((f) => {
									const key = extraFilterKey(f);
									const active = activeExtraKey === key;
									return (
										<Pressable
											key={key}
											onPress={() => {
												void Haptics.selectionAsync().catch(() => {});
												setActiveExtraKey((prev) => (prev === key ? null : key));
											}}
											style={[
												styles.subFilterChip,
												{
													backgroundColor: active ? palette.accentSoft : 'transparent',
													borderColor: active ? palette.accentBorder : palette.borderSubtle,
												},
											]}
										>
											<Text style={[styles.subFilterText, { color: active ? palette.accentReadable : palette.textMuted }]}>{f.label}</Text>
										</Pressable>
									);
								})}
							</ScrollView>
						</View>
					)}

					{/* Results */}
					<ScrollView style={styles.resultsScroll} contentContainerStyle={styles.resultsContent} keyboardShouldPersistTaps="handled">
						{filteredItems.length > 0 ? (
							sections.map((section) => {
								const sectionItems = filteredItems.filter((i) => i.section === section);
								return (
									<View key={section} style={styles.sectionBlock}>
										<Text style={[styles.sectionTitle, { color: palette.textMuted }]}>{section}</Text>
										{sectionItems.map((item) => (
											<Pressable
												key={item.id}
												onPress={() => handleSelectItem(item)}
												style={({ pressed }) => [styles.resultItem, pressed && { backgroundColor: palette.accentSoft }]}
											>
												<View
													style={[
														styles.resultIconBox,
														{
															backgroundColor: palette.wellSurface,
															borderColor: palette.borderSubtle,
														},
													]}
												>
													<CommandPaletteItemIcon name={item.icon} color={palette.accentReadable} />
												</View>
												<View style={styles.resultTextCol}>
													<View style={styles.resultLabelRow}>
														<Text numberOfLines={1} style={[styles.resultLabel, { color: palette.text }]}>
															{item.label}
														</Text>
														{item.deviceOnline !== undefined && (
															<View
																style={[
																	styles.onlineDot,
																	{
																		backgroundColor: item.deviceOnline ? palette.accentGreen : palette.textMuted,
																		opacity: item.deviceOnline ? 1 : 0.4,
																	},
																]}
															/>
														)}
													</View>
													{item.subtitle ? (
														<Text numberOfLines={1} style={[styles.resultSub, { color: palette.textMuted }]}>
															{item.subtitle}
														</Text>
													) : null}
												</View>
												<ChevronRight size={16} color={palette.textMuted} strokeWidth={2} style={{ opacity: 0.65 }} />
											</Pressable>
										))}
									</View>
								);
							})
						) : (
							<View style={styles.noResults}>
								<Text style={[styles.noResultsText, { color: palette.textMuted }]}>
									{query.trim() ? `Geen resultaten gevonden voor "${query.trim()}".` : 'Geen apparaten gevonden voor dit filter.'}
								</Text>
							</View>
						)}
					</ScrollView>
				</View>
			</KeyboardAvoidingView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	overlay: {
		flex: 1,
		backgroundColor: 'rgba(0, 0, 0, 0.65)',
		paddingHorizontal: SPACING.md,
		paddingBottom: 24,
	},
	sheet: {
		borderRadius: RADII.card,
		borderWidth: 1,
		overflow: 'hidden',
		maxHeight: '84%',
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 12 },
		shadowOpacity: 0.4,
		shadowRadius: 24,
		elevation: 20,
	},
	searchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderBottomWidth: 1,
	},
	searchInput: {
		flex: 1,
		fontSize: 14,
		paddingVertical: 2,
	},
	iconCloseBtn: {
		width: 28,
		height: 28,
		borderRadius: RADII.pill,
		alignItems: 'center',
		justifyContent: 'center',
	},
	filterBar: {
		paddingVertical: 10,
		borderBottomWidth: 1,
	},
	filterScrollContent: {
		paddingHorizontal: 14,
		gap: 7,
		alignItems: 'center',
	},
	filterChip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 11,
		paddingVertical: 6,
	},
	filterChipText: {
		fontSize: 12,
		fontWeight: '700',
	},
	addSiteChip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		borderRadius: RADII.pill,
		borderWidth: 1,
		borderStyle: 'dashed',
		paddingHorizontal: 11,
		paddingVertical: 6,
	},
	subFilterChip: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 4,
	},
	subFilterText: {
		fontSize: 11,
		fontWeight: '600',
	},
	resultsScroll: {
		flexGrow: 0,
	},
	resultsContent: {
		padding: 12,
		paddingBottom: 18,
	},
	sectionBlock: {
		marginBottom: 14,
	},
	sectionTitle: {
		fontSize: 10,
		fontWeight: '800',
		letterSpacing: 1,
		textTransform: 'uppercase',
		paddingHorizontal: 10,
		marginBottom: 6,
	},
	resultItem: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 10,
		paddingVertical: 9,
		borderRadius: RADII.row,
	},
	resultIconBox: {
		width: 32,
		height: 32,
		borderRadius: RADII.row,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	resultIconText: {
		fontSize: 13,
		fontWeight: '700',
	},
	resultTextCol: {
		flex: 1,
	},
	resultLabelRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	resultLabel: {
		fontSize: 14,
		fontWeight: '600',
	},
	onlineDot: {
		width: 7,
		height: 7,
		borderRadius: RADII.pill,
	},
	resultSub: {
		fontSize: 11,
		marginTop: 1,
	},
	arrow: {
		fontSize: 18,
		paddingLeft: 4,
	},
	noResults: {
		paddingVertical: 34,
		alignItems: 'center',
	},
	noResultsText: {
		fontSize: 13,
		textAlign: 'center',
	},
});
