/** @format */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Linking, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Constants from 'expo-constants';
import { Cloud, Download, LogOut, Monitor, Network, Radar, RefreshCw, Server } from 'lucide-react-native';
import mobilePkg from '../../package.json';
import * as Haptics from 'expo-haptics';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Device } from '@xernerx/pulse-shared';
import { usePulseI18n } from '../i18n';
import { usePulseSession } from '../session';
import { RADII, SPACING } from '../theme/tokens';
import { useXernerxTheme } from '../theme/ThemeProvider';
import { PulseCommandPalette, type CommandPaletteItem } from './PulseCommandPalette';
import { CloseIcon, PlusIcon, RadarIcon, SearchIcon } from './PulseIcons';
import { AddDeviceModal, AddSiteModal } from './PulseModals';
import { PulseConfirmModal } from './PulseUi';

interface PulseSidebarContextValue {
	isOpen: boolean;
	open: () => void;
	close: () => void;
	toggle: () => void;
	selectedSiteId: string;
	setSelectedSiteId: (siteId: string) => void;
	selectedServerId: string | null;
	setSelectedServerId: (serverId: string | null) => void;
	openCommandPalette: () => void;
	openAddDevice: () => void;
	openAddSite: () => void;
	showToast: (type: 'ok' | 'err' | 'pending', text: string) => void;
}

const PulseSidebarContext = createContext<PulseSidebarContextValue | null>(null);

function getUserInitials(name?: string | null): string {
	if (!name) return '';
	const parts = name
		.trim()
		.split(/[\s._-]+/)
		.filter(Boolean);
	if (parts.length === 0) return '';
	if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
	return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PulseAvatar({ size = 38, showStatusDot = true, dotBorderColor }: { size?: number; showStatusDot?: boolean; dotBorderColor?: string }) {
	const { palette } = useXernerxTheme();
	const { user, relayConnected } = usePulseSession();

	const initials = getUserInitials(user?.displayName || user?.username);
	const dotColor = user ? (relayConnected ? palette.accentGreen : palette.accentOrange) : palette.textMuted;
	const dotSize = Math.max(10, Math.round(size * 0.27));

	return (
		<View style={{ width: size, height: size }}>
			<View
				style={[
					styles.avatarCircle,
					{
						width: size,
						height: size,
						borderRadius: RADII.pill,
						backgroundColor: user ? palette.accentSoft : palette.cardSurface,
						borderColor: user ? palette.accentBorder : palette.borderStrong,
					},
				]}
			>
				{initials ? (
					<Text
						style={[
							styles.avatarInitials,
							{
								color: palette.accentReadable,
								fontSize: Math.round(size * 0.37),
							},
						]}
					>
						{initials}
					</Text>
				) : (
					<View style={[styles.silhouetteWrap, { width: size, height: size }]}>
						<View
							style={[
								styles.silhouetteHead,
								{
									width: Math.round(size * 0.3),
									height: Math.round(size * 0.3),
									borderRadius: RADII.pill,
									backgroundColor: palette.textMuted,
									marginTop: Math.round(size * 0.18),
								},
							]}
						/>
						<View
							style={[
								styles.silhouetteBody,
								{
									width: Math.round(size * 0.56),
									height: Math.round(size * 0.34),
									borderTopLeftRadius: RADII.pill,
									borderTopRightRadius: RADII.pill,
									backgroundColor: palette.textMuted,
									marginTop: Math.round(size * 0.06),
								},
							]}
						/>
					</View>
				)}
			</View>

			{showStatusDot && (
				<View
					style={[
						styles.statusDot,
						{
							width: dotSize,
							height: dotSize,
							borderRadius: RADII.pill,
							backgroundColor: dotColor,
							borderColor: dotBorderColor ?? palette.background,
						},
					]}
				/>
			)}
		</View>
	);
}

export function PulseTopBar() {
	const insets = useSafeAreaInsets();
	const router = useRouter();
	const pathname = usePathname();
	const { palette } = useXernerxTheme();
	const { open, openCommandPalette, openAddDevice } = usePulseSidebar();

	const onScan = pathname === '/scan';

	return (
		<View
			style={[
				styles.topBar,
				{
					backgroundColor: palette.background,
					paddingTop: Math.max(insets.top, 10) + 6,
				},
			]}
		>
			{/* Left: Avatar Sidebar Slideout Trigger + Xerple Pulse Brand */}
			<View style={styles.leftBrandRow}>
				<Pressable
					onPress={open}
					hitSlop={10}
					accessibilityRole="button"
					accessibilityLabel="Open navigatiemenu"
					style={({ pressed }) => [styles.avatarTrigger, pressed && styles.triggerPressed]}
				>
					<PulseAvatar size={38} showStatusDot dotBorderColor={palette.background} />
				</Pressable>
				<Pressable
					onPress={() => {
						if (pathname !== '/') router.replace('/');
					}}
					style={styles.wordmarkWrap}
				>
					<Text style={[styles.wordmarkTop, { color: palette.accent }]}>PULSE</Text>
					<Text style={[styles.wordmarkMain, { color: palette.accent }]}>xernerx</Text>
				</Pressable>
			</View>

			{/* Right: Scan + Add + Ctrl+K Search (mirrors Desktop) */}
			<View style={styles.rightActions}>
				<Pressable
					onPress={() => {
						void Haptics.selectionAsync().catch(() => {});
						if (onScan) {
							router.replace('/');
						} else {
							router.replace('/scan');
						}
					}}
					hitSlop={6}
					accessibilityRole="button"
					accessibilityLabel="Netwerk scannen"
					style={({ pressed }) => [
						styles.headerIconBtn,
						{
							backgroundColor: onScan ? palette.accentSoft : palette.cardSurface,
							borderColor: onScan ? palette.accentBorder : palette.borderSubtle,
						},
						pressed && styles.triggerPressed,
					]}
				>
					<RadarIcon size={16} color={onScan ? palette.accent : palette.textMuted} />
				</Pressable>

				<Pressable
					onPress={() => {
						void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
						openAddDevice();
					}}
					hitSlop={6}
					accessibilityRole="button"
					accessibilityLabel="Apparaat toevoegen"
					style={({ pressed }) => [
						styles.headerIconBtn,
						{
							backgroundColor: palette.cardSurface,
							borderColor: palette.borderSubtle,
						},
						pressed && styles.triggerPressed,
					]}
				>
					<PlusIcon size={16} color={palette.textMuted} />
				</Pressable>

				<Pressable
					onPress={() => {
						void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
						openCommandPalette();
					}}
					hitSlop={6}
					accessibilityRole="button"
					accessibilityLabel="Zoeken en filteren"
					style={({ pressed }) => [
						styles.headerIconBtn,
						{
							backgroundColor: palette.cardSurface,
							borderColor: palette.borderSubtle,
						},
						pressed && styles.triggerPressed,
					]}
				>
					<SearchIcon size={16} color={palette.textMuted} />
				</Pressable>
			</View>
		</View>
	);
}

export function PulseSidebarProvider({ children }: { children: React.ReactNode }) {
	const router = useRouter();
	const pathname = usePathname();
	const insets = useSafeAreaInsets();
	const { width: windowWidth } = useWindowDimensions();
	const { palette } = useXernerxTheme();
	const { t } = usePulseI18n();
	const { user, apiBaseUrl, relayConnected, devices, sites, servers, localPanelServers, client, addDevice, addSite, logout } = usePulseSession();

	const drawerWidth = useMemo(() => Math.min(Math.round(windowWidth * 0.82), 320), [windowWidth]);

	const [isOpen, setIsOpen] = useState(false);
	const [mounted, setMounted] = useState(false);
	const [selectedSiteId, setSelectedSiteId] = useState<string>('all');
	const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
	const [commandOpen, setCommandOpen] = useState(false);
	const [addDeviceOpen, setAddDeviceOpen] = useState(false);
	const [addSiteOpen, setAddSiteOpen] = useState(false);
	const [toast, setToast] = useState<{ type: 'ok' | 'err' | 'pending'; text: string } | null>(null);
	const [cloudWakePrompt, setCloudWakePrompt] = useState(false);
	const progress = useRef(new Animated.Value(0)).current;
	const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const showToast = useCallback((type: 'ok' | 'err' | 'pending', text: string) => {
		if (toastTimerRef.current) {
			clearTimeout(toastTimerRef.current);
			toastTimerRef.current = null;
		}
		setToast({ type, text });
		if (type !== 'pending') {
			toastTimerRef.current = setTimeout(() => {
				setToast((prev) => (prev?.text === text ? null : prev));
			}, 4500);
		}
	}, []);

	const open = useCallback(() => {
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
		setMounted(true);
		setIsOpen(true);
	}, []);

	const close = useCallback(() => {
		setIsOpen(false);
		Animated.timing(progress, {
			toValue: 0,
			duration: 210,
			easing: Easing.out(Easing.cubic),
			useNativeDriver: true,
		}).start(({ finished }) => {
			if (finished) {
				setMounted(false);
			}
		});
	}, [progress]);

	const toggle = useCallback(() => {
		if (isOpen) close();
		else open();
	}, [isOpen, open, close]);

	useEffect(() => {
		if (isOpen && mounted) {
			Animated.spring(progress, {
				toValue: 1,
				damping: 26,
				stiffness: 260,
				mass: 0.9,
				useNativeDriver: true,
			}).start();
		}
	}, [isOpen, mounted, progress]);

	useEffect(() => {
		if (selectedSiteId !== 'all' && sites.length > 0 && !sites.some((s) => s.id === selectedSiteId)) {
			setSelectedSiteId('all');
		}
	}, [selectedSiteId, sites]);

	const panResponder = useMemo(
		() =>
			PanResponder.create({
				onMoveShouldSetPanResponder: (_, gesture) => gesture.dx < -8 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
				onPanResponderMove: (_, gesture) => {
					const next = Math.max(0, Math.min(1, 1 + gesture.dx / drawerWidth));
					progress.setValue(next);
				},
				onPanResponderRelease: (_, gesture) => {
					if (gesture.dx < -drawerWidth * 0.28 || gesture.vx < -0.5) {
						close();
					} else {
						Animated.spring(progress, {
							toValue: 1,
							damping: 26,
							stiffness: 260,
							mass: 0.9,
							useNativeDriver: true,
						}).start();
					}
				},
			}),
		[drawerWidth, progress, close]
	);

	const navigateTo = useCallback(
		(href: '/' | '/servers' | '/networks' | '/scan' | '/(auth)/login', push = false) => {
			void Haptics.selectionAsync().catch(() => {});
			if (href === '/servers') {
				setSelectedServerId(null);
			}
			close();
			if (push) {
				router.push(href);
				return;
			}
			if (pathname !== href) {
				router.replace(href);
			}
		},
		[close, pathname, router]
	);

	const sidebarServers = useMemo(
		() => [...servers.map((s) => ({ id: `cloud:${s.id}`, name: s.name, online: s.online })), ...localPanelServers.map((l) => ({ id: `local:${l.id}`, name: l.name, online: true }))],
		[servers, localPanelServers]
	);

	const currentAppVersion = mobilePkg.version || Constants.expoConfig?.version || '0.1.11';
	const [mobileUpdate, setMobileUpdate] = useState<{ latestVersion?: string; downloadUrl?: string; available: boolean }>({ available: false });

	const isNewerVersion = useCallback((latest?: string | null, current?: string | null): boolean => {
		if (!latest || !current) return false;
		const a = latest
			.replace(/^v/i, '')
			.split('.')
			.map((n) => Number.parseInt(n, 10) || 0);
		const b = current
			.replace(/^v/i, '')
			.split('.')
			.map((n) => Number.parseInt(n, 10) || 0);
		for (let i = 0; i < Math.max(a.length, b.length, 3); i += 1) {
			const av = a[i] ?? 0;
			const bv = b[i] ?? 0;
			if (av > bv) return true;
			if (av < bv) return false;
		}
		return false;
	}, []);

	useEffect(() => {
		let cancelled = false;
		const base = (apiBaseUrl || 'https://pulse.xernerx.com').replace(/\/+$/, '');
		fetch(`${base}/api/releases/latest`)
			.then((r) => (r.ok ? r.json() : null))
			.then(
				(
					data: {
						mobile?: { version?: string; htmlUrl?: string; assets?: { android?: { url?: string } | null } } | null;
						releasesUrl?: string;
					} | null
				) => {
					if (cancelled || !data?.mobile?.version) return;
					const available = isNewerVersion(data.mobile.version, currentAppVersion);
					const downloadUrl = data.mobile.assets?.android?.url || data.mobile.htmlUrl || data.releasesUrl;
					setMobileUpdate({ latestVersion: data.mobile.version, downloadUrl, available });
				}
			)
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [apiBaseUrl, currentAppVersion, isNewerVersion]);

	const handleDownloadLatestApk = useCallback(async () => {
		const fallbackUrl = 'https://github.com/Xernerx/pulse/releases';
		if (mobileUpdate.available && mobileUpdate.downloadUrl && mobileUpdate.latestVersion) {
			showToast('ok', t('update.downloading', { version: mobileUpdate.latestVersion }));
			await Linking.openURL(mobileUpdate.downloadUrl).catch(() => {});
			return;
		}
		showToast('pending', t('update.checking'));
		try {
			const base = (apiBaseUrl || 'https://pulse.xernerx.com').replace(/\/+$/, '');
			const res = await fetch(`${base}/api/releases/latest`);
			if (res.ok) {
				const data = (await res.json()) as {
					mobile?: { version?: string; htmlUrl?: string; assets?: { android?: { url?: string } | null } } | null;
					releasesUrl?: string;
				};
				const latestVer = data.mobile?.version;
				const targetUrl = data.mobile?.assets?.android?.url || data.mobile?.htmlUrl || data.releasesUrl || fallbackUrl;
				const available = isNewerVersion(latestVer, currentAppVersion);
				setMobileUpdate({ latestVersion: latestVer, downloadUrl: targetUrl, available });
				if (available && latestVer) {
					showToast('ok', t('update.downloading', { version: latestVer }));
					await Linking.openURL(targetUrl);
				} else {
					showToast('ok', t('update.alreadyLatest', { version: currentAppVersion }));
				}
				return;
			}
		} catch {}
		showToast('ok', t('download.unavailable'));
		await Linking.openURL(fallbackUrl).catch(() => {});
	}, [apiBaseUrl, currentAppVersion, isNewerVersion, mobileUpdate, showToast, t]);

	const handleLogout = useCallback(async () => {
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
		close();
		await logout();
		showToast('ok', t('toast.cloudDisconnected'));
	}, [close, logout, showToast, t]);

	const triggerWakeFromPalette = useCallback(
		async (device: Device) => {
			await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
			if (!user) {
				setCloudWakePrompt(true);
				return;
			}
			try {
				const res = await client.wakeDevice(device);
				await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
				showToast('ok', res.message || `Magic Packet verstuurd naar ${device.name}`);
			} catch (err) {
				await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
				showToast('err', err instanceof Error ? err.message : 'Wake mislukt');
			}
		},
		[user, client, showToast]
	);

	const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

	const paletteItems = useMemo<CommandPaletteItem[]>(() => {
		const list: CommandPaletteItem[] = [];

		for (const d of devices) {
			const siteName = siteById.get(d.siteId)?.name || 'Lokaal';
			list.push({
				id: `wake-${d.id}`,
				section: 'Apparaten — Wake-on-LAN',
				label: d.name,
				subtitle: `${siteName} • ${d.lanIp || 'Geen IP'} • ${d.macAddress}`,
				siteId: d.siteId,
				deviceOnline: d.online,
				deviceKind: d.kind,
				deviceType: d.deviceType,
				deviceOs: d.os,
				keywords: `${siteName} ${d.hostname || ''} ${d.os} ${d.deviceType} ${d.kind} wake wol`,
				icon: 'zap',
				onSelect: () => {
					setSelectedSiteId(d.siteId);
					if (pathname !== '/') router.replace('/');
					void triggerWakeFromPalette(d);
				},
			});
		}

		for (const s of sites) {
			list.push({
				id: `site-${s.id}`,
				section: 'Sites',
				label: s.name,
				subtitle: `${devices.filter((d) => d.siteId === s.id).length} apparaten`,
				icon: 'network',
				onSelect: () => {
					setSelectedSiteId(s.id);
					if (pathname !== '/') router.replace('/');
				},
			});
		}

		list.push(
			{
				id: 'nav-devices',
				section: t('nav.section.navigation'),
				label: t('nav.devices'),
				icon: 'devices',
				onSelect: () => {
					setSelectedSiteId('all');
					if (pathname !== '/') router.replace('/');
				},
			},
			{
				id: 'nav-servers',
				section: t('nav.section.navigation'),
				label: t('nav.servers'),
				subtitle: `${sidebarServers.length} Xernerx Panel`,
				icon: 'servers',
				onSelect: () => {
					setSelectedServerId(null);
					if (pathname !== '/servers') router.replace('/servers');
				},
			},
			...sidebarServers.map((srv) => ({
				id: `panel-srv-${srv.id}`,
				section: t('nav.servers'),
				label: srv.name,
				subtitle: srv.online ? t('common.online') : t('common.offline'),
				icon: 'servers' as const,
				onSelect: () => {
					setSelectedServerId(srv.id);
					if (pathname !== '/servers') router.replace('/servers');
				},
			})),
			{
				id: 'nav-networks',
				section: t('nav.section.navigation'),
				label: t('nav.networks'),
				subtitle: `${sites.length} ${sites.length === 1 ? 'netwerk' : 'netwerken'}`,
				icon: 'network',
				onSelect: () => {
					if (pathname !== '/networks') router.replace('/networks');
				},
			},
			{
				id: 'nav-scanner',
				section: t('nav.section.navigation'),
				label: t('nav.scanner'),
				subtitle: t('nav.scannerSub'),
				icon: 'scanner',
				onSelect: () => {
					if (pathname !== '/scan') router.replace('/scan');
				},
			},
			{
				id: 'act-add-device',
				section: 'Acties',
				label: 'Apparaat toevoegen',
				icon: 'plus',
				onSelect: () => {
					setAddDeviceOpen(true);
				},
			},
			{
				id: 'act-add-site',
				section: 'Acties',
				label: 'Nieuwe Site aanmaken',
				icon: 'network',
				onSelect: () => {
					setAddSiteOpen(true);
				},
			},
			{
				id: 'act-cloud',
				section: 'Acties',
				label: user ? 'Cloud loskoppelen' : 'Xernerx Cloud Sync aanzetten',
				icon: 'cloud',
				onSelect: () => {
					if (user) {
						void handleLogout();
					} else {
						router.push('/(auth)/login');
					}
				},
			}
		);

		return list;
	}, [devices, sites, siteById, user, pathname, router, triggerWakeFromPalette, handleLogout]);

	const drawerTranslateX = progress.interpolate({
		inputRange: [0, 1],
		outputRange: [-drawerWidth, 0],
	});

	const backdropOpacity = progress.interpolate({
		inputRange: [0, 1],
		outputRange: [0, 1],
	});

	const navItems: Array<{
		href: '/' | '/servers' | '/networks' | '/scan';
		label: string;
		subtitle: string;
		Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
	}> = [
		{ href: '/', label: t('nav.devices'), subtitle: t('nav.devicesSub'), Icon: Monitor },
		{
			href: '/servers',
			label: t('nav.servers'),
			subtitle: `${sidebarServers.length} ${sidebarServers.length === 1 ? 'server' : 'servers'} • Panel`,
			Icon: Server,
		},
		{
			href: '/networks',
			label: t('nav.networks'),
			subtitle: `${sites.length} ${sites.length === 1 ? 'netwerk' : 'netwerken'} • Bridges`,
			Icon: Network,
		},
		{ href: '/scan', label: t('nav.scanner'), subtitle: t('nav.scannerSub'), Icon: Radar },
	];

	const openCommandPalette = useCallback(() => setCommandOpen(true), []);
	const openAddDevice = useCallback(() => setAddDeviceOpen(true), []);
	const openAddSite = useCallback(() => setAddSiteOpen(true), []);

	return (
		<PulseSidebarContext.Provider
			value={{
				isOpen,
				open,
				close,
				toggle,
				selectedSiteId,
				setSelectedSiteId,
				selectedServerId,
				setSelectedServerId,
				openCommandPalette,
				openAddDevice,
				openAddSite,
				showToast,
			}}
		>
			{children}

			{/* Slideout Sidebar Drawer */}
			<Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
				<View style={styles.modalRoot}>
					<Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
						<Pressable style={StyleSheet.absoluteFill} onPress={close} />
					</Animated.View>

					<Animated.View
						{...panResponder.panHandlers}
						style={[
							styles.drawer,
							{
								width: drawerWidth,
								backgroundColor: palette.foreground,
								borderRightColor: palette.borderSubtle,
								transform: [{ translateX: drawerTranslateX }],
							},
						]}
					>
						{/* Profile Header */}
						<View
							style={[
								styles.profileHeader,
								{
									paddingTop: Math.max(insets.top, 16) + 12,
									borderBottomColor: palette.borderSubtle,
								},
							]}
						>
							<View style={styles.profileTopRow}>
								<PulseAvatar size={46} showStatusDot dotBorderColor={palette.foreground} />
								<View style={styles.profileInfo}>
									<Text numberOfLines={1} style={[styles.profileName, { color: palette.text }]}>
										{user ? user.displayName || user.username : t('nav.localMode')}
									</Text>
									<Text numberOfLines={1} style={[styles.profileStatus, { color: user && relayConnected ? palette.accentGreen : palette.textMuted }]}>
										{user ? (relayConnected ? `● ${t('nav.cloudBridgeLive')}` : `○ ${t('nav.cloudActiveRelayOff')}`) : `○ ${t('nav.storedOnDevice')}`}
									</Text>
								</View>
								<Pressable onPress={close} hitSlop={10} style={[styles.closeBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<CloseIcon size={12} color={palette.textMuted} />
								</Pressable>
							</View>

							<View style={styles.statsRow}>
								<View style={[styles.statPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.statText, { color: palette.textMuted }]}>
										{devices.length} {devices.length === 1 ? 'apparaat' : 'apparaten'}
									</Text>
								</View>
								<View style={[styles.statPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<Text style={[styles.statText, { color: palette.textMuted }]}>
										{sites.length} {sites.length === 1 ? 'site' : 'sites'}
									</Text>
								</View>
							</View>
						</View>

						<ScrollView style={styles.drawerScroll} contentContainerStyle={styles.drawerScrollContent}>
							{/* Navigation */}
							<Text style={[styles.sectionLabel, { color: palette.textMuted }]}>{t('nav.section.navigation').toUpperCase()}</Text>
							<View style={styles.navList}>
								{navItems.map((item) => {
									const active = pathname === item.href;
									return (
										<React.Fragment key={item.href}>
											<Pressable
												onPress={() => navigateTo(item.href)}
												style={({ pressed }) => [
													styles.navItem,
													{
														backgroundColor: active ? palette.accentSoft : 'transparent',
														borderColor: active ? palette.accentBorder : 'transparent',
													},
													pressed && { opacity: 0.78 },
												]}
											>
												<View
													style={[
														styles.navIconBox,
														{
															backgroundColor: active ? palette.accent : palette.wellSurface,
															borderColor: active ? palette.accent : palette.borderSubtle,
														},
													]}
												>
													<item.Icon size={16} color={active ? palette.accentContrast : palette.textMuted} strokeWidth={2} />
												</View>
												<View style={styles.navTextCol}>
													<Text style={[styles.navLabel, { color: active ? palette.accentReadable : palette.text }]}>{item.label}</Text>
													<Text style={[styles.navSub, { color: palette.textMuted }]}>{item.subtitle}</Text>
												</View>
											</Pressable>

											{item.href === '/servers' && active && sidebarServers.length > 0 && (
												<View style={[styles.serverSubList, { borderLeftColor: palette.borderSubtle }]}>
													{sidebarServers.map((srv) => {
														const isSelected = selectedServerId === srv.id;
														return (
															<Pressable
																key={srv.id}
																onPress={() => {
																	void Haptics.selectionAsync().catch(() => {});
																	setSelectedServerId(srv.id);
																	close();
																	if (pathname !== '/servers') router.replace('/servers');
																}}
																style={[styles.serverSubItem, isSelected && { backgroundColor: palette.accentSoft }]}
															>
																<View style={[styles.serverSubDot, { backgroundColor: srv.online ? palette.accentGreen : palette.textMuted }]} />
																<Text numberOfLines={1} style={[styles.serverSubText, { color: isSelected ? palette.accent : palette.textMuted }]}>
																	{srv.name.toUpperCase()}
																</Text>
															</Pressable>
														);
													})}
												</View>
											)}
										</React.Fragment>
									);
								})}
							</View>
						</ScrollView>

						{/* Footer */}
						<View
							style={[
								styles.footer,
								{
									borderTopColor: palette.borderSubtle,
									paddingBottom: Math.max(insets.bottom, 14) + 8,
									gap: 8,
								},
							]}
						>
							<Pressable
								onPress={() => {
									close();
									void handleDownloadLatestApk();
								}}
								style={[
									styles.footerBtn,
									{ flexDirection: 'row', gap: 7 },
									mobileUpdate.available
										? { backgroundColor: palette.accent, borderColor: palette.accent }
										: { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
								]}
							>
								{mobileUpdate.available ? <Download size={14} color={palette.accentContrast} strokeWidth={2.2} /> : <RefreshCw size={13} color={palette.textMuted} strokeWidth={2} />}
								<Text style={[styles.footerBtnText, { color: mobileUpdate.available ? palette.accentContrast : palette.text }]}>
									{mobileUpdate.available && mobileUpdate.latestVersion
										? t('update.updateNow', { version: mobileUpdate.latestVersion })
										: `${t('update.checkBtn')} (v${currentAppVersion})`}
								</Text>
							</Pressable>
							{user ? (
								<Pressable onPress={handleLogout} style={[styles.footerBtn, { flexDirection: 'row', gap: 7, backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed }]}>
									<LogOut size={14} color={palette.accentRed} strokeWidth={2} />
									<Text style={[styles.footerBtnText, { color: palette.accentRed }]}>{t('common.logout')}</Text>
								</Pressable>
							) : (
								<Pressable
									onPress={() => navigateTo('/(auth)/login', true)}
									style={[styles.footerBtn, { flexDirection: 'row', gap: 7, backgroundColor: palette.accent, borderColor: palette.accent }]}
								>
									<Cloud size={14} color={palette.accentContrast} strokeWidth={2} />
									<Text style={[styles.footerBtnText, { color: palette.accentContrast }]}>{t('nav.connectCloud')}</Text>
								</Pressable>
							)}
							<View style={styles.legalFooterRow}>
								{(
									[
										['https://xernerx.com/terms', t('legal.termsShort')],
										['https://xernerx.com/privacy', t('legal.privacyShort')],
										['https://xernerx.com/cookies', t('legal.cookiesShort')],
										['https://xernerx.com/security', t('legal.securityShort')],
										['https://xernerx.com/license', t('legal.licenseShort')],
									] as const
								).map(([url, label], idx) => (
									<React.Fragment key={url}>
										{idx > 0 && <Text style={[styles.legalFooterDot, { color: palette.textMuted }]}>·</Text>}
										<Pressable onPress={() => void Linking.openURL(url)}>
											<Text style={[styles.legalFooterLink, { color: palette.textMuted }]}>{label}</Text>
										</Pressable>
									</React.Fragment>
								))}
							</View>
						</View>
					</Animated.View>
				</View>
			</Modal>

			{/* Ctrl+K Search & Filters Modal (mirrors Desktop) */}
			<PulseCommandPalette
				open={commandOpen}
				onClose={() => setCommandOpen(false)}
				items={paletteItems}
				siteFilters={[
					{ id: 'all', label: t('common.all'), count: devices.length },
					...sites.map((s) => ({
						id: s.id,
						label: s.name,
						count: devices.filter((d) => d.siteId === s.id).length,
					})),
				]}
				activeSiteId={selectedSiteId}
				onSelectSiteFilter={(id) => {
					setSelectedSiteId(id);
					if (pathname !== '/') router.replace('/');
				}}
				onAddSite={() => setAddSiteOpen(true)}
			/>

			{/* Add Device Modal */}
			<AddDeviceModal
				visible={addDeviceOpen}
				sites={sites}
				defaultSiteId={selectedSiteId}
				isSynced={Boolean(user)}
				onClose={() => setAddDeviceOpen(false)}
				onSubmit={async (input) => {
					const created = await addDevice(input);
					showToast('ok', `"${created.name}" opgeslagen ${user ? '(gesynct)' : '(lokaal)'}`);
				}}
			/>

			{/* Add Site Modal */}
			<AddSiteModal
				visible={addSiteOpen}
				onClose={() => setAddSiteOpen(false)}
				onSubmit={async (name) => {
					const created = await addSite(name);
					setSelectedSiteId(created.id);
					showToast('ok', `Site "${created.name}" toegevoegd`);
				}}
			/>

			{/* Cloud Sync prompt when waking from Command Palette without Cloud Sync */}
			<PulseConfirmModal
				visible={cloudWakePrompt}
				title="Xernerx Cloud Sync"
				message="In Expo Go vereist Wake-on-LAN op afstand (via je Desktop WOL-Bridge) Xernerx Cloud Sync. Wil je Cloud Sync aanzetten?"
				confirmLabel="Cloud Sync"
				onConfirm={() => {
					setCloudWakePrompt(false);
					router.push('/(auth)/login');
				}}
				onCancel={() => setCloudWakePrompt(false)}
			/>

			{/* Global Toast Banner */}
			{toast && (
				<View pointerEvents="none" style={[styles.globalToastWrap, { bottom: Math.max(insets.bottom, 16) + 12 }]}>
					<View
						style={[
							styles.globalToast,
							{
								backgroundColor: palette.foreground,
								borderColor: toast.type === 'pending' ? palette.accent : toast.type === 'ok' ? palette.accentGreen : palette.accentRed,
								flexDirection: 'row',
								alignItems: 'center',
								gap: 8,
							},
						]}
					>
						{toast.type === 'pending' && <ActivityIndicator size="small" color={palette.accent} />}
						<Text style={[styles.globalToastText, { color: toast.type === 'pending' ? palette.text : toast.type === 'ok' ? palette.accentGreen : palette.accentRed }]}>{toast.text}</Text>
					</View>
				</View>
			)}
		</PulseSidebarContext.Provider>
	);
}

export function usePulseSidebar(): PulseSidebarContextValue {
	const ctx = useContext(PulseSidebarContext);
	if (!ctx) throw new Error('usePulseSidebar must be used inside PulseSidebarProvider');
	return ctx;
}

const styles = StyleSheet.create({
	topBar: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: SPACING.md,
		paddingBottom: 8,
	},
	avatarTrigger: {
		alignSelf: 'flex-start',
	},
	leftBrandRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	wordmarkWrap: {
		justifyContent: 'center',
	},
	wordmarkTop: {
		fontSize: 8.5,
		fontWeight: '900',
		letterSpacing: 2.2,
		lineHeight: 10,
	},
	wordmarkMain: {
		fontSize: 16,
		fontWeight: '900',
		letterSpacing: -0.4,
		lineHeight: 17,
	},
	serverSubList: {
		marginLeft: 20,
		paddingLeft: 10,
		marginTop: 2,
		marginBottom: 4,
		borderLeftWidth: 1,
		gap: 2,
	},
	serverSubItem: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		borderRadius: 9,
		paddingHorizontal: 10,
		paddingVertical: 7,
	},
	serverSubDot: {
		width: 6,
		height: 6,
		borderRadius: 99,
	},
	serverSubText: {
		fontSize: 10.5,
		fontWeight: '800',
		letterSpacing: 0.6,
		flex: 1,
	},
	legalFooterRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 5,
		marginTop: 4,
	},
	legalFooterLink: {
		fontSize: 10,
		fontWeight: '600',
	},
	legalFooterDot: {
		fontSize: 10,
	},
	triggerPressed: {
		opacity: 0.78,
		transform: [{ scale: 0.94 }],
	},
	rightActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	headerIconBtn: {
		width: 36,
		height: 36,
		borderRadius: RADII.pill,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarCircle: {
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	avatarInitials: {
		fontWeight: '800',
		letterSpacing: 0.4,
	},
	silhouetteWrap: {
		alignItems: 'center',
		justifyContent: 'flex-start',
	},
	silhouetteHead: {},
	silhouetteBody: {},
	statusDot: {
		position: 'absolute',
		right: -1,
		bottom: -1,
		borderWidth: 2,
	},
	modalRoot: {
		flex: 1,
		flexDirection: 'row',
	},
	backdrop: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: 'rgba(0, 0, 0, 0.58)',
	},
	drawer: {
		height: '100%',
		borderRightWidth: 1,
		shadowColor: '#000',
		shadowOffset: { width: 6, height: 0 },
		shadowOpacity: 0.35,
		shadowRadius: 16,
		elevation: 18,
	},
	profileHeader: {
		paddingHorizontal: SPACING.md,
		paddingBottom: 14,
		borderBottomWidth: 1,
	},
	profileTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	profileInfo: {
		flex: 1,
	},
	profileName: {
		fontSize: 16,
		fontWeight: '800',
	},
	profileStatus: {
		fontSize: 11,
		fontWeight: '600',
		marginTop: 2,
	},
	closeBtn: {
		width: 30,
		height: 30,
		borderRadius: RADII.pill,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	statsRow: {
		flexDirection: 'row',
		gap: 8,
		marginTop: 12,
	},
	statPill: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 4,
	},
	statText: {
		fontSize: 11,
		fontWeight: '600',
	},
	drawerScroll: {
		flex: 1,
	},
	drawerScrollContent: {
		padding: SPACING.md,
		paddingBottom: 24,
	},
	sectionLabel: {
		fontSize: 10,
		fontWeight: '800',
		letterSpacing: 1.1,
		marginBottom: 8,
		paddingHorizontal: 4,
	},
	navList: {
		gap: 6,
	},
	navItem: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingHorizontal: 10,
		paddingVertical: 10,
		borderRadius: RADII.control,
		borderWidth: 1,
	},
	navIconBox: {
		width: 34,
		height: 34,
		borderRadius: RADII.row,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	navIcon: {
		fontSize: 14,
		fontWeight: '700',
	},
	navTextCol: {
		flex: 1,
	},
	navLabel: {
		fontSize: 14,
		fontWeight: '700',
	},
	navSub: {
		fontSize: 11,
		marginTop: 1,
	},
	footer: {
		paddingHorizontal: SPACING.md,
		paddingTop: 12,
		borderTopWidth: 1,
	},
	footerBtn: {
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingVertical: 12,
		alignItems: 'center',
	},
	footerBtnText: {
		fontSize: 13,
		fontWeight: '800',
	},
	globalToastWrap: {
		position: 'absolute',
		left: SPACING.md,
		right: SPACING.md,
		alignItems: 'center',
	},
	globalToast: {
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 16,
		paddingVertical: 11,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.3,
		shadowRadius: 12,
		elevation: 10,
	},
	globalToastText: {
		fontSize: 12,
		fontWeight: '700',
	},
});
