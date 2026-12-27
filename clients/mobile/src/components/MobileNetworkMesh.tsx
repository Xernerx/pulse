/** @format */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Linking, PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Check, Cloud, Moon, Network, Pencil, Plus, Power, RotateCw, X, Zap } from 'lucide-react-native';
import type { Device, NetworkSite, PowerAction, PulseTranslator } from '@xernerx/pulse-shared';
import { FONTS, RADII } from '../theme/tokens';
import { useXernerxTheme } from '../theme/ThemeProvider';
import { CloseIcon, GlobeIcon, MonitorIcon, NetworkIcon, RadarIcon } from './PulseIcons';

const CANVAS_W = 1000;
const CANVAS_H = 540;
const VIEWPORT_H = 420;
const MIN_SCALE = 0.45;
const MAX_SCALE = 1.5;

interface MeshPoint {
	x: number;
	y: number;
}

interface MeshDeviceNode {
	device: Device;
	x: number;
	y: number;
	isBridge: boolean;
	isRoaming: boolean;
	isOnline: boolean;
	siteId: string;
}

interface MeshSiteNode {
	site: NetworkSite;
	x: number;
	y: number;
	devices: MeshDeviceNode[];
	bridges: MeshDeviceNode[];
	onlineBridges: MeshDeviceNode[];
}

export interface MobileNetworkMeshProps {
	sites: NetworkSite[];
	devices: Device[];
	isCloudConnected: boolean;
	relayLive: boolean;
	cloudUsername?: string;
	onWakeDevice: (device: Device) => void;
	onPowerDevice?: (device: Device, action: PowerAction) => void;
	onRenameSite?: (siteId: string, newName: string) => Promise<void>;
	onScanSite: (siteId: string) => void;
	onViewSiteDevices: (siteId: string) => void;
	onAddSite: () => void;
	onOpenCloudSync?: () => void;
	onPanStateChange?: (panning: boolean) => void;
	onShowToast?: (type: 'ok' | 'err', text: string) => void;
	t: PulseTranslator;
}

function formatUptime(seconds?: number): string {
	if (!seconds || seconds <= 0) return '-';
	const days = Math.floor(seconds / 86400);
	const hours = Math.floor((seconds % 86400) / 3600);
	const mins = Math.floor((seconds % 3600) / 60);
	if (days > 0) return `${days}d ${hours}h`;
	if (hours > 0) return `${hours}h ${mins}m`;
	return `${mins}m`;
}

function formatLastSeen(iso?: string | null): string {
	if (!iso) return '-';
	const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
	if (diffSec < 60) return 'zojuist';
	if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m geleden`;
	if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}u geleden`;
	return new Date(iso).toLocaleDateString();
}

function clamp(val: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, val));
}

function MeshLine({
	x1,
	y1,
	x2,
	y2,
	color,
	thickness = 1.8,
	opacity = 0.65,
	dashed = false,
	pulseAnim,
	pulseDotSize = 6,
}: {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	color: string;
	thickness?: number;
	opacity?: number;
	dashed?: boolean;
	pulseAnim?: Animated.Value;
	pulseDotSize?: number;
}) {
	const dx = x2 - x1;
	const dy = y2 - y1;
	const len = Math.hypot(dx, dy);
	if (len < 1) return null;
	const angle = Math.atan2(dy, dx);
	const mx = (x1 + x2) / 2;
	const my = (y1 + y2) / 2;

	return (
		<>
			<View
				pointerEvents="none"
				style={{
					position: 'absolute',
					left: mx - len / 2,
					top: my - thickness / 2,
					width: len,
					height: thickness,
					opacity,
					overflow: 'hidden',
					transform: [{ rotate: `${angle}rad` }],
				}}
			>
				{dashed ? (
					<View
						style={{
							width: len,
							height: thickness * 4,
							borderWidth: thickness,
							borderStyle: 'dashed',
							borderColor: color,
						}}
					/>
				) : (
					<View style={{ flex: 1, backgroundColor: color }} />
				)}
			</View>

			{pulseAnim && (
				<Animated.View
					pointerEvents="none"
					style={{
						position: 'absolute',
						left: 0,
						top: 0,
						width: pulseDotSize,
						height: pulseDotSize,
						borderRadius: pulseDotSize / 2,
						backgroundColor: color,
						shadowColor: color,
						shadowOffset: { width: 0, height: 0 },
						shadowOpacity: 0.95,
						shadowRadius: 5,
						transform: [
							{
								translateX: pulseAnim.interpolate({
									inputRange: [0, 1],
									outputRange: [x1 - pulseDotSize / 2, x2 - pulseDotSize / 2],
								}),
							},
							{
								translateY: pulseAnim.interpolate({
									inputRange: [0, 1],
									outputRange: [y1 - pulseDotSize / 2, y2 - pulseDotSize / 2],
								}),
							},
						],
					}}
				/>
			)}
		</>
	);
}

export function MobileNetworkMesh({
	sites,
	devices,
	isCloudConnected,
	relayLive,
	cloudUsername,
	onWakeDevice,
	onPowerDevice,
	onRenameSite,
	onScanSite,
	onViewSiteDevices,
	onAddSite,
	onOpenCloudSync,
	onPanStateChange,
	onShowToast,
	t,
}: MobileNetworkMeshProps) {
	const { palette } = useXernerxTheme();

	const [viewportW, setViewportW] = useState(360);
	const [selected, setSelected] = useState<{ kind: 'hub' } | { kind: 'site'; id: string } | { kind: 'device'; id: string } | null>(null);
	const [wakingDeviceId, setWakingDeviceId] = useState<string | null>(null);
	const [renamingSiteId, setRenamingSiteId] = useState<string | null>(null);
	const [renameInput, setRenameInput] = useState('');
	const [renamingBusy, setRenamingBusy] = useState(false);

	// Pan & zoom state (mirrors desktop 1000x540 space with touch drag + pinch + zoom buttons)
	const initialScale = useMemo(() => {
		const fit = viewportW / (sites.length <= 1 ? 660 : 760);
		return clamp(fit, 0.56, 0.85);
	}, [viewportW, sites.length]);

	const panX = useRef(new Animated.Value(0)).current;
	const panY = useRef(new Animated.Value(0)).current;
	const scaleAnim = useRef(new Animated.Value(0.68)).current;
	const panValRef = useRef({ x: 0, y: 0 });
	const scaleValRef = useRef(0.68);
	const gestureStartRef = useRef({ x: 0, y: 0, scale: 0.68, pinchDist: 0 });
	const initializedRef = useRef(false);

	// Shared 60fps loop animations for pulse dots & hub aura
	const pulseAnim = useRef(new Animated.Value(0)).current;
	const hubRipple = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		const pulseLoop = Animated.loop(
			Animated.timing(pulseAnim, {
				toValue: 1,
				duration: 2400,
				easing: Easing.linear,
				useNativeDriver: true,
			})
		);
		const rippleLoop = Animated.loop(
			Animated.timing(hubRipple, {
				toValue: 1,
				duration: 2800,
				easing: Easing.out(Easing.quad),
				useNativeDriver: true,
			})
		);
		pulseLoop.start();
		rippleLoop.start();
		return () => {
			pulseLoop.stop();
			rippleLoop.stop();
		};
	}, [pulseAnim, hubRipple]);

	const clampPan = useCallback(
		(x: number, y: number, s: number) => {
			const maxX = Math.max(120, (CANVAS_W * s) / 2 - viewportW * 0.2);
			const maxY = Math.max(80, (CANVAS_H * s) / 2 - VIEWPORT_H * 0.2);
			return { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
		},
		[viewportW]
	);

	const animateTo = useCallback(
		(targetX: number, targetY: number, targetScale?: number) => {
			const nextScale = clamp(targetScale ?? scaleValRef.current, MIN_SCALE, MAX_SCALE);
			const clamped = clampPan(targetX, targetY, nextScale);
			panValRef.current = clamped;
			scaleValRef.current = nextScale;
			Animated.parallel([
				Animated.spring(panX, { toValue: clamped.x, damping: 24, stiffness: 220, useNativeDriver: true }),
				Animated.spring(panY, { toValue: clamped.y, damping: 24, stiffness: 220, useNativeDriver: true }),
				Animated.spring(scaleAnim, { toValue: nextScale, damping: 24, stiffness: 220, useNativeDriver: true }),
			]).start();
		},
		[clampPan, panX, panY, scaleAnim]
	);

	// Exact same layout geometry as Desktop NetworkMesh.tsx (1000 x 540)
	const { hub, siteNodes, roamingNodes, allDeviceNodes } = useMemo(() => {
		const singleSite = sites.length === 1;
		const hubPos: MeshPoint = singleSite ? { x: 220, y: 270 } : { x: 500, y: 270 };

		const computedSites: MeshSiteNode[] = sites.map((site, idx) => {
			let sx = 660;
			let sy = 270;
			let baseAngle = 0;

			if (sites.length === 2) {
				baseAngle = idx === 0 ? Math.PI : 0;
				sx = idx === 0 ? 215 : 785;
				sy = 270;
			} else if (!singleSite) {
				const startAngle = sites.length === 4 ? -Math.PI / 4 : -Math.PI / 2;
				const angle = (idx / Math.max(sites.length, 1)) * Math.PI * 2 + startAngle;
				baseAngle = angle;
				const rx = 325;
				const ry = 170;
				sx = hubPos.x + Math.cos(angle) * rx;
				sy = hubPos.y + Math.sin(angle) * ry;
			}

			const siteDevicesRaw = devices.filter((d) => d.siteId === site.id && !d.roaming);
			const isDeviceBridge = (d: Device) => Boolean(d.capabilities.wolBridge);

			const bridgesRaw = siteDevicesRaw.filter(isDeviceBridge);
			const targetsRaw = siteDevicesRaw.filter((d) => !isDeviceBridge(d));

			const makeNode = (d: Device, x: number, y: number, isBridge: boolean, isRoaming = false): MeshDeviceNode => ({
				device: d,
				x,
				y,
				isBridge,
				isRoaming,
				isOnline: d.online,
				siteId: site.id,
			});

			const dirToHub = Math.atan2(hubPos.y - sy, hubPos.x - sx);
			const bridgeNodes: MeshDeviceNode[] = bridgesRaw.map((d, bIdx) => {
				const spreadStep = singleSite ? 0.85 : sites.length === 2 ? 0.78 : 0.65;
				const spread = bridgesRaw.length === 1 ? 0 : (bIdx - (bridgesRaw.length - 1) / 2) * spreadStep;
				const r = singleSite ? 135 : sites.length === 2 ? 96 : 78;
				const a = dirToHub + spread;
				const bx = clamp(sx + Math.cos(a) * r, 55, 945);
				const by = clamp(sy + Math.sin(a) * r, 55, 480);
				return makeNode(d, bx, by, true, false);
			});

			const outwardAngle = singleSite ? 0 : baseAngle;
			const maxShown = Math.min(targetsRaw.length, 12);
			const targetNodes: MeshDeviceNode[] = targetsRaw.slice(0, maxShown).map((d, tIdx) => {
				const span = singleSite ? Math.PI * 1.15 : Math.PI * 0.9;
				const step = maxShown === 1 ? 0 : (tIdx / (maxShown - 1) - 0.5) * span;
				const a = outwardAngle + step;
				const r = singleSite ? 165 + (tIdx % 2) * 34 : sites.length === 2 ? 112 + (tIdx % 2) * 24 : 96 + (tIdx % 2) * 22;
				const nx = clamp(sx + Math.cos(a) * r, 55, 945);
				const ny = clamp(sy + Math.sin(a) * r, 55, 480);
				return makeNode(d, nx, ny, false, false);
			});

			const combined = [...bridgeNodes, ...targetNodes];
			return {
				site,
				x: sx,
				y: sy,
				devices: combined,
				bridges: bridgeNodes,
				onlineBridges: bridgeNodes.filter((b) => b.isOnline),
			};
		});

		const roamingRaw = devices.filter((d) => Boolean(d.roaming));
		const computedRoaming: MeshDeviceNode[] = roamingRaw.map((d, rIdx) => {
			const spread = roamingRaw.length === 1 ? 0 : (rIdx - (roamingRaw.length - 1) / 2) * 0.72;
			const a = -Math.PI / 2 + spread;
			const r = 135;
			return {
				device: d,
				x: clamp(hubPos.x + Math.cos(a) * r, 60, 940),
				y: clamp(hubPos.y + Math.sin(a) * r, 55, 480),
				isBridge: false,
				isRoaming: true,
				isOnline: d.online,
				siteId: d.siteId,
			};
		});

		return {
			hub: hubPos,
			siteNodes: computedSites,
			roamingNodes: computedRoaming,
			allDeviceNodes: [...computedSites.flatMap((s) => s.devices), ...computedRoaming],
		};
	}, [sites, devices]);

	const resetView = useCallback(() => {
		const focusX = sites.length === 1 ? 450 : 500;
		const focusY = 270;
		const tx = (CANVAS_W / 2 - focusX) * initialScale;
		const ty = (CANVAS_H / 2 - focusY) * initialScale;
		animateTo(tx, ty, initialScale);
	}, [sites.length, initialScale, animateTo]);

	useEffect(() => {
		if (!initializedRef.current && viewportW > 0) {
			initializedRef.current = true;
			const focusX = sites.length === 1 ? 450 : 500;
			const tx = (CANVAS_W / 2 - focusX) * initialScale;
			panValRef.current = { x: tx, y: 0 };
			scaleValRef.current = initialScale;
			panX.setValue(tx);
			panY.setValue(0);
			scaleAnim.setValue(initialScale);
		}
	}, [viewportW, initialScale, sites.length, panX, panY, scaleAnim]);

	const focusCanvasPoint = useCallback(
		(cx: number, cy: number) => {
			const s = scaleValRef.current;
			animateTo((CANVAS_W / 2 - cx) * s, (CANVAS_H / 2 - cy) * s, s);
		},
		[animateTo]
	);

	const panResponder = useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponder: () => false,
				onMoveShouldSetPanResponder: (evt, gesture) => {
					if (evt.nativeEvent.touches.length >= 2) return true;
					return Math.hypot(gesture.dx, gesture.dy) > 6;
				},
				onPanResponderGrant: (evt) => {
					onPanStateChange?.(true);
					const touches = evt.nativeEvent.touches;
					let pinchDist = 0;
					if (touches.length >= 2) {
						pinchDist = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
					}
					gestureStartRef.current = {
						x: panValRef.current.x,
						y: panValRef.current.y,
						scale: scaleValRef.current,
						pinchDist,
					};
				},
				onPanResponderMove: (evt, gesture) => {
					const touches = evt.nativeEvent.touches;
					if (touches.length >= 2) {
						const dist = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
						if (gestureStartRef.current.pinchDist === 0) {
							gestureStartRef.current.pinchDist = dist;
							gestureStartRef.current.scale = scaleValRef.current;
						} else if (gestureStartRef.current.pinchDist > 10) {
							const ratio = dist / gestureStartRef.current.pinchDist;
							const nextScale = clamp(gestureStartRef.current.scale * ratio, MIN_SCALE, MAX_SCALE);
							scaleValRef.current = nextScale;
							scaleAnim.setValue(nextScale);
						}
					}
					const next = clampPan(gestureStartRef.current.x + gesture.dx, gestureStartRef.current.y + gesture.dy, scaleValRef.current);
					panValRef.current = next;
					panX.setValue(next.x);
					panY.setValue(next.y);
				},
				onPanResponderRelease: () => {
					gestureStartRef.current.pinchDist = 0;
					onPanStateChange?.(false);
				},
				onPanResponderTerminate: () => {
					gestureStartRef.current.pinchDist = 0;
					onPanStateChange?.(false);
				},
			}),
		[clampPan, onPanStateChange, panX, panY, scaleAnim]
	);

	const activeSelectedSite =
		selected?.kind === 'site'
			? siteNodes.find((s) => s.site.id === selected.id) || null
			: selected?.kind === 'device'
				? siteNodes.find((s) => s.devices.some((d) => d.device.id === selected.id)) || null
				: null;

	const activeSelectedDevice = selected?.kind === 'device' ? allDeviceNodes.find((d) => d.device.id === selected.id) || null : null;
	const totalOnlineBridges = siteNodes.reduce((acc, s) => acc + s.onlineBridges.length, 0);

	const handleTriggerWake = (node: MeshDeviceNode) => {
		setWakingDeviceId(node.device.id);
		onWakeDevice(node.device);
		setTimeout(() => {
			setWakingDeviceId((prev) => (prev === node.device.id ? null : prev));
		}, 1800);
	};

	const startRename = (site: NetworkSite) => {
		setRenamingSiteId(site.id);
		setRenameInput(site.name);
	};

	const submitRename = async (siteId: string) => {
		const trimmed = renameInput.trim();
		if (!trimmed || !onRenameSite) {
			setRenamingSiteId(null);
			return;
		}
		setRenamingBusy(true);
		try {
			await onRenameSite(siteId, trimmed);
			setRenamingSiteId(null);
		} finally {
			setRenamingBusy(false);
		}
	};

	const handleZoom = (delta: number) => {
		void Haptics.selectionAsync().catch(() => {});
		const nextScale = clamp(scaleValRef.current + delta, MIN_SCALE, MAX_SCALE);
		const factor = nextScale / scaleValRef.current;
		animateTo(panValRef.current.x * factor, panValRef.current.y * factor, nextScale);
	};

	const dimStroke = palette.isDark ? 'rgba(244, 244, 245, 0.24)' : 'rgba(83, 83, 91, 0.26)';
	const haloFill = palette.isDark ? 'rgba(24, 24, 27, 0.42)' : 'rgba(244, 244, 245, 0.55)';
	const haloBorder = palette.isDark ? 'rgba(244, 244, 245, 0.14)' : 'rgba(83, 83, 91, 0.18)';

	return (
		<View style={styles.root}>
			{/* Interactive 2D Pannable & Zoomable Mesh Canvas */}
			<View
				onLayout={(e) => setViewportW(e.nativeEvent.layout.width)}
				{...panResponder.panHandlers}
				style={[
					styles.canvasViewport,
					{
						backgroundColor: palette.wellSurface,
						borderColor: palette.borderSubtle,
					},
				]}
			>
				{/* Top-Left Floating Status Pills (mirrors PC) */}
				<View pointerEvents="none" style={styles.topOverlay}>
					<View
						style={[
							styles.overlayPill,
							{
								backgroundColor: totalOnlineBridges > 0 ? palette.accentGreenSoft : palette.foreground,
								borderColor: totalOnlineBridges > 0 ? palette.accentGreen : palette.borderSubtle,
							},
						]}
					>
						<View style={[styles.dot, { backgroundColor: totalOnlineBridges > 0 ? palette.accentGreen : palette.textMuted }]} />
						<Text style={[styles.overlayPillText, { color: totalOnlineBridges > 0 ? palette.accentGreen : palette.textMuted }]}>
							{totalOnlineBridges === 1 ? t('networks.bridgeActiveSingle') : t('networks.bridgeActivePlural', { count: totalOnlineBridges })}
						</Text>
					</View>

					<View style={[styles.overlayPill, { backgroundColor: palette.foreground, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.overlayPillText, { color: palette.textMuted }]}>
							{sites.length} • {devices.length}
						</Text>
					</View>
				</View>

				{/* Top-Right Connect Cloud Pill (if local) */}
				{!isCloudConnected && onOpenCloudSync && (
					<Pressable
						onPress={onOpenCloudSync}
						style={[styles.topRightBtn, { backgroundColor: palette.foreground, borderColor: palette.accentBorder, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
					>
						<Cloud size={12} color={palette.accentReadable} strokeWidth={2.1} />
						<Text style={[styles.topRightBtnText, { color: palette.accentReadable }]}>{t('networks.connectCloud')}</Text>
					</Pressable>
				)}

				{/* Transformed 1000x540 Virtual Mesh Stage */}
				<Animated.View
					style={[
						styles.canvasStage,
						{
							left: (viewportW - CANVAS_W) / 2,
							top: (VIEWPORT_H - CANVAS_H) / 2,
							transform: [{ translateX: panX }, { translateY: panY }, { scale: scaleAnim }],
						},
					]}
				>
					{/* Soft Hub Aura */}
					<View
						pointerEvents="none"
						style={{
							position: 'absolute',
							left: hub.x - 135,
							top: hub.y - 135,
							width: 270,
							height: 270,
							borderRadius: 135,
							backgroundColor: palette.accentSoft,
							opacity: 0.45,
						}}
					/>

					{/* LAYER 1: Site Cluster Halos */}
					{siteNodes.map((sn) => {
						const isActiveSite = activeSelectedSite?.site.id === sn.site.id;
						const haloR = sites.length === 1 ? 205 : sites.length === 2 ? 142 : 120;
						return (
							<View
								key={`halo-${sn.site.id}`}
								pointerEvents="none"
								style={{
									position: 'absolute',
									left: sn.x - haloR,
									top: sn.y - haloR,
									width: haloR * 2,
									height: haloR * 2,
									borderRadius: haloR,
									backgroundColor: haloFill,
									borderWidth: isActiveSite ? 1.8 : 1.2,
									borderColor: isActiveSite ? palette.accent : haloBorder,
									borderStyle: sn.onlineBridges.length > 0 ? 'solid' : 'dashed',
								}}
							/>
						);
					})}

					{/* LAYER 2: Hub <-> Bridges / Sites Links */}
					{siteNodes.map((sn) => {
						if (sn.bridges.length === 0) {
							const highlighted = activeSelectedSite?.site.id === sn.site.id;
							return (
								<MeshLine
									key={`hub-site-${sn.site.id}`}
									x1={hub.x}
									y1={hub.y}
									x2={sn.x}
									y2={sn.y}
									color={highlighted ? palette.accent : dimStroke}
									thickness={highlighted ? 2.2 : 1.5}
									opacity={highlighted ? 0.9 : 0.6}
									dashed
								/>
							);
						}

						return sn.bridges.map((b) => {
							const highlighted = activeSelectedSite?.site.id === sn.site.id || activeSelectedDevice?.device.id === b.device.id || wakingDeviceId !== null;
							const strokeColor = b.isOnline ? (isCloudConnected && relayLive ? palette.accentGreen : palette.accent) : dimStroke;

							return (
								<MeshLine
									key={`hub-bridge-${b.device.id}`}
									x1={hub.x}
									y1={hub.y}
									x2={b.x}
									y2={b.y}
									color={strokeColor}
									thickness={b.isOnline ? (highlighted ? 3 : 2.1) : 1.5}
									opacity={b.isOnline ? (highlighted ? 0.95 : 0.7) : 0.45}
									dashed={!b.isOnline}
									pulseAnim={b.isOnline ? pulseAnim : undefined}
									pulseDotSize={highlighted ? 8 : 6}
								/>
							);
						});
					})}

					{/* LAYER 3: Full Bridge Mesh Web (every bridge connects to every other device in the site) */}
					{siteNodes.map((sn) => {
						const links: React.ReactNode[] = [];
						const seenPairs = new Set<string>();

						for (const bridge of sn.bridges) {
							for (const other of sn.devices) {
								if (other.device.id === bridge.device.id) continue;
								const pairKey = [bridge.device.id, other.device.id].sort().join('::');
								if (seenPairs.has(pairKey)) continue;
								seenPairs.add(pairKey);

								const isPairSelected = activeSelectedDevice?.device.id === bridge.device.id || activeSelectedDevice?.device.id === other.device.id;
								const isWakeActive = wakingDeviceId === other.device.id || wakingDeviceId === bridge.device.id;
								const bothBridges = bridge.isBridge && other.isBridge;
								const activeLink = bridge.isOnline || (other.isBridge && other.isOnline) || isWakeActive;

								let source = bridge;
								let target = other;
								if (wakingDeviceId === bridge.device.id && other.isBridge) {
									source = other;
									target = bridge;
								} else if (activeSelectedDevice?.device.id === other.device.id && other.isBridge) {
									source = other;
									target = bridge;
								} else if (bothBridges && other.isOnline && !bridge.isOnline) {
									source = other;
									target = bridge;
								}

								const strokeColor = isWakeActive ? palette.accent : activeLink ? (bothBridges ? palette.accentGreen : palette.accent) : dimStroke;

								links.push(
									<MeshLine
										key={`mesh-${pairKey}`}
										x1={source.x}
										y1={source.y}
										x2={target.x}
										y2={target.y}
										color={strokeColor}
										thickness={isWakeActive ? 3.2 : isPairSelected ? 2.4 : bothBridges ? 1.8 : 1.5}
										opacity={isWakeActive ? 1 : isPairSelected ? 0.92 : activeLink ? 0.55 : 0.35}
										dashed={!activeLink || (bothBridges && !isPairSelected)}
										pulseAnim={isWakeActive || (activeLink && isPairSelected) ? pulseAnim : undefined}
										pulseDotSize={isWakeActive ? 8 : 6}
									/>
								);
							}
						}

						if (sn.bridges.length === 0) {
							for (const dev of sn.devices) {
								const isSel = activeSelectedDevice?.device.id === dev.device.id;
								links.push(
									<MeshLine
										key={`site-dev-${sn.site.id}-${dev.device.id}`}
										x1={sn.x}
										y1={sn.y}
										x2={dev.x}
										y2={dev.y}
										color={isSel ? palette.accent : dimStroke}
										thickness={isSel ? 2 : 1.3}
										opacity={isSel ? 0.9 : 0.45}
										dashed
									/>
								);
							}
						}

						return links;
					})}

					{/* LAYER 4: Subtle Site Anchor Spokes to Bridges */}
					{siteNodes.map((sn) =>
						sn.bridges.map((b) => <MeshLine key={`anchor-${sn.site.id}-${b.device.id}`} x1={sn.x} y1={sn.y} x2={b.x} y2={b.y} color={dimStroke} thickness={1.1} opacity={0.45} dashed />)
					)}

					{/* LAYER 4.5: Hub <-> Roaming Devices Links */}
					{roamingNodes.map((rn) => {
						const highlighted = activeSelectedDevice?.device.id === rn.device.id;
						return (
							<MeshLine
								key={`roam-link-${rn.device.id}`}
								x1={rn.x}
								y1={rn.y}
								x2={hub.x}
								y2={hub.y}
								color="#38bdf8"
								thickness={highlighted ? 2.5 : 1.8}
								opacity={highlighted ? 0.95 : 0.65}
								dashed
								pulseAnim={rn.isOnline ? pulseAnim : undefined}
							/>
						);
					})}

					{/* LAYER 5: Site Center Anchor Nodes */}
					{siteNodes.map((sn) => {
						const isSelected = selected?.kind === 'site' && selected.id === sn.site.id;
						const hasOnline = sn.onlineBridges.length > 0;
						const r = 24;
						return (
							<Pressable
								key={`site-node-${sn.site.id}`}
								onPress={() => {
									void Haptics.selectionAsync().catch(() => {});
									setSelected({ kind: 'site', id: sn.site.id });
									setRenamingSiteId(null);
									focusCanvasPoint(sn.x, sn.y);
								}}
								hitSlop={10}
								style={[styles.nodeAnchor, { left: sn.x - 64, top: sn.y - r, width: 128 }]}
							>
								<View
									style={[
										styles.nodeCircle,
										{
											width: r * 2,
											height: r * 2,
											borderRadius: r,
											backgroundColor: isSelected ? palette.accent : palette.foreground,
											borderColor: isSelected ? palette.text : hasOnline ? palette.accentGreen : palette.borderStrong,
											borderWidth: isSelected ? 2.6 : 2,
										},
									]}
								>
									<GlobeIcon size={20} color={isSelected ? '#ffffff' : hasOnline ? palette.accentGreen : palette.accent} />
								</View>
								<Text numberOfLines={1} style={[styles.siteNodeLabel, { color: palette.text }]}>
									{sn.site.name}
								</Text>
								<Text numberOfLines={1} style={[styles.nodeSubLabel, { color: palette.textMuted }]}>
									{sn.onlineBridges.length > 0 ? t('networks.bridgesOnShort', { count: sn.onlineBridges.length }) : `${sn.devices.length} ${t('common.devices').toLowerCase()}`}
								</Text>
							</Pressable>
						);
					})}

					{/* LAYER 6: Bridge & Device Nodes */}
					{allDeviceNodes.map((node) => {
						const isSelected = selected?.kind === 'device' && selected.id === node.device.id;
						const isWaking = wakingDeviceId === node.device.id;
						const r = node.isBridge ? 22 : 18;
						const iconColor = isSelected ? '#ffffff' : node.isRoaming ? '#38bdf8' : node.isOnline ? palette.text : palette.textMuted;
						const statusColor = node.isRoaming ? '#38bdf8' : node.isOnline ? palette.accentGreen : node.isBridge ? palette.accentOrange : palette.textMuted;

						return (
							<Pressable
								key={`dev-node-${node.device.id}`}
								onPress={() => {
									void Haptics.selectionAsync().catch(() => {});
									setSelected({ kind: 'device', id: node.device.id });
									focusCanvasPoint(node.x, node.y);
								}}
								hitSlop={10}
								style={[styles.nodeAnchor, { left: node.x - 62, top: node.y - r, width: 124 }]}
							>
								{node.isBridge && node.isOnline && (
									<View
										pointerEvents="none"
										style={{
											position: 'absolute',
											top: -12,
											width: (r + 12) * 2,
											height: (r + 12) * 2,
											borderRadius: r + 12,
											backgroundColor: palette.accentGreenSoft,
											opacity: 0.7,
										}}
									/>
								)}

								<View
									style={[
										styles.nodeCircle,
										{
											width: r * 2,
											height: r * 2,
											borderRadius: r,
											backgroundColor: isSelected ? palette.accent : palette.foreground,
											borderColor: isSelected
												? palette.text
												: isWaking
													? palette.accent
													: node.isRoaming
														? '#38bdf8'
														: node.isBridge
															? node.isOnline
																? palette.accentGreen
																: palette.accentOrange
															: node.isOnline
																? palette.accentGreen
																: palette.borderStrong,
											borderWidth: node.isBridge || node.isRoaming || isWaking ? 2.5 : 1.8,
										},
									]}
								>
									<MonitorIcon size={node.isBridge ? 17 : 14} color={iconColor} />
									<View
										style={[
											styles.nodeStatusDot,
											{
												backgroundColor: statusColor,
												borderColor: palette.background,
											},
										]}
									/>
								</View>

								<Text numberOfLines={1} style={[styles.devNodeLabel, { color: palette.text, fontWeight: node.isBridge ? '800' : '600' }]}>
									{node.device.name}
								</Text>
								{node.isBridge && <Text style={[styles.nodeRoleTag, { color: node.isOnline ? palette.accentGreen : palette.textMuted }]}>BRIDGE</Text>}
								{node.isRoaming && <Text style={[styles.nodeRoleTag, { color: '#38bdf8' }]}>ROAMING</Text>}
							</Pressable>
						);
					})}

					{/* LAYER 7: Central PULSE Hub Node */}
					<Pressable
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							setSelected({ kind: 'hub' });
							focusCanvasPoint(hub.x, hub.y);
						}}
						hitSlop={10}
						style={[styles.nodeAnchor, { left: hub.x - 74, top: hub.y - 36, width: 148 }]}
					>
						{(relayLive || totalOnlineBridges > 0) && (
							<Animated.View
								pointerEvents="none"
								style={{
									position: 'absolute',
									top: 0,
									width: 72,
									height: 72,
									borderRadius: 36,
									borderWidth: 1.8,
									borderColor: palette.accent,
									opacity: hubRipple.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] }),
									transform: [{ scale: hubRipple.interpolate({ inputRange: [0, 1], outputRange: [1, 1.65] }) }],
								}}
							/>
						)}
						<View
							style={[
								styles.hubNodeOuter,
								{
									backgroundColor: palette.background,
									borderColor: selected?.kind === 'hub' ? palette.text : palette.accent,
								},
							]}
						>
							<View style={[styles.hubNodeInner, { backgroundColor: palette.accentSoft }]}>
								<Text style={[styles.hubPulseText, { color: palette.accent }]}>PULSE</Text>
								<Text style={[styles.hubModeText, { color: palette.textMuted }]}>
									{isCloudConnected ? (relayLive ? t('networks.hubCloudLive') : t('networks.hubCloud')) : t('networks.hubLocalTag')}
								</Text>
							</View>
						</View>
						<Text numberOfLines={1} style={[styles.hubLabelBelow, { color: palette.text }]}>
							{isCloudConnected ? cloudUsername || 'Xernerx Cloud' : t('networks.hubLocal')}
						</Text>
					</Pressable>
				</Animated.View>

				{/* Bottom-Left Drag Hint */}
				<View pointerEvents="none" style={[styles.dragHintPill, { backgroundColor: palette.foreground, borderColor: palette.borderSubtle }]}>
					<Text style={[styles.dragHintText, { color: palette.textMuted }]}>✥ Sleep &amp; zoom</Text>
				</View>

				{/* Bottom-Right Zoom & Reset Controls */}
				<View style={styles.zoomControls}>
					<Pressable onPress={() => handleZoom(-0.18)} style={[styles.zoomBtn, { backgroundColor: palette.foreground, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.zoomBtnText, { color: palette.text }]}>−</Text>
					</Pressable>
					<Pressable
						onPress={() => {
							void Haptics.selectionAsync().catch(() => {});
							resetView();
						}}
						style={[styles.zoomBtn, { backgroundColor: palette.foreground, borderColor: palette.borderSubtle }]}
					>
						<Text style={[styles.zoomBtnText, { color: palette.accent }]}>⊙</Text>
					</Pressable>
					<Pressable onPress={() => handleZoom(0.18)} style={[styles.zoomBtn, { backgroundColor: palette.foreground, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.zoomBtnText, { color: palette.text }]}>+</Text>
					</Pressable>
				</View>
			</View>

			{/* RICH DETAIL INSPECTOR PANEL (mirrors PC below canvas) */}
			{activeSelectedDevice ? (
				(() => {
					const d = activeSelectedDevice.device;
					const host = d.tailscaleIp || d.lanIp;
					const ramUsedGb = d.telemetry ? (d.telemetry.ramUsedMb / 1024).toFixed(1) : null;
					const ramTotalGb = d.telemetry ? (d.telemetry.ramTotalMb / 1024).toFixed(0) : null;
					const connectedPeers =
						activeSelectedDevice.isRoaming || !activeSelectedSite
							? []
							: activeSelectedDevice.isBridge
								? activeSelectedSite.devices.filter((peer) => peer.device.id !== d.id)
								: activeSelectedSite.bridges.filter((peer) => peer.device.id !== d.id);

					return (
						<View style={[styles.inspectorCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
							<View style={styles.inspectorHeader}>
								<View style={styles.inspectorIdentity}>
									{d.wallpaperDataUrl ? (
										<Image source={{ uri: d.wallpaperDataUrl }} style={styles.inspectorThumb} resizeMode="cover" />
									) : (
										<View style={[styles.inspectorIconBox, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
											<MonitorIcon size={18} color={palette.accent} />
										</View>
									)}
									<View style={{ flex: 1 }}>
										<View style={styles.inspectorTitleRow}>
											<Text numberOfLines={1} style={[styles.inspectorTitle, { color: palette.text }]}>
												{d.name}
											</Text>
											<View
												style={[
													styles.badge,
													{
														backgroundColor: activeSelectedDevice.isOnline ? palette.accentGreenSoft : palette.wellSurface,
														borderColor: activeSelectedDevice.isOnline ? palette.accentGreen : palette.borderSubtle,
													},
												]}
											>
												<Text style={[styles.badgeText, { color: activeSelectedDevice.isOnline ? palette.accentGreen : palette.textMuted }]}>
													{activeSelectedDevice.isOnline ? t('common.online') : t('common.offline')}
												</Text>
											</View>
											{activeSelectedDevice.isBridge && (
												<View style={[styles.badge, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
													<Text style={[styles.badgeText, { color: palette.accentReadable }]}>WOL-Bridge</Text>
												</View>
											)}
										</View>
										<Text numberOfLines={1} style={[styles.inspectorSub, { color: palette.textMuted }]}>
											{activeSelectedDevice.isRoaming ? 'Roaming' : activeSelectedSite?.site.name || '-'} • {d.deviceType} • {d.osVersion || d.os}
										</Text>
									</View>
								</View>
								<Pressable onPress={() => setSelected(null)} hitSlop={10} style={[styles.closeSmallBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<CloseIcon size={12} color={palette.textMuted} />
								</Pressable>
							</View>

							{/* Quick Actions */}
							<View style={styles.inspectorActions}>
								{!activeSelectedDevice.isOnline ? (
									<Pressable
										onPress={() => handleTriggerWake(activeSelectedDevice)}
										style={[styles.actionPrimary, { backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
									>
										<Zap size={12} color={palette.accentContrast} strokeWidth={2.2} />
										<Text style={[styles.actionPrimaryText, { color: palette.accentContrast }]}>{t('devices.wakeSend')}</Text>
									</Pressable>
								) : (
									<>
										{host && (
											<>
												<Pressable
													onPress={() => {
														onShowToast?.('ok', t('action.sshOpening', { name: d.name, host }));
														void Linking.openURL(`ssh://${d.sshUser ? `${d.sshUser}@` : ''}${host}:${d.sshPort}`).catch(() => {});
													}}
													style={[styles.actionSecondary, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
												>
													<Text style={[styles.actionSecondaryText, { color: palette.text }]}>SSH</Text>
												</Pressable>
												<Pressable
													onPress={() => {
														onShowToast?.('ok', t('action.rdpOpening', { name: d.name, host }));
														void Linking.openURL(`rdp://${host}:${d.rdpPort}`).catch(() => {});
													}}
													style={[styles.actionSecondary, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
												>
													<Text style={[styles.actionSecondaryText, { color: palette.text }]}>RDP</Text>
												</Pressable>
											</>
										)}
										{d.kind === 'managed' && onPowerDevice && (
											<>
												<Pressable
													disabled={!d.powerPolicy.allowSleep}
													onPress={() => onPowerDevice(d, 'sleep')}
													style={[
														styles.actionSecondary,
														{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
														!d.powerPolicy.allowSleep && { opacity: 0.4 },
													]}
												>
													<Moon size={13} color={palette.text} strokeWidth={2} />
												</Pressable>
												<Pressable
													disabled={!d.powerPolicy.allowRestart}
													onPress={() => onPowerDevice(d, 'restart')}
													style={[
														styles.actionSecondary,
														{ backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle },
														!d.powerPolicy.allowRestart && { opacity: 0.4 },
													]}
												>
													<RotateCw size={13} color={palette.text} strokeWidth={2} />
												</Pressable>
												<Pressable
													disabled={!d.powerPolicy.allowShutdown}
													onPress={() => onPowerDevice(d, 'shutdown')}
													style={[
														styles.actionSecondary,
														{ backgroundColor: palette.accentRedSoft, borderColor: palette.accentRed },
														!d.powerPolicy.allowShutdown && { opacity: 0.4 },
													]}
												>
													<Power size={13} color={palette.accentRed} strokeWidth={2.1} />
												</Pressable>
											</>
										)}
									</>
								)}
								<Pressable
									onPress={() => onViewSiteDevices(activeSelectedDevice.siteId)}
									style={[styles.actionSecondary, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
								>
									<Text style={[styles.actionSecondaryText, { color: palette.text }]}>{t('networks.openInDevices')}</Text>
								</Pressable>
							</View>

							{/* Network & Telemetry Box */}
							<View style={[styles.detailBox, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
								<View style={styles.detailRow}>
									<Text style={[styles.detailKey, { color: palette.textMuted }]}>LAN IP</Text>
									<Text style={[styles.detailVal, { color: palette.text, fontFamily: FONTS.mono }]}>{d.lanIp || '-'}</Text>
								</View>
								<View style={styles.detailRow}>
									<Text style={[styles.detailKey, { color: palette.textMuted }]}>MAC</Text>
									<Text style={[styles.detailVal, { color: palette.text, fontFamily: FONTS.mono }]}>{d.macAddress}</Text>
								</View>
								{d.tailscaleIp && (
									<View style={styles.detailRow}>
										<Text style={[styles.detailKey, { color: palette.textMuted }]}>Tailscale</Text>
										<Text style={[styles.detailVal, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>{d.tailscaleIp}</Text>
									</View>
								)}
								<View style={styles.detailRow}>
									<Text style={[styles.detailKey, { color: palette.textMuted }]}>Laatst gezien</Text>
									<Text style={[styles.detailVal, { color: palette.textMuted }]}>{formatLastSeen(d.lastSeenAt)}</Text>
								</View>

								{d.telemetry && (
									<View style={[styles.telemetryBlock, { borderTopColor: palette.borderSubtle }]}>
										<View style={styles.meterRow}>
											<View style={styles.meterCol}>
												<View style={styles.meterHead}>
													<Text style={[styles.detailKey, { color: palette.textMuted }]}>CPU</Text>
													<Text style={[styles.detailVal, { color: palette.text, fontFamily: FONTS.mono }]}>{d.telemetry.cpuPercent}%</Text>
												</View>
												<View style={[styles.meterTrack, { backgroundColor: palette.cardSurface }]}>
													<View style={[styles.meterFill, { backgroundColor: palette.accent, width: `${Math.min(100, Math.max(3, d.telemetry.cpuPercent))}%` }]} />
												</View>
											</View>
											<View style={styles.meterCol}>
												<View style={styles.meterHead}>
													<Text style={[styles.detailKey, { color: palette.textMuted }]}>RAM</Text>
													<Text style={[styles.detailVal, { color: palette.text, fontFamily: FONTS.mono }]}>
														{d.telemetry.ramPercent}%{ramUsedGb && ramTotalGb ? ` (${ramUsedGb}/${ramTotalGb}G)` : ''}
													</Text>
												</View>
												<View style={[styles.meterTrack, { backgroundColor: palette.cardSurface }]}>
													<View style={[styles.meterFill, { backgroundColor: palette.accentGreen, width: `${Math.min(100, Math.max(3, d.telemetry.ramPercent))}%` }]} />
												</View>
											</View>
										</View>
										<Text style={[styles.uptimeText, { color: palette.textMuted }]}>Uptime: {formatUptime(d.telemetry.uptimeSeconds)}</Text>
									</View>
								)}
							</View>

							{/* Connected Mesh Peers */}
							{connectedPeers.length > 0 && (
								<View style={styles.peersSection}>
									<Text style={[styles.peersHeading, { color: palette.textMuted }]}>
										{activeSelectedDevice.isBridge ? `VERBONDEN APPARATEN (${connectedPeers.length})` : `BEREIKBAAR VIA BRIDGES (${connectedPeers.length})`}
									</Text>
									<View style={styles.peersWrap}>
										{connectedPeers.map((peer) => (
											<Pressable
												key={peer.device.id}
												onPress={() => {
													void Haptics.selectionAsync().catch(() => {});
													setSelected({ kind: 'device', id: peer.device.id });
													focusCanvasPoint(peer.x, peer.y);
												}}
												style={[styles.peerChip, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
											>
												<View style={[styles.dot, { backgroundColor: peer.isOnline ? palette.accentGreen : palette.textMuted }]} />
												<Text style={[styles.peerChipText, { color: palette.text }]}>{peer.device.name}</Text>
											</Pressable>
										))}
									</View>
								</View>
							)}
						</View>
					);
				})()
			) : activeSelectedSite ? (
				<View style={[styles.inspectorCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
					<View style={styles.inspectorHeader}>
						<View style={styles.inspectorIdentity}>
							<View style={[styles.inspectorIconBox, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
								<NetworkIcon size={18} color={palette.accent} />
							</View>
							<View style={{ flex: 1 }}>
								{renamingSiteId === activeSelectedSite.site.id ? (
									<View style={styles.renameRow}>
										<TextInput
											value={renameInput}
											onChangeText={setRenameInput}
											autoFocus
											onSubmitEditing={() => void submitRename(activeSelectedSite.site.id)}
											style={[styles.renameInput, { backgroundColor: palette.wellSurface, borderColor: palette.accentBorder, color: palette.text }]}
										/>
										<Pressable
											disabled={renamingBusy}
											onPress={() => void submitRename(activeSelectedSite.site.id)}
											style={[styles.renameBtn, { backgroundColor: palette.accent }]}
										>
											<Check size={13} color={palette.accentContrast} strokeWidth={2.5} />
										</Pressable>
										<Pressable onPress={() => setRenamingSiteId(null)} style={[styles.renameBtn, { backgroundColor: palette.wellSurface }]}>
											<X size={13} color={palette.textMuted} strokeWidth={2.2} />
										</Pressable>
									</View>
								) : (
									<View style={styles.inspectorTitleRow}>
										<Text numberOfLines={1} style={[styles.inspectorTitle, { color: palette.text }]}>
											{activeSelectedSite.site.name}
										</Text>
										{onRenameSite && (
											<Pressable onPress={() => startRename(activeSelectedSite.site)} hitSlop={8}>
												<Pencil size={13} color={palette.textMuted} strokeWidth={2} />
											</Pressable>
										)}
										<View
											style={[
												styles.badge,
												{
													backgroundColor: activeSelectedSite.onlineBridges.length > 0 ? palette.accentGreenSoft : palette.accentOrangeSoft,
													borderColor: activeSelectedSite.onlineBridges.length > 0 ? palette.accentGreen : palette.accentOrange,
												},
											]}
										>
											<Text style={[styles.badgeText, { color: activeSelectedSite.onlineBridges.length > 0 ? palette.accentGreen : palette.accentOrange }]}>
												{activeSelectedSite.onlineBridges.length > 0
													? activeSelectedSite.onlineBridges.length === 1
														? t('networks.bridgeOnlineSingle')
														: t('networks.bridgeOnlinePlural', { count: activeSelectedSite.onlineBridges.length })
													: t('networks.noActiveBridge')}
											</Text>
										</View>
									</View>
								)}
								<Text style={[styles.inspectorSub, { color: palette.textMuted }]}>
									{t('networks.devicesInNetwork', { count: activeSelectedSite.devices.length })}
									{activeSelectedSite.site.subnetCidr ? ` • ${activeSelectedSite.site.subnetCidr}` : ''}
								</Text>
							</View>
						</View>
						<Pressable onPress={() => setSelected(null)} hitSlop={10} style={[styles.closeSmallBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
							<CloseIcon size={12} color={palette.textMuted} />
						</Pressable>
					</View>

					<View style={styles.inspectorActions}>
						<Pressable onPress={() => onScanSite(activeSelectedSite.site.id)} style={[styles.actionSecondary, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
							<RadarIcon size={13} color={palette.accent} />
							<Text style={[styles.actionSecondaryText, { color: palette.text }]}>{t('networks.scanAction')}</Text>
						</Pressable>
						<Pressable
							onPress={() => onViewSiteDevices(activeSelectedSite.site.id)}
							style={[styles.actionSecondary, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
						>
							<MonitorIcon size={13} color={palette.textMuted} />
							<Text style={[styles.actionSecondaryText, { color: palette.text }]}>{t('networks.devicesAction')}</Text>
						</Pressable>
					</View>

					{activeSelectedSite.devices.length > 0 && (
						<View style={styles.peersWrap}>
							{activeSelectedSite.devices.map((node) => (
								<Pressable
									key={node.device.id}
									onPress={() => {
										void Haptics.selectionAsync().catch(() => {});
										setSelected({ kind: 'device', id: node.device.id });
										focusCanvasPoint(node.x, node.y);
									}}
									style={[styles.peerChip, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
								>
									<View style={[styles.dot, { backgroundColor: node.isOnline ? palette.accentGreen : palette.textMuted }]} />
									<Text style={[styles.peerChipText, { color: palette.text }]}>{node.device.name}</Text>
									{node.isBridge && <Text style={{ color: palette.accentGreen, fontSize: 10, fontWeight: '800' }}>• Bridge</Text>}
								</Pressable>
							))}
						</View>
					)}
				</View>
			) : selected?.kind === 'hub' ? (
				<View style={[styles.inspectorCard, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
					<View style={styles.inspectorHeader}>
						<View style={styles.inspectorIdentity}>
							<View style={[styles.inspectorIconBox, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
								{isCloudConnected ? <Cloud size={16} color={palette.accent} strokeWidth={2} /> : <Network size={16} color={palette.accent} strokeWidth={2} />}
							</View>
							<View style={{ flex: 1 }}>
								<Text style={[styles.inspectorTitle, { color: palette.text }]}>{isCloudConnected ? cloudUsername || 'Xernerx Cloud' : t('networks.hubLocal')}</Text>
								<Text style={[styles.inspectorSub, { color: palette.textMuted }]}>
									{sites.length} {sites.length === 1 ? 'netwerk' : 'netwerken'} • {devices.length} {devices.length === 1 ? 'apparaat' : 'apparaten'} • {totalOnlineBridges} bridge
								</Text>
							</View>
						</View>
						<Pressable onPress={() => setSelected(null)} hitSlop={10} style={[styles.closeSmallBtn, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
							<CloseIcon size={12} color={palette.textMuted} />
						</Pressable>
					</View>

					<View style={styles.inspectorActions}>
						<Pressable
							onPress={onAddSite}
							style={[styles.actionSecondary, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
						>
							<Plus size={13} color={palette.text} strokeWidth={2.2} />
							<Text style={[styles.actionSecondaryText, { color: palette.text }]}>{t('networks.newNetwork')}</Text>
						</Pressable>
						{!isCloudConnected && onOpenCloudSync && (
							<Pressable onPress={onOpenCloudSync} style={[styles.actionPrimary, { backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', gap: 5 }]}>
								<Cloud size={13} color={palette.accentContrast} strokeWidth={2.1} />
								<Text style={[styles.actionPrimaryText, { color: palette.accentContrast }]}>{t('networks.connectCloud')}</Text>
							</Pressable>
						)}
					</View>
				</View>
			) : (
				<Text style={[styles.meshHint, { color: palette.textMuted }]}>{t('networks.meshHint')}</Text>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	root: { gap: 12 },
	canvasViewport: {
		height: VIEWPORT_H,
		width: '100%',
		borderRadius: RADII.card,
		borderWidth: 1,
		overflow: 'hidden',
		position: 'relative',
	},
	canvasStage: {
		position: 'absolute',
		width: CANVAS_W,
		height: CANVAS_H,
	},
	topOverlay: {
		position: 'absolute',
		left: 12,
		top: 12,
		zIndex: 20,
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
	},
	overlayPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 9,
		paddingVertical: 4,
	},
	overlayPillText: { fontSize: 10, fontWeight: '700' },
	topRightBtn: {
		position: 'absolute',
		right: 12,
		top: 12,
		zIndex: 20,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 5,
	},
	topRightBtnText: { fontSize: 10, fontWeight: '800' },
	dragHintPill: {
		position: 'absolute',
		left: 12,
		bottom: 12,
		zIndex: 20,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 5,
		opacity: 0.85,
	},
	dragHintText: { fontSize: 10, fontWeight: '700' },
	zoomControls: {
		position: 'absolute',
		right: 12,
		bottom: 12,
		zIndex: 20,
		flexDirection: 'row',
		gap: 6,
	},
	zoomBtn: {
		width: 32,
		height: 32,
		borderRadius: RADII.pill,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	zoomBtnText: { fontSize: 15, fontWeight: '800' },
	nodeAnchor: {
		position: 'absolute',
		alignItems: 'center',
		zIndex: 10,
	},
	nodeCircle: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	nodeStatusDot: {
		position: 'absolute',
		right: -1,
		top: -1,
		width: 10,
		height: 10,
		borderRadius: 5,
		borderWidth: 1.8,
	},
	siteNodeLabel: { fontSize: 12, fontWeight: '800', marginTop: 6, textAlign: 'center' },
	devNodeLabel: { fontSize: 11, marginTop: 5, textAlign: 'center' },
	nodeSubLabel: { fontSize: 10, marginTop: 1, textAlign: 'center' },
	nodeRoleTag: { fontSize: 9, fontWeight: '800', marginTop: 1, letterSpacing: 0.4 },
	hubNodeOuter: {
		width: 72,
		height: 72,
		borderRadius: 36,
		borderWidth: 2.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	hubNodeInner: {
		width: 58,
		height: 58,
		borderRadius: 29,
		alignItems: 'center',
		justifyContent: 'center',
	},
	hubPulseText: { fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
	hubModeText: { fontSize: 8.5, fontWeight: '700', marginTop: 1 },
	hubLabelBelow: { fontSize: 12, fontWeight: '800', marginTop: 6, textAlign: 'center' },
	dot: { width: 7, height: 7, borderRadius: RADII.pill },
	meshHint: {
		fontSize: 11,
		lineHeight: 17,
		textAlign: 'center',
		paddingHorizontal: 12,
	},
	inspectorCard: {
		borderRadius: RADII.card,
		borderWidth: 1,
		padding: 15,
		gap: 12,
	},
	inspectorHeader: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		justifyContent: 'space-between',
		gap: 10,
	},
	inspectorIdentity: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	inspectorThumb: {
		width: 56,
		height: 40,
		borderRadius: RADII.row,
	},
	inspectorIconBox: {
		width: 40,
		height: 40,
		borderRadius: RADII.row,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	inspectorTitleRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		gap: 6,
	},
	inspectorTitle: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
	inspectorSub: { fontSize: 11, marginTop: 2 },
	closeSmallBtn: {
		width: 28,
		height: 28,
		borderRadius: RADII.pill,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	badge: {
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 8,
		paddingVertical: 2,
	},
	badgeText: { fontSize: 10, fontWeight: '700' },
	inspectorActions: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	actionPrimary: {
		borderRadius: RADII.control,
		paddingHorizontal: 14,
		paddingVertical: 9,
	},
	actionPrimaryText: { fontSize: 12, fontWeight: '800' },
	actionSecondary: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: RADII.control,
		borderWidth: 1,
		paddingHorizontal: 12,
		paddingVertical: 8,
	},
	actionSecondaryText: { fontSize: 12, fontWeight: '700' },
	detailBox: {
		borderRadius: RADII.control,
		borderWidth: 1,
		padding: 12,
		gap: 6,
	},
	detailRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	detailKey: { fontSize: 11, fontWeight: '600' },
	detailVal: { fontSize: 11, fontWeight: '700' },
	telemetryBlock: {
		borderTopWidth: 1,
		paddingTop: 8,
		marginTop: 4,
		gap: 6,
	},
	meterRow: { flexDirection: 'row', gap: 10 },
	meterCol: { flex: 1, gap: 4 },
	meterHead: { flexDirection: 'row', justifyContent: 'space-between' },
	meterTrack: { height: 5, borderRadius: RADII.pill, overflow: 'hidden' },
	meterFill: { height: '100%', borderRadius: RADII.pill },
	uptimeText: { fontSize: 10, fontWeight: '600' },
	peersSection: { gap: 6 },
	peersHeading: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
	peersWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
	peerChip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: RADII.pill,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 6,
	},
	peerChipText: { fontSize: 11, fontWeight: '700' },
	renameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	renameInput: {
		flex: 1,
		borderRadius: RADII.row,
		borderWidth: 1,
		paddingHorizontal: 10,
		paddingVertical: 5,
		fontSize: 13,
		fontWeight: '700',
	},
	renameBtn: {
		width: 28,
		height: 28,
		borderRadius: RADII.row,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
