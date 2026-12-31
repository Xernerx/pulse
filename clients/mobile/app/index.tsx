/** @format */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Bell, BellOff, Check, Copy, Download, ExternalLink, Gamepad2, Info, Lock, Moon, Power, RotateCw, Trash2, X, Zap } from 'lucide-react-native';
import { resolveRdpTarget, supportsComputerActions, supportsWakeOnLan, type Device, type PowerAction } from '@xernerx/pulse-shared';
import { CloseIcon, DeviceTypeIcon, GlobeIcon, MonitorIcon, OsIcon } from '../src/components/PulseIcons';
import { usePulseSidebar } from '../src/components/PulseSidebar';
import { PulseConfirmModal } from '../src/components/PulseUi';
import { usePulseI18n } from '../src/i18n';
import { requestNotificationPermissionAsync } from '../src/notifications';
import { usePulseSession } from '../src/session';
import { FONTS, RADII, SPACING } from '../src/theme/tokens';
import { useXernerxTheme } from '../src/theme/ThemeProvider';

function getFallbackBg(device: Device): { base: string; glow: string } {
	if (device.deviceType === 'console' || device.os === 'playstation') return { base: '#0c1630', glow: 'rgba(37, 99, 235, 0.36)' };
	if (device.deviceType === 'server') return { base: '#1a1312', glow: 'rgba(249, 115, 22, 0.28)' };
	if (device.deviceType === 'nas') return { base: '#0e1917', glow: 'rgba(16, 185, 129, 0.26)' };
	if (device.os === 'windows') return { base: '#121024', glow: 'rgba(139, 124, 246, 0.34)' };
	if (device.os === 'macos') return { base: '#191224', glow: 'rgba(168, 85, 247, 0.30)' };
	return { base: '#13131b', glow: 'rgba(139, 124, 246, 0.24)' };
}

async function quickProbeHost(host: string): Promise<{ reachable: boolean; latencyMs?: number }> {
	const ports = [5357, 80, 443, 4000, 4050, 4060, 8080, 8008, 8009, 8123, 631];
	const start = Date.now();
	const probe = (port: number) =>
		new Promise<number | null>((resolve) => {
			const ctrl = new AbortController();
			const timer = setTimeout(() => {
				ctrl.abort();
				resolve(null);
			}, 1100);
			fetch(`http://${host}:${port}/`, { method: 'GET', signal: ctrl.signal })
				.then(() => {
					clearTimeout(timer);
					resolve(Math.max(1, Date.now() - start));
				})
				.catch((err) => {
					clearTimeout(timer);
					const elapsed = Date.now() - start;
					if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
						resolve(null);
						return;
					}
					// Fast TCP RST (< 600ms) indicates host is alive on LAN even when port is closed
					if (elapsed < 600) {
						resolve(Math.max(1, elapsed));
					} else {
						resolve(null);
					}
				});
		});

	const results = await Promise.all(ports.map(probe));
	const hits = results.filter((ms): ms is number => typeof ms === 'number');
	if (hits.length === 0) return { reachable: false };
	return { reachable: true, latencyMs: Math.min(...hits) };
}

export default function MobileDashboardScreen() {
	const router = useRouter();
	const { palette } = useXernerxTheme();
	const { locale, t } = usePulseI18n();
	const { ready, user, sites, devices, loading, client, patchDeviceState, toggleDeviceNotify, deleteDevice, refresh } = usePulseSession();
	const { selectedSiteId, setSelectedSiteId, openAddDevice, showToast } = usePulseSidebar();

	const [openInfoIds, setOpenInfoIds] = useState<Record<string, boolean>>({});
	const [copiedKey, setCopiedKey] = useState<string | null>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const [pingMsMap, setPingMsMap] = useState<Record<string, number | undefined>>({});
	const [pingingMap, setPingingMap] = useState<Record<string, boolean>>({});
	const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({});
	const [pendingActions, setPendingActions] = useState<Record<string, { action: 'wake' | PowerAction; name: string; phase: 'starting' | 'rebooting'; startedAt: number }>>({});
	const prevOnlineRef = useRef<Map<string, boolean>>(new Map());

	useEffect(() => {
		return () => {
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
		};
	}, []);

	const copyValue = useCallback(
		(key: string, value?: string | null) => {
			const text = value?.trim();
			if (!text) return;
			void Clipboard.setStringAsync(text).catch(() => {});
			void Haptics.selectionAsync().catch(() => {});
			setCopiedKey(key);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				setCopiedKey((prev) => (prev === key ? null : prev));
			}, 1600);
			showToast('ok', `Copied ${text}`);
		},
		[showToast]
	);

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

	const getPendingActionLabel = useCallback(
		(deviceId: string): string | undefined => {
			const entry = pendingActions[deviceId];
			if (!entry) return undefined;
			if (entry.action === 'wake') return t('action.wakePill');
			if (entry.action === 'shutdown') return t('action.shutdownPill');
			if (entry.action === 'sleep') return t('action.sleepPill');
			return t('action.restartPill');
		},
		[pendingActions, t]
	);

	useEffect(() => {
		const entries = Object.entries(pendingActions);
		if (entries.length === 0) return;

		const byId = new Map(devices.map((d) => [d.id, d]));
		const nextMap: typeof pendingActions = { ...pendingActions };
		let mutated = false;

		for (const [id, entry] of entries) {
			const dev = byId.get(id);
			if (!dev) {
				delete nextMap[id];
				mutated = true;
				continue;
			}
			if (entry.action === 'wake' && dev.online) {
				delete nextMap[id];
				mutated = true;
				void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
				showToast('ok', t('action.wakeDone', { name: entry.name }));
			} else if (entry.action === 'shutdown' && !dev.online) {
				delete nextMap[id];
				mutated = true;
				void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
				showToast('ok', t('action.shutdownDone', { name: entry.name }));
			} else if (entry.action === 'sleep' && !dev.online) {
				delete nextMap[id];
				mutated = true;
				void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
				showToast('ok', t('action.sleepDone', { name: entry.name }));
			} else if (entry.action === 'restart') {
				if (entry.phase === 'starting' && !dev.online) {
					nextMap[id] = { ...entry, phase: 'rebooting' };
					mutated = true;
					showToast('pending', t('action.restartRebooting', { name: entry.name }));
				} else if (entry.phase === 'rebooting' && dev.online) {
					delete nextMap[id];
					mutated = true;
					void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
					showToast('ok', t('action.restartDone', { name: entry.name }));
				}
			}
		}

		if (mutated) {
			setPendingActions(nextMap);
		}
	}, [devices, pendingActions, showToast, t]);

	// Show in-app status toast when a watched device flips online/offline (OS notification & haptic fire globally in PulseSessionProvider)
	useEffect(() => {
		if (!ready) return;
		const prevMap = prevOnlineRef.current;
		for (const d of devices) {
			const prevOnline = prevMap.get(d.id);
			prevMap.set(d.id, d.online);
			if (prevOnline === undefined || prevOnline === d.online) continue;
			if (!d.notifyOnStatusChange) continue;

			const title = d.online ? t('devices.notifyOnlineTitle', { name: d.name }) : t('devices.notifyOfflineTitle', { name: d.name });
			if (!pendingActions[d.id]) {
				showToast(d.online ? 'ok' : 'err', title);
			}
		}
	}, [ready, devices, pendingActions, showToast, t]);

	const handleToggleNotify = async (device: Device) => {
		void Haptics.selectionAsync().catch(() => {});
		const nextVal = !device.notifyOnStatusChange;
		if (nextVal) {
			const perm = await requestNotificationPermissionAsync();
			if (!perm.granted) {
				Alert.alert(
					locale === 'nl' ? 'Meldingen uitgeschakeld' : 'Notifications disabled',
					locale === 'nl'
						? 'Sta meldingen voor Xernerx Pulse toe in je telefooninstellingen om online/offline notificaties te ontvangen.'
						: 'Allow notifications for Xernerx Pulse in your device settings to receive online/offline alerts.',
					[
						{ text: t('common.cancel'), style: 'cancel' },
						{
							text: locale === 'nl' ? 'Instellingen openen' : 'Open Settings',
							onPress: () => {
								void Linking.openSettings().catch(() => {});
							},
						},
					]
				);
			}
		}
		try {
			await toggleDeviceNotify(device.id, nextVal);
			showToast('ok', nextVal ? t('devices.notifyEnabledToast', { name: device.name }) : t('devices.notifyDisabledToast', { name: device.name }));
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Update failed');
		}
	};

	useEffect(() => {
		if (Object.keys(pendingActions).length === 0) return;
		const timer = setInterval(() => {
			const now = Date.now();
			setPendingActions((prev) => {
				let changed = false;
				const next = { ...prev };
				for (const [id, entry] of Object.entries(prev)) {
					if (now - entry.startedAt > 90_000) {
						delete next[id];
						changed = true;
						if (entry.action === 'wake') {
							showToast('err', t('action.wakeTimeout', { name: entry.name }));
						}
					}
				}
				return changed ? next : prev;
			});
		}, 5000);
		return () => clearInterval(timer);
	}, [pendingActions, showToast, t]);

	const toggleInfo = (deviceId: string) => {
		void Haptics.selectionAsync().catch(() => {});
		setOpenInfoIds((prev) => ({ ...prev, [deviceId]: !prev[deviceId] }));
	};

	const pollConsoleDevice = useCallback(
		async (device: Device): Promise<{ online: boolean; consoleState: 'awake' | 'standby' | 'off'; telemetry?: Partial<NonNullable<Device['telemetry']>> | null } | null> => {
			if (!device.consolePlatform || !device.lanIp) return null;
			const now = new Date().toISOString();
			if (user && !device.id.startsWith('local_')) {
				const res = await client.pollConsole(device.id);
				patchDeviceState(device.id, {
					online: res.online,
					lastSeenAt: res.online ? now : device.lastSeenAt,
					telemetry: {
						...(device.telemetry ?? { cpuPercent: 0, ramPercent: 0, ramUsedMb: 0, ramTotalMb: 0, uptimeSeconds: 0, os: 'playstation' as const, timestamp: now }),
						...(res.telemetry ?? {}),
						consoleState: res.consoleState,
						timestamp: now,
					},
				});
				return { online: res.online, consoleState: res.consoleState, telemetry: res.telemetry };
			}
			// Direct LAN fallback for PS3 HEN + webMAN MOD
			if (device.consolePlatform === 'ps3') {
				const ctrl = new AbortController();
				const timer = setTimeout(() => ctrl.abort(), 2500);
				try {
					const resp = await fetch(`http://${device.lanIp}/cpursx.ps3`, { signal: ctrl.signal });
					clearTimeout(timer);
					if (!resp.ok) return { online: false, consoleState: 'off', telemetry: {} };
					const html = await resp.text();
					const cpuMatch = html.match(/CPU:\s*(\d{1,3})\s*°?\s*C/i);
					const rsxMatch = html.match(/RSX:\s*(\d{1,3})\s*°?\s*C/i);
					const fanMatch = html.match(/FAN:\s*(\d{1,3})\s*%/i);
					const telemetry: Partial<NonNullable<Device['telemetry']>> = {
						consoleState: 'awake',
						webmanActive: true,
						...(cpuMatch?.[1] ? { cpuTempC: Number(cpuMatch[1]) } : {}),
						...(rsxMatch?.[1] ? { gpuTempC: Number(rsxMatch[1]) } : {}),
						...(fanMatch?.[1] ? { fanPercent: Number(fanMatch[1]) } : {}),
					};
					patchDeviceState(device.id, {
						online: true,
						lastSeenAt: now,
						telemetry: {
							...(device.telemetry ?? { cpuPercent: 0, ramPercent: 0, ramUsedMb: 0, ramTotalMb: 0, uptimeSeconds: 0, os: 'playstation' as const, timestamp: now }),
							...telemetry,
							timestamp: now,
						},
					});
					return { online: true, consoleState: 'awake', telemetry };
				} catch {
					clearTimeout(timer);
					patchDeviceState(device.id, { online: false });
					return { online: false, consoleState: 'off', telemetry: {} };
				}
			}
			return null;
		},
		[client, patchDeviceState, user]
	);

	const devicesRef = useRef<Device[]>(devices);
	useEffect(() => {
		devicesRef.current = devices;
	}, [devices]);

	const pollGenericViaMesh = useCallback(
		async (list: Device[]) => {
			if (!user) return;
			const bySite = new Map<string, string[]>();
			for (const d of list) {
				if (d.kind !== 'generic' || d.consolePlatform || d.id.startsWith('local_')) continue;
				if (!d.lanIp && !d.tailscaleIp && !d.macAddress) continue;
				const arr = bySite.get(d.siteId) ?? [];
				arr.push(d.id);
				bySite.set(d.siteId, arr);
			}
			if (bySite.size === 0) return;
			const batches = await Promise.all(
				Array.from(bySite.entries()).map(async ([siteId, ids]) => {
					try {
						const res = await client.pingSite(siteId, ids);
						return res.results;
					} catch {
						return [];
					}
				})
			);
			const results = batches.flat();
			if (results.length === 0) return;
			const now = new Date().toISOString();
			setPingMsMap((prev) => {
				const next = { ...prev };
				for (const r of results) {
					next[r.deviceId] = r.online ? r.latencyMs : undefined;
				}
				return next;
			});
			for (const r of results) {
				patchDeviceState(r.deviceId, {
					online: r.online,
					...(r.resolvedIp ? { lanIp: r.resolvedIp } : {}),
					...(r.online ? { lastSeenAt: now } : {}),
				});
			}
		},
		[client, patchDeviceState, user]
	);

	const genericDeviceKey = useMemo(
		() =>
			devices
				.filter((d) => d.kind === 'generic' && !d.consolePlatform && !d.id.startsWith('local_'))
				.map((d) => d.id)
				.join(','),
		[devices]
	);

	useEffect(() => {
		if (!ready || !user || !genericDeviceKey) return;
		void pollGenericViaMesh(devicesRef.current);
		const timer = setInterval(() => {
			void pollGenericViaMesh(devicesRef.current);
		}, 25_000);
		return () => clearInterval(timer);
	}, [genericDeviceKey, pollGenericViaMesh, ready, user]);

	const handleRefreshAll = useCallback(async () => {
		await refresh();
		const list = devicesRef.current;
		const consoles = list.filter((d) => Boolean(d.consolePlatform && d.lanIp));
		await Promise.all([pollGenericViaMesh(list), ...consoles.map((c) => pollConsoleDevice(c).catch(() => null))]);
	}, [pollConsoleDevice, pollGenericViaMesh, refresh]);

	const handlePing = async (device: Device) => {
		const host = device.lanIp || device.tailscaleIp;
		if (!host && !device.macAddress) {
			showToast('err', t('toast.pingNoIp', { name: device.name }));
			return;
		}
		setPingingMap((prev) => ({ ...prev, [device.id]: true }));
		showToast('pending', t('action.pingPending', { name: device.name }));
		try {
			if (device.consolePlatform) {
				const res = await pollConsoleDevice(device);
				if (res?.online) {
					const extra = res.telemetry?.nowPlaying ? ` • ${res.telemetry.nowPlaying}` : typeof res.telemetry?.cpuTempC === 'number' ? ` • CELL ${res.telemetry.cpuTempC}°C` : '';
					showToast('ok', `${t('toast.pingOnlineNoMs', { name: device.name })}${extra}`);
				} else if (res?.consoleState === 'standby') {
					showToast('ok', `${device.name}: Rest Mode (Standby)`);
				} else {
					showToast('err', t('toast.pingOffline', { name: device.name }));
				}
				return;
			}
			if (user && !device.id.startsWith('local_')) {
				try {
					const meshRes = await client.pingSite(device.siteId, [device.id]);
					const hit = meshRes.results.find((r) => r.deviceId === device.id);
					if (hit) {
						setPingMsMap((prev) => ({ ...prev, [device.id]: hit.online ? hit.latencyMs : undefined }));
						patchDeviceState(device.id, {
							online: hit.online,
							...(hit.resolvedIp ? { lanIp: hit.resolvedIp } : {}),
							...(hit.online ? { lastSeenAt: new Date().toISOString() } : {}),
						});
						if (hit.online) {
							showToast('ok', typeof hit.latencyMs === 'number' ? t('toast.pingOnline', { name: device.name, ms: hit.latencyMs }) : t('toast.pingOnlineNoMs', { name: device.name }));
						} else {
							showToast('err', t('toast.pingOffline', { name: device.name }));
						}
						return;
					}
				} catch {
					// Fall back to direct LAN probe if bridge is offline
				}
			}
			if (!host) {
				showToast('err', t('toast.pingOffline', { name: device.name }));
				return;
			}
			const res = await quickProbeHost(host);
			if (res.reachable) {
				setPingMsMap((prev) => ({ ...prev, [device.id]: res.latencyMs }));
				patchDeviceState(device.id, { online: true, lastSeenAt: new Date().toISOString() });
				showToast('ok', typeof res.latencyMs === 'number' ? t('toast.pingOnline', { name: device.name, ms: res.latencyMs }) : t('toast.pingOnlineNoMs', { name: device.name }));
			} else {
				setPingMsMap((prev) => ({ ...prev, [device.id]: undefined }));
				patchDeviceState(device.id, { online: false });
				showToast('err', t('toast.pingOffline', { name: device.name }));
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : t('toast.pingOffline', { name: device.name }));
		} finally {
			setPingingMap((prev) => ({ ...prev, [device.id]: false }));
		}
	};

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
		setPendingActions((prev) => ({
			...prev,
			[device.id]: { action: 'wake', name: device.name, phase: 'starting', startedAt: Date.now() },
		}));
		showToast('pending', t('action.wakePending', { name: device.name }));
		try {
			const res = await client.wakeDevice(device);
			if (res.bridgeNames && res.bridgeNames.length > 0) {
				showToast('pending', `${t('action.wakePending', { name: device.name })} (${res.bridgeNames.join(', ')})`);
			}
			// Follow-up bridge pings so generic / pre-login PCs flip online quickly
			if (!device.id.startsWith('local_')) {
				const checkOnline = async () => {
					try {
						const pingRes = await client.pingSite(device.siteId, [device.id]);
						const hit = pingRes.results.find((r) => r.deviceId === device.id);
						if (hit?.online) {
							patchDeviceState(device.id, {
								online: true,
								lastSeenAt: new Date().toISOString(),
								...(hit.resolvedIp ? { lanIp: hit.resolvedIp } : {}),
							});
						}
					} catch {
						// best effort
					}
				};
				setTimeout(() => void checkOnline(), 8_000);
				setTimeout(() => void checkOnline(), 20_000);
			}
		} catch (err) {
			setPendingActions((prev) => {
				const next = { ...prev };
				delete next[device.id];
				return next;
			});
			await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
			showToast('err', err instanceof Error ? err.message : 'Wake failed');
		}
	};

	const requestPower = (device: Device, action: PowerAction) => {
		const isPs3 = device.consolePlatform === 'ps3';
		if (!user && !isPs3) {
			showToast('err', t('toast.mobilePowerNeedsCloud'));
			return;
		}
		if (isPs3 && action === 'sleep') return;
		setConfirmModal({
			title: t('devices.powerConfirmTitle', { action: action.toUpperCase() }),
			message: t('devices.powerConfirmMessage', { action: action.toUpperCase(), name: device.name }),
			confirmLabel: action.toUpperCase(),
			danger: action === 'shutdown',
			onConfirm: async () => {
				setConfirmModal(null);
				const pendingMsg =
					action === 'shutdown'
						? t('action.shutdownPending', { name: device.name })
						: action === 'sleep'
							? t('action.sleepPending', { name: device.name })
							: t('action.restartPending', { name: device.name });
				setPendingActions((prev) => ({
					...prev,
					[device.id]: { action, name: device.name, phase: 'starting', startedAt: Date.now() },
				}));
				showToast('pending', pendingMsg);
				try {
					await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
					if (isPs3 && (!user || device.id.startsWith('local_')) && device.lanIp) {
						await fetch(`http://${device.lanIp}/${action === 'restart' ? 'restart.ps3' : 'shutdown.ps3'}`);
						setPendingActions((prev) => {
							const next = { ...prev };
							delete next[device.id];
							return next;
						});
						showToast('ok', `${device.name}: ${action} verzonden via webMAN MOD`);
					} else {
						await client.sendPowerAction(device.id, action);
					}
				} catch (err) {
					setPendingActions((prev) => {
						const next = { ...prev };
						delete next[device.id];
						return next;
					});
					showToast('err', err instanceof Error ? err.message : 'Power failed');
				}
			},
		});
	};

	const requestRemoteUpdate = (device: Device) => {
		if (!user) return;
		setConfirmModal({
			title: `Update ${device.name}`,
			message: `Remote self-update starten op "${device.name}"? De headless agent haalt de nieuwste versie op en herstart automatisch.`,
			confirmLabel: 'Update',
			onConfirm: async () => {
				setConfirmModal(null);
				setUpdatingIds((prev) => ({ ...prev, [device.id]: true }));
				showToast('pending', `Bezig met updaten van ${device.name}...`);
				try {
					const res = await client.triggerDeviceUpdate(device.id);
					await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
					showToast('ok', res.message || `${device.name} bijgewerkt`);
				} catch (err) {
					showToast('err', err instanceof Error ? err.message : 'Remote update failed');
				} finally {
					setUpdatingIds((prev) => ({ ...prev, [device.id]: false }));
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
			refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void handleRefreshAll()} tintColor={palette.accent} />}
		>
			{activeSiteName && (
				<View style={styles.activeFilterRow}>
					<Pressable onPress={() => setSelectedSiteId('all')} style={[styles.activeFilterPill, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
						<Text style={[styles.activeFilterText, { color: palette.accentReadable }]}>Site: {activeSiteName}</Text>
						<CloseIcon size={11} color={palette.accentReadable} />
					</Pressable>
				</View>
			)}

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
					const isConsole = device.deviceType === 'console' || Boolean(device.consolePlatform);
					const isPs3 = device.consolePlatform === 'ps3';
					const isPs4Or5 = device.consolePlatform === 'ps4' || device.consolePlatform === 'ps5';
					const host = device.tailscaleIp || device.lanIp;
					const infoOpen = Boolean(openInfoIds[device.id]);
					const pingMs = pingMsMap[device.id];
					const isPinging = Boolean(pingingMap[device.id]);
					const isOnline = device.online || typeof pingMs === 'number';
					const isStandby = !isOnline && device.telemetry?.consoleState === 'standby';
					const fallback = getFallbackBg(device);
					const siteName = siteById.get(device.siteId)?.name || t('common.local');
					const osFullLabel = device.consolePlatform ? device.consolePlatform.toUpperCase() : device.osVersion || device.os.toUpperCase();
					const ramUsedGb = device.telemetry ? (device.telemetry.ramUsedMb / 1024).toFixed(1) : null;
					const ramTotalGb = device.telemetry ? (device.telemetry.ramTotalMb / 1024).toFixed(0) : null;
					const hasConsoleTemps = typeof device.telemetry?.cpuTempC === 'number' || typeof device.telemetry?.gpuTempC === 'number';

					return (
						<View
							key={device.id}
							style={[
								styles.card,
								{
									backgroundColor: palette.cardSurface,
									borderColor: isOnline ? palette.accentBorder : palette.borderSubtle,
								},
							]}
						>
							{/* Wallpaper Hero Header */}
							<View style={[styles.hero, { backgroundColor: fallback.base }]}>
								{device.wallpaperDataUrl ? (
									<Image source={{ uri: device.wallpaperDataUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
								) : (
									<View style={StyleSheet.absoluteFill}>
										<View style={[styles.fallbackGlow, { backgroundColor: fallback.glow }]} />
										<View style={styles.fallbackWatermark}>
											<DeviceTypeIcon type={device.deviceType} size={92} color="rgba(255,255,255,0.06)" />
										</View>
									</View>
								)}

								{/* Scrim for crisp contrast over any wallpaper */}
								<View style={styles.heroScrimTop} />
								<View style={styles.heroScrimBottom} />

								{/* Floating Top Controls: Status Pill (left) + `i` Info & Delete (right) */}
								<View style={styles.heroTopBar}>
									<View style={styles.heroLeftPills}>
										{getPendingActionLabel(device.id) ? (
											<View style={[styles.statusPill, { borderColor: palette.accent }]}>
												<ActivityIndicator size="small" color={palette.accent} style={{ transform: [{ scale: 0.65 }], marginHorizontal: -3 }} />
												<Text style={styles.statusPillText}>{getPendingActionLabel(device.id)}</Text>
											</View>
										) : (
											<View style={styles.statusPill}>
												<View style={[styles.statusDot, { backgroundColor: isOnline ? palette.accentGreen : isStandby ? '#fb923c' : '#71717a' }]} />
												<Text style={styles.statusPillText}>{isOnline ? t('common.online') : isStandby ? 'Rest Mode' : t('common.offline')}</Text>
												{typeof pingMs === 'number' && <Text style={styles.pingBadgeText}>{pingMs} ms</Text>}
											</View>
										)}
										{device.capabilities.wolBridge && !device.roaming && (
											<View style={styles.bridgePill}>
												<Text style={styles.bridgePillText}>{t('devices.bridge')}</Text>
											</View>
										)}
										{device.roaming && (
											<View style={[styles.bridgePill, { borderColor: 'rgba(56,189,248,0.45)', backgroundColor: 'rgba(14,165,233,0.22)' }]}>
												<Text style={[styles.bridgePillText, { color: '#bae6fd' }]}>Roaming</Text>
											</View>
										)}
										{device.telemetry?.nowPlaying && (
											<View
												style={[
													styles.bridgePill,
													{
														borderColor: 'rgba(96,165,250,0.4)',
														backgroundColor: 'rgba(37,99,235,0.28)',
														maxWidth: 150,
														flexDirection: 'row',
														alignItems: 'center',
														gap: 4,
													},
												]}
											>
												<Gamepad2 size={11} color="#dbeafe" strokeWidth={2.1} />
												<Text numberOfLines={1} style={[styles.bridgePillText, { color: '#dbeafe', flexShrink: 1 }]}>
													{device.telemetry.nowPlaying}
												</Text>
											</View>
										)}
									</View>

									<View style={styles.heroRightBtns}>
										{device.appVersion && (
											<View style={styles.versionPill}>
												<Text style={styles.versionPillText}>v{device.appVersion.replace(/^v/i, '')}</Text>
											</View>
										)}
										<Pressable
											onPress={() => void handleToggleNotify(device)}
											hitSlop={8}
											style={[styles.heroIconBtn, device.notifyOnStatusChange && { backgroundColor: palette.accent, borderColor: palette.accent }]}
										>
											{device.notifyOnStatusChange ? (
												<Bell size={13} color={palette.accentContrast} strokeWidth={2.2} />
											) : (
												<BellOff size={13} color="rgba(255,255,255,0.85)" strokeWidth={2} />
											)}
										</Pressable>

										<Pressable
											onPress={() => toggleInfo(device.id)}
											hitSlop={8}
											style={[styles.heroIconBtn, infoOpen && { backgroundColor: palette.accent, borderColor: palette.accent }]}
										>
											{infoOpen ? <X size={13} color={palette.accentContrast} strokeWidth={2.2} /> : <Info size={13} color="rgba(255,255,255,0.85)" strokeWidth={2} />}
										</Pressable>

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
											hitSlop={8}
											style={styles.heroIconBtn}
										>
											<Trash2 size={13} color="rgba(255,255,255,0.85)" strokeWidth={2} />
										</Pressable>
									</View>
								</View>

								{/* Bottom Identity Overlay: Name + Globe & OS Icon Chips */}
								{!infoOpen ? (
									<View style={styles.heroBottomBar}>
										<View style={styles.heroIdentity}>
											<View style={styles.heroDeviceIcon}>
												<DeviceTypeIcon type={device.deviceType} size={15} color="#ffffff" />
											</View>
											<Text numberOfLines={1} style={[styles.deviceName, { flex: 1 }]}>
												{device.name}
											</Text>
										</View>
										<View style={styles.heroMetaIcons}>
											<Pressable onPress={() => showToast('ok', siteName)} hitSlop={6} style={styles.metaIconChip}>
												<GlobeIcon size={12} color="#ffffff" />
											</Pressable>
											<Pressable onPress={() => showToast('ok', osFullLabel)} hitSlop={6} style={styles.metaIconChip}>
												<OsIcon os={device.os} size={11} color="#ffffff" />
											</Pressable>
										</View>
									</View>
								) : (
									/* Info Overlay (`i` button): IP, MAC, Ping, CPU & RAM */
									<View style={styles.infoOverlay}>
										<View style={styles.infoGrid}>
											<View style={styles.infoCell}>
												<Text style={styles.infoLabel}>{t('devices.infoIp')}</Text>
												{device.lanIp ? (
													<Pressable onPress={() => copyValue(`${device.id}-ip`, device.lanIp)} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
														<Text numberOfLines={1} style={[styles.infoValue, { flexShrink: 1 }]}>
															{device.lanIp}
														</Text>
														{copiedKey === `${device.id}-ip` ? (
															<Check size={12} color="#34d399" strokeWidth={2.5} />
														) : (
															<Copy size={11} color="rgba(255,255,255,0.55)" strokeWidth={2} />
														)}
													</Pressable>
												) : (
													<Text numberOfLines={1} style={styles.infoValue}>
														-
													</Text>
												)}
												{device.tailscaleIp && (
													<Pressable
														onPress={() => copyValue(`${device.id}-ts`, device.tailscaleIp)}
														hitSlop={4}
														style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
													>
														<Text numberOfLines={1} style={[styles.infoSubValue, { color: '#c4b5fd', flexShrink: 1 }]}>
															TS {device.tailscaleIp}
														</Text>
														{copiedKey === `${device.id}-ts` ? (
															<Check size={10} color="#34d399" strokeWidth={2.5} />
														) : (
															<Copy size={10} color="rgba(196,181,253,0.7)" strokeWidth={2} />
														)}
													</Pressable>
												)}
											</View>

											<View style={styles.infoCell}>
												<Text style={styles.infoLabel}>{t('devices.infoMac')}</Text>
												{device.macAddress ? (
													<Pressable
														onPress={() => copyValue(`${device.id}-mac`, device.macAddress)}
														hitSlop={6}
														style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
													>
														<Text numberOfLines={1} style={[styles.infoValue, { flexShrink: 1 }]}>
															{device.macAddress}
														</Text>
														{copiedKey === `${device.id}-mac` ? (
															<Check size={12} color="#34d399" strokeWidth={2.5} />
														) : (
															<Copy size={11} color="rgba(255,255,255,0.55)" strokeWidth={2} />
														)}
													</Pressable>
												) : (
													<Text numberOfLines={1} style={styles.infoValue}>
														-
													</Text>
												)}
												<Text numberOfLines={1} style={styles.infoSubValue}>
													{device.deviceType.toUpperCase()} • {isManaged ? t('devices.appDevice') : t('devices.generic')}
												</Text>
											</View>
										</View>

										{hasConsoleTemps && device.telemetry ? (
											<View style={styles.meterRow}>
												{typeof device.telemetry.cpuTempC === 'number' && (
													<View style={styles.meterCol}>
														<View style={styles.meterHeader}>
															<Text style={styles.infoLabel}>CELL</Text>
															<Text style={styles.meterValue}>{device.telemetry.cpuTempC}°C</Text>
														</View>
														<View style={styles.meterTrack}>
															<View
																style={[
																	styles.meterFill,
																	{
																		backgroundColor: device.telemetry.cpuTempC >= 72 ? '#ef4444' : '#38bdf8',
																		width: `${Math.min(100, Math.max(8, device.telemetry.cpuTempC))}%`,
																	},
																]}
															/>
														</View>
													</View>
												)}
												{typeof device.telemetry.gpuTempC === 'number' && (
													<View style={styles.meterCol}>
														<View style={styles.meterHeader}>
															<Text style={styles.infoLabel}>RSX</Text>
															<Text style={styles.meterValue}>{device.telemetry.gpuTempC}°C</Text>
														</View>
														<View style={styles.meterTrack}>
															<View
																style={[
																	styles.meterFill,
																	{
																		backgroundColor: device.telemetry.gpuTempC >= 70 ? '#ef4444' : '#60a5fa',
																		width: `${Math.min(100, Math.max(8, device.telemetry.gpuTempC))}%`,
																	},
																]}
															/>
														</View>
													</View>
												)}
												{typeof device.telemetry.fanPercent === 'number' && (
													<View style={styles.meterCol}>
														<View style={styles.meterHeader}>
															<Text style={styles.infoLabel}>FAN</Text>
															<Text style={styles.meterValue}>{device.telemetry.fanPercent}%</Text>
														</View>
														<View style={styles.meterTrack}>
															<View
																style={[
																	styles.meterFill,
																	{
																		backgroundColor: '#a78bfa',
																		width: `${Math.min(100, Math.max(5, device.telemetry.fanPercent))}%`,
																	},
																]}
															/>
														</View>
													</View>
												)}
											</View>
										) : device.telemetry && !isConsole ? (
											<View style={styles.meterRow}>
												<View style={styles.meterCol}>
													<View style={styles.meterHeader}>
														<Text style={styles.infoLabel}>{t('devices.infoCpu')}</Text>
														<Text style={styles.meterValue}>{device.telemetry.cpuPercent}%</Text>
													</View>
													<View style={styles.meterTrack}>
														<View
															style={[
																styles.meterFill,
																{
																	backgroundColor: palette.accent,
																	width: `${Math.min(100, Math.max(3, device.telemetry.cpuPercent))}%`,
																},
															]}
														/>
													</View>
												</View>

												<View style={styles.meterCol}>
													<View style={styles.meterHeader}>
														<Text style={styles.infoLabel}>{t('devices.infoRam')}</Text>
														<Text style={styles.meterValue}>
															{device.telemetry.ramPercent}%
															{typeof device.telemetry.storagePercent !== 'number' && ramUsedGb && ramTotalGb ? ` (${ramUsedGb}/${ramTotalGb}G)` : ''}
														</Text>
													</View>
													<View style={styles.meterTrack}>
														<View
															style={[
																styles.meterFill,
																{
																	backgroundColor: palette.accentGreen,
																	width: `${Math.min(100, Math.max(3, device.telemetry.ramPercent))}%`,
																},
															]}
														/>
													</View>
												</View>

												{typeof device.telemetry.storagePercent === 'number' && (!device.telemetry.storageVolumes || device.telemetry.storageVolumes.length <= 1) && (
													<View style={styles.meterCol}>
														<View style={styles.meterHeader}>
															<Text style={styles.infoLabel}>DISK</Text>
															<Text style={styles.meterValue}>{Math.round(device.telemetry.storagePercent)}%</Text>
														</View>
														<View style={styles.meterTrack}>
															<View
																style={[
																	styles.meterFill,
																	{
																		backgroundColor: '#38bdf8',
																		width: `${Math.min(100, Math.max(3, device.telemetry.storagePercent))}%`,
																	},
																]}
															/>
														</View>
													</View>
												)}
											</View>
										) : (
											<Text style={styles.noTelemetryText}>{t('devices.infoNoTelemetry')}</Text>
										)}

										{!isConsole && device.telemetry?.storageVolumes && device.telemetry.storageVolumes.length > 1 && (
											<View style={styles.disksWrap}>
												{device.telemetry.storageVolumes.slice(0, 4).map((disk) => {
													const pct = Math.round(disk.percent);
													const barColor = pct >= 90 ? '#ef4444' : pct >= 80 ? '#f59e0b' : '#38bdf8';
													return (
														<View key={disk.mount} style={styles.diskChip}>
															<View style={styles.meterHeader}>
																<Text numberOfLines={1} style={styles.diskLabel}>
																	{disk.label || disk.mount}
																</Text>
																<Text style={styles.diskPct}>
																	{pct}% ({Math.round(disk.usedGb)}/{Math.round(disk.totalGb)}G)
																</Text>
															</View>
															<View style={styles.meterTrack}>
																<View style={[styles.meterFill, { backgroundColor: barColor, width: `${Math.min(100, Math.max(3, pct))}%` }]} />
															</View>
														</View>
													);
												})}
											</View>
										)}

										{host && (
											<View style={styles.pingRow}>
												<Text style={styles.pingRowLabel}>
													{t('devices.infoPing')}: <Text style={styles.pingRowVal}>{typeof pingMs === 'number' ? `${pingMs} ms` : isOnline ? t('common.online') : '--'}</Text>
												</Text>
												<Pressable disabled={isPinging} onPress={() => void handlePing(device)} style={styles.pingActionBtn}>
													<Text style={styles.pingActionText}>{isPinging ? t('devices.pinging') : t('devices.ping')}</Text>
												</Pressable>
											</View>
										)}
									</View>
								)}
							</View>

							{/* Single Compact Context-Aware Action Row */}
							<View style={styles.actionRow}>
								{!isOnline ? (
									!supportsWakeOnLan(device) ? (
										<Pressable
											onPress={() => copyValue(`${device.id}-bottom-off`, device.lanIp || device.macAddress)}
											style={[
												styles.compactPill,
												{
													flex: 1,
													flexDirection: 'row',
													alignItems: 'center',
													justifyContent: 'center',
													gap: 6,
													backgroundColor: palette.wellSurface,
													borderColor: palette.borderSubtle,
												},
											]}
										>
											<Text numberOfLines={1} style={[styles.compactPillText, { color: palette.textMuted, flexShrink: 1 }]}>
												{device.lanIp || device.macAddress} • {t('common.offline')}
											</Text>
											{copiedKey === `${device.id}-bottom-off` ? (
												<Check size={12} color={palette.accentGreen} strokeWidth={2.5} />
											) : (
												<Copy size={11} color={palette.textMuted} strokeWidth={2} />
											)}
										</Pressable>
									) : (
										<Pressable onPress={() => handleWake(device)} style={[styles.wakePillBtn, { flexDirection: 'row', gap: 6, backgroundColor: palette.accent }]}>
											<Zap size={14} color={palette.accentContrast} strokeWidth={2.2} />
											<Text style={[styles.wakePillText, { color: palette.accentContrast }]}>
												{isPs4Or5 ? `Wake ${device.consolePlatform?.toUpperCase()}` : t('devices.wakeAction')}
											</Text>
										</Pressable>
									)
								) : isConsole ? (
									<>
										<View style={styles.quickActionGroup}>
											{isPs3 && host && (
												<Pressable
													onPress={() => void Linking.openURL(`http://${host}/`).catch(() => {})}
													style={[styles.compactPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
												>
													<Text style={[styles.compactPillText, { color: palette.text }]}>webMAN</Text>
												</Pressable>
											)}
											{hasConsoleTemps ? (
												<Text numberOfLines={1} style={[styles.fallbackIpText, { color: palette.textMuted }]}>
													{typeof device.telemetry?.cpuTempC === 'number' ? `CELL ${device.telemetry.cpuTempC}°` : ''}
													{typeof device.telemetry?.gpuTempC === 'number' ? ` • RSX ${device.telemetry.gpuTempC}°` : ''}
												</Text>
											) : (
												<Text numberOfLines={1} style={[styles.fallbackIpText, { color: palette.textMuted }]}>
													{device.telemetry?.nowPlaying || device.lanIp || device.macAddress}
												</Text>
											)}
										</View>

										{isPs3 && (
											<View style={styles.powerIconGroup}>
												<Pressable
													onPress={() => requestPower(device, 'restart')}
													style={[styles.powerIconBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
												>
													<RotateCw size={14} color={palette.text} strokeWidth={2} />
												</Pressable>
												<Pressable
													onPress={() => requestPower(device, 'shutdown')}
													style={[styles.powerIconBtn, { backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed }]}
												>
													<Power size={14} color={palette.accentRed} strokeWidth={2} />
												</Pressable>
											</View>
										)}
									</>
								) : !supportsComputerActions(device) ? (
									<>
										<View style={styles.quickActionGroup}>
											<Pressable
												onPress={() => copyValue(`${device.id}-bottom-on`, device.lanIp || device.macAddress)}
												hitSlop={6}
												style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}
											>
												<Text numberOfLines={1} style={[styles.fallbackIpText, { color: palette.textMuted, flexShrink: 1 }]}>
													{device.lanIp || device.macAddress}
												</Text>
												{copiedKey === `${device.id}-bottom-on` ? (
													<Check size={12} color={palette.accentGreen} strokeWidth={2.5} />
												) : (
													<Copy size={11} color={palette.textMuted} strokeWidth={2} />
												)}
											</Pressable>
											{host && ['router', 'nas', 'printer', 'camera', 'smarthome', 'iot', 'tv', 'media'].includes(device.deviceType) && (
												<Pressable
													onPress={() => void Linking.openURL(`http://${host}/`).catch(() => {})}
													style={[styles.compactPill, { flexDirection: 'row', gap: 4, backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}
												>
													<Text style={[styles.compactPillText, { color: palette.accentReadable }]}>Web</Text>
													<ExternalLink size={11} color={palette.accentReadable} strokeWidth={2.2} />
												</Pressable>
											)}
										</View>
										{host && (
											<Pressable
												disabled={isPinging}
												onPress={() => void handlePing(device)}
												style={[styles.compactPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
											>
												<Text style={[styles.compactPillText, { color: palette.text }]}>{isPinging ? '...' : t('devices.ping')}</Text>
											</Pressable>
										)}
									</>
								) : (
									<>
										<View style={styles.quickActionGroup}>
											{host ? (
												<>
													<Pressable
														onPress={() => {
															showToast('ok', t('action.sshOpening', { name: device.name, host }));
															void Linking.openURL(`ssh://${device.sshUser ? `${device.sshUser}@` : ''}${host}:${device.sshPort}`).catch(() => {});
														}}
														style={[styles.compactPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
													>
														<Text style={[styles.compactPillText, { color: palette.text }]}>SSH</Text>
													</Pressable>
													{(() => {
														const rdpTarget = resolveRdpTarget(device);
														const rdpHost = rdpTarget?.host || host;
														const rdpPort = rdpTarget?.port || device.rdpPort || 3389;
														return (
															<Pressable
																onPress={() => {
																	showToast('ok', t('action.rdpOpening', { name: device.name, host: rdpHost }));
																	void Linking.openURL(`rdp://${rdpHost}:${rdpPort}`).catch(() => {});
																}}
																style={[styles.compactPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
															>
																<Text style={[styles.compactPillText, { color: palette.text }]}>RDP</Text>
															</Pressable>
														);
													})()}
												</>
											) : (
												<Text numberOfLines={1} style={[styles.fallbackIpText, { color: palette.textMuted }]}>
													{device.macAddress}
												</Text>
											)}
										</View>

										{isManaged && user ? (
											<View style={styles.powerIconGroup}>
												{device.capabilities.remoteUpdate && (
													<Pressable
														disabled={Boolean(updatingIds[device.id])}
														onPress={() => requestRemoteUpdate(device)}
														style={[
															styles.powerIconBtn,
															{ backgroundColor: palette.accentSoft, borderColor: palette.accentBorder },
															Boolean(updatingIds[device.id]) && styles.disabledBtn,
														]}
													>
														{updatingIds[device.id] ? (
															<ActivityIndicator size="small" color={palette.accentReadable} />
														) : (
															<Download size={14} color={palette.accentReadable} strokeWidth={2} />
														)}
													</Pressable>
												)}
												<Pressable
													disabled={!device.powerPolicy.allowSleep}
													onPress={() => requestPower(device, 'sleep')}
													style={[
														styles.powerIconBtn,
														{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
														!device.powerPolicy.allowSleep && styles.disabledBtn,
													]}
												>
													{device.powerPolicy.allowSleep ? (
														<Moon size={14} color={palette.text} strokeWidth={2} />
													) : (
														<Lock size={13} color={palette.textMuted} strokeWidth={2} />
													)}
												</Pressable>
												<Pressable
													disabled={!device.powerPolicy.allowRestart}
													onPress={() => requestPower(device, 'restart')}
													style={[
														styles.powerIconBtn,
														{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
														!device.powerPolicy.allowRestart && styles.disabledBtn,
													]}
												>
													{device.powerPolicy.allowRestart ? (
														<RotateCw size={14} color={palette.text} strokeWidth={2} />
													) : (
														<Lock size={13} color={palette.textMuted} strokeWidth={2} />
													)}
												</Pressable>
												<Pressable
													disabled={!device.powerPolicy.allowShutdown}
													onPress={() => requestPower(device, 'shutdown')}
													style={[
														styles.powerIconBtn,
														{ backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed },
														!device.powerPolicy.allowShutdown && styles.disabledBtn,
													]}
												>
													{device.powerPolicy.allowShutdown ? (
														<Power size={14} color={palette.accentRed} strokeWidth={2} />
													) : (
														<Lock size={13} color={palette.textMuted} strokeWidth={2} />
													)}
												</Pressable>
											</View>
										) : null}
									</>
								)}
							</View>
						</View>
					);
				})
			)}

			<View style={{ marginTop: 16, marginBottom: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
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
						{idx > 0 && <Text style={{ fontSize: 11, color: palette.textMuted }}>·</Text>}
						<Pressable onPress={() => void Linking.openURL(url)}>
							<Text style={{ fontSize: 11, fontWeight: '600', color: palette.textMuted, textDecorationLine: 'underline' }}>{label}</Text>
						</Pressable>
					</React.Fragment>
				))}
			</View>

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
		overflow: 'hidden',
		marginBottom: 14,
	},
	hero: {
		height: 176,
		width: '100%',
		position: 'relative',
		justifyContent: 'space-between',
	},
	fallbackGlow: {
		position: 'absolute',
		top: -40,
		left: -30,
		width: 180,
		height: 180,
		borderRadius: 90,
	},
	fallbackWatermark: {
		position: 'absolute',
		right: -10,
		bottom: -14,
	},
	heroScrimTop: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		height: 60,
		backgroundColor: 'rgba(0,0,0,0.28)',
	},
	heroScrimBottom: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
		height: 92,
		backgroundColor: 'rgba(0,0,0,0.52)',
	},
	heroTopBar: {
		zIndex: 20,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingTop: 12,
	},
	heroLeftPills: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	statusPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: RADII.pill,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.16)',
		backgroundColor: 'rgba(0,0,0,0.62)',
		paddingHorizontal: 10,
		paddingVertical: 4,
	},
	statusDot: { width: 7, height: 7, borderRadius: RADII.pill },
	statusPillText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
	pingBadgeText: { color: '#6ee7b7', fontSize: 10, fontFamily: FONTS.mono, fontWeight: '700' },
	bridgePill: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		borderColor: 'rgba(52,211,153,0.35)',
		backgroundColor: 'rgba(16,185,129,0.22)',
		paddingHorizontal: 8,
		paddingVertical: 4,
	},
	bridgePillText: { color: '#a7f3d0', fontSize: 10, fontWeight: '700' },
	heroRightBtns: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	versionPill: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.18)',
		backgroundColor: 'rgba(0,0,0,0.62)',
		paddingHorizontal: 7,
		paddingVertical: 3,
	},
	versionPillText: {
		color: 'rgba(255,255,255,0.86)',
		fontSize: 9.5,
		fontWeight: '700',
		fontFamily: FONTS.mono,
	},
	disksWrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
		marginTop: 6,
	},
	diskChip: {
		minWidth: '47%',
		flex: 1,
	},
	diskLabel: {
		color: 'rgba(255,255,255,0.8)',
		fontSize: 9,
		fontWeight: '700',
		fontFamily: FONTS.mono,
	},
	diskPct: {
		color: 'rgba(255,255,255,0.72)',
		fontSize: 9,
		fontFamily: FONTS.mono,
	},
	heroIconBtn: {
		width: 28,
		height: 28,
		borderRadius: 14,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.18)',
		backgroundColor: 'rgba(0,0,0,0.62)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	heroIconText: {
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '800',
		fontFamily: FONTS.mono,
	},
	heroBottomBar: {
		zIndex: 10,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingBottom: 10,
		gap: 8,
	},
	heroIdentity: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	heroDeviceIcon: {
		width: 30,
		height: 30,
		borderRadius: 10,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.2)',
		backgroundColor: 'rgba(255,255,255,0.12)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	deviceName: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
	heroMetaIcons: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	metaIconChip: {
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.18)',
		backgroundColor: 'rgba(0,0,0,0.58)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	infoOverlay: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		zIndex: 12,
		backgroundColor: 'rgba(9,9,14,0.88)',
		paddingHorizontal: 14,
		paddingTop: 48,
		paddingBottom: 12,
		justifyContent: 'space-between',
	},
	infoGrid: {
		flexDirection: 'row',
		gap: 12,
	},
	infoCell: {
		flex: 1,
	},
	infoLabel: {
		color: 'rgba(255,255,255,0.52)',
		fontSize: 9,
		fontWeight: '800',
		textTransform: 'uppercase',
		letterSpacing: 0.8,
	},
	infoValue: {
		color: '#ffffff',
		fontSize: 12,
		fontFamily: FONTS.mono,
		fontWeight: '700',
		marginTop: 2,
	},
	infoSubValue: {
		color: 'rgba(255,255,255,0.6)',
		fontSize: 10,
		marginTop: 1,
	},
	meterRow: {
		flexDirection: 'row',
		gap: 12,
	},
	meterCol: {
		flex: 1,
	},
	meterHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 4,
	},
	meterValue: {
		color: '#ffffff',
		fontSize: 10,
		fontFamily: FONTS.mono,
		fontWeight: '700',
	},
	meterTrack: {
		height: 5,
		borderRadius: 3,
		backgroundColor: 'rgba(255,255,255,0.14)',
		overflow: 'hidden',
	},
	meterFill: {
		height: '100%',
		borderRadius: 3,
	},
	noTelemetryText: {
		color: 'rgba(255,255,255,0.55)',
		fontSize: 10,
	},
	pingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		borderTopWidth: 1,
		borderTopColor: 'rgba(255,255,255,0.1)',
		paddingTop: 6,
	},
	pingRowLabel: {
		color: 'rgba(255,255,255,0.65)',
		fontSize: 11,
	},
	pingRowVal: {
		color: '#ffffff',
		fontFamily: FONTS.mono,
		fontWeight: '700',
	},
	pingActionBtn: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.2)',
		backgroundColor: 'rgba(255,255,255,0.1)',
		paddingHorizontal: 10,
		paddingVertical: 3,
	},
	pingActionText: {
		color: '#ffffff',
		fontSize: 10,
		fontWeight: '700',
	},
	actionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 10,
		paddingVertical: 9,
		gap: 8,
	},
	wakePillBtn: {
		flex: 1,
		height: 34,
		borderRadius: RADII.pill,
		alignItems: 'center',
		justifyContent: 'center',
	},
	wakePillText: { fontSize: 12, fontWeight: '800' },
	quickActionGroup: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	compactPill: {
		height: 32,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 11,
		alignItems: 'center',
		justifyContent: 'center',
	},
	compactPillText: { fontSize: 11, fontWeight: '700' },
	fallbackIpText: { fontSize: 11, fontFamily: FONTS.mono },
	powerIconGroup: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
	},
	powerIconBtn: {
		width: 32,
		height: 32,
		borderRadius: 16,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	powerIconText: { fontSize: 13, fontWeight: '800' },
	disabledBtn: { opacity: 0.35 },
});
