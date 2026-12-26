/** @format */

'use client';

import React, { useMemo, useState } from 'react';
import {
	Camera,
	Check,
	Clock,
	Cloud,
	CloudOff,
	Code2,
	Cpu,
	Download,
	FolderOpen,
	Gamepad2,
	HardDrive,
	Laptop,
	Link2,
	Lock,
	Monitor,
	Moon,
	Network,
	Pencil,
	Power,
	Printer,
	Radar,
	RotateCw,
	Router,
	Server,
	Shield,
	Smartphone,
	Speaker,
	Tablet,
	Terminal,
	Trash2,
	Tv,
	Wifi,
	X,
	Zap,
} from 'lucide-react';
import { supportsComputerActions, supportsWakeOnLan, type Device, type NetworkSite, type PowerAction, type PulseTranslator } from '@xernerx/pulse-shared';
import { Badge, Button, Input } from '@xernerx/react-ui';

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
	isThisPc: boolean;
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

export interface NetworkMeshProps {
	sites: NetworkSite[];
	devices: Device[];
	isCloudConnected: boolean;
	relayLive: boolean;
	cloudUsername?: string;
	viewerMode?: 'cloud' | 'local-site' | 'roaming';
	viewerSiteName?: string;
	localMac?: string;
	thisDeviceId?: string;
	thisPcWolBridge?: boolean;
	onWakeDevice: (device: Device) => void;
	onPowerDevice?: (device: Device, action: PowerAction) => void;
	onUpdateDevice?: (device: Device) => void;
	onSshDevice?: (device: Device, host: string) => void;
	onVscodeDevice?: (device: Device, host: string) => void;
	onRdpDevice?: (device: Device, host: string) => void;
	onConfigureRdpDevice?: (device: Device) => void;
	onOpenExplorer?: (device: Device, mount?: string) => void;
	onRenameSite?: (siteId: string, newName: string) => Promise<void>;
	onDeleteSite?: (site: NetworkSite) => void;
	onLearnCurrentNetwork?: (siteId: string) => Promise<void>;
	onScanSite: (siteId: string) => void;
	onViewSiteDevices: (siteId: string) => void;
	onSetupBridge?: (siteId: string) => void;
	onAddSite: () => void;
	onOpenCloudSync?: () => void;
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
	if (diffSec < 60) return 'just now';
	if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
	if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
	return new Date(iso).toLocaleDateString();
}

function SvgDeviceNodeIcon({ type, color, scale = 1 }: { type: Device['deviceType']; color: string; scale?: number }) {
	const t = `scale(${scale}) translate(-12, -12)`;
	if (type === 'server') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="3" y="4" width="18" height="6" rx="1.5" />
				<rect x="3" y="14" width="18" height="6" rx="1.5" />
				<circle cx="7" cy="7" r="0.7" fill={color} />
				<circle cx="7" cy="17" r="0.7" fill={color} />
				<line x1="11" y1="7" x2="17" y2="7" />
				<line x1="11" y1="17" x2="17" y2="17" />
			</g>
		);
	}
	if (type === 'laptop') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="4" y="5" width="16" height="11" rx="1.5" />
				<line x1="2" y1="19" x2="22" y2="19" />
			</g>
		);
	}
	if (type === 'nas') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="4" y="5" width="16" height="14" rx="2" />
				<line x1="4" y1="14" x2="20" y2="14" />
				<circle cx="8" cy="16.5" r="0.7" fill={color} />
				<circle cx="11.5" cy="16.5" r="0.7" fill={color} />
			</g>
		);
	}
	if (type === 'console') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="2.5" y="7" width="19" height="10" rx="5" />
				<line x1="6.5" y1="12" x2="10.5" y2="12" />
				<line x1="8.5" y1="10" x2="8.5" y2="14" />
				<circle cx="15.5" cy="11" r="0.8" fill={color} />
				<circle cx="17.5" cy="13" r="0.8" fill={color} />
			</g>
		);
	}
	if (type === 'router') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="3" y="13" width="18" height="7" rx="2" />
				<line x1="7" y1="16.5" x2="7.01" y2="16.5" />
				<line x1="11" y1="16.5" x2="11.01" y2="16.5" />
				<path d="M8 9a5.5 5.5 0 0 1 8 0" />
				<path d="M5 6a10 10 0 0 1 14 0" />
			</g>
		);
	}
	if (type === 'phone') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="6" y="2.5" width="12" height="19" rx="2.5" />
				<line x1="11" y1="18" x2="13" y2="18" />
			</g>
		);
	}
	if (type === 'tablet') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="4" y="3" width="16" height="18" rx="2" />
				<line x1="11" y1="17.5" x2="13" y2="17.5" />
			</g>
		);
	}
	if (type === 'tv') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="2.5" y="5" width="19" height="13" rx="2" />
				<line x1="8" y1="21" x2="16" y2="21" />
			</g>
		);
	}
	if (type === 'iot') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="6" y="6" width="12" height="12" rx="2" />
				<rect x="9.5" y="9.5" width="5" height="5" rx="0.5" />
				<line x1="9" y1="2" x2="9" y2="6" />
				<line x1="15" y1="2" x2="15" y2="6" />
				<line x1="9" y1="18" x2="9" y2="22" />
				<line x1="15" y1="18" x2="15" y2="22" />
			</g>
		);
	}
	if (type === 'printer') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M6 9V3h12v6" />
				<rect x="3" y="9" width="18" height="8" rx="2" />
				<rect x="6" y="14" width="12" height="7" rx="1" />
			</g>
		);
	}
	if (type === 'camera') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
				<circle cx="12" cy="12.5" r="3.2" />
			</g>
		);
	}
	if (type === 'audio') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<rect x="5" y="2.5" width="14" height="19" rx="2.5" />
				<circle cx="12" cy="7.5" r="1.2" />
				<circle cx="12" cy="14.5" r="3.5" />
			</g>
		);
	}
	return (
		<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<rect x="3" y="4" width="18" height="12" rx="2" />
			<line x1="8" y1="20" x2="16" y2="20" />
			<line x1="12" y1="16" x2="12" y2="20" />
		</g>
	);
}

function SvgGlobeIcon({ color }: { color: string }) {
	return (
		<g transform="scale(0.85) translate(-12, -12)" fill="none" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="12" cy="12" r="9" />
			<ellipse cx="12" cy="12" rx="4" ry="9" />
			<line x1="3" y1="12" x2="21" y2="12" />
		</g>
	);
}

function DeviceKindIcon({ type, className = 'h-5 w-5' }: { type: Device['deviceType']; className?: string }) {
	if (type === 'server') return <Server className={className} />;
	if (type === 'laptop') return <Laptop className={className} />;
	if (type === 'nas') return <HardDrive className={className} />;
	if (type === 'console') return <Gamepad2 className={className} />;
	if (type === 'router') return <Router className={className} />;
	if (type === 'phone') return <Smartphone className={className} />;
	if (type === 'tablet') return <Tablet className={className} />;
	if (type === 'tv') return <Tv className={className} />;
	if (type === 'iot') return <Cpu className={className} />;
	if (type === 'printer') return <Printer className={className} />;
	if (type === 'camera') return <Camera className={className} />;
	if (type === 'audio') return <Speaker className={className} />;
	return <Monitor className={className} />;
}

export function NetworkMesh({
	sites,
	devices,
	isCloudConnected,
	relayLive,
	cloudUsername,
	viewerMode,
	viewerSiteName,
	localMac,
	thisDeviceId,
	thisPcWolBridge,
	onWakeDevice,
	onPowerDevice,
	onUpdateDevice,
	onSshDevice,
	onVscodeDevice,
	onRdpDevice,
	onConfigureRdpDevice,
	onOpenExplorer,
	onRenameSite,
	onDeleteSite,
	onLearnCurrentNetwork,
	onScanSite,
	onViewSiteDevices,
	onSetupBridge,
	onAddSite,
	onOpenCloudSync,
	t,
}: NetworkMeshProps) {
	const [selected, setSelected] = useState<{ kind: 'hub' } | { kind: 'site'; id: string } | { kind: 'device'; id: string } | null>(null);
	const [hoveredId, setHoveredId] = useState<string | null>(null);
	const [wakingDeviceId, setWakingDeviceId] = useState<string | null>(null);

	const [renamingSiteId, setRenamingSiteId] = useState<string | null>(null);
	const [renameInput, setRenameInput] = useState('');
	const [renamingBusy, setRenamingBusy] = useState(false);

	const { hub, siteNodes, roamingNodes, allDeviceNodes } = useMemo(() => {
		const normalizedLocalMac = localMac?.toUpperCase();
		const singleSite = sites.length === 1;
		const hubPos: MeshPoint = singleSite ? { x: 230, y: 340 } : sites.length === 3 ? { x: 580, y: 380 } : { x: 580, y: 340 };

		const clampX = (x: number) => Math.max(70, Math.min(1090, x));
		const clampY = (y: number) => Math.max(48, Math.min(618, y));

		const computedSites: MeshSiteNode[] = sites.map((site, idx) => {
			let sx = 770;
			let sy = 340;

			if (sites.length === 2) {
				// Place 2 networks cleanly left & right of the central Hub
				sx = idx === 0 ? 235 : 925;
				sy = 340;
			} else if (sites.length === 3) {
				// Balanced triangle: top site high enough to give full 360° room above Hub, bottom two wide apart
				if (idx === 0) {
					sx = 580;
					sy = 158;
				} else if (idx === 1) {
					sx = 915;
					sy = 495;
				} else {
					sx = 245;
					sy = 495;
				}
			} else if (!singleSite) {
				// For 4+ networks, place evenly around a wide ellipse
				const startAngle = sites.length === 4 ? -Math.PI / 4 : -Math.PI / 2;
				const angle = (idx / Math.max(sites.length, 1)) * Math.PI * 2 + startAngle;
				const rx = 385;
				const ry = 195;
				sx = hubPos.x + Math.cos(angle) * rx;
				sy = hubPos.y + Math.sin(angle) * ry;
			}

			const siteDevicesRaw = devices.filter((d) => d.siteId === site.id && !d.roaming);
			const isDeviceBridge = (d: Device) => {
				const isThisPc = Boolean(normalizedLocalMac && d.macAddress.toUpperCase() === normalizedLocalMac) || Boolean(thisDeviceId && d.id === thisDeviceId);
				return Boolean(d.capabilities.wolBridge || (isThisPc && thisPcWolBridge));
			};

			const bridgesRaw = siteDevicesRaw.filter(isDeviceBridge);
			const targetsRaw = siteDevicesRaw.filter((d) => !isDeviceBridge(d));

			const makeNode = (d: Device, x: number, y: number, isBridge: boolean, isRoaming = false): MeshDeviceNode => {
				const isThisPc = Boolean(normalizedLocalMac && d.macAddress.toUpperCase() === normalizedLocalMac) || Boolean(thisDeviceId && d.id === thisDeviceId);
				const isOnline = d.online || (isThisPc && (Boolean(thisPcWolBridge) || !isCloudConnected));
				return { device: d, x, y, isBridge, isRoaming, isOnline, isThisPc, siteId: site.id };
			};

			const dirToHub = Math.atan2(hubPos.y - sy, hubPos.x - sx);
			const outwardAngle = dirToHub + Math.PI;
			const maxTargets = Math.min(targetsRaw.length, 12);
			const totalCount = bridgesRaw.length + maxTargets;

			let bridgeNodes: MeshDeviceNode[] = [];
			let targetNodes: MeshDeviceNode[] = [];

			if (bridgesRaw.length >= 3 && maxTargets === 0) {
				// Full 360° ring when a site has 3+ bridges and no separate target devices,
				// offset by PI/N so nodes sit cleanly on diagonals and never cover the site label or Hub.
				const r = Math.min(150, Math.max(singleSite ? 148 : 112, (bridgesRaw.length * 116) / (2 * Math.PI)));
				const offset = Math.PI / bridgesRaw.length;
				bridgeNodes = bridgesRaw.map((d, bIdx) => {
					const a = dirToHub + offset + (bIdx / bridgesRaw.length) * Math.PI * 2;
					const stagger = bridgesRaw.length >= 7 ? (bIdx % 2) * 24 : 0;
					return makeNode(d, clampX(sx + Math.cos(a) * (r + stagger)), clampY(sy + Math.sin(a) * (r + stagger)), true, false);
				});
			} else {
				const dynamicR = Math.min(154, Math.max(singleSite ? 146 : sites.length === 2 ? 116 : 106, (totalCount * 108) / (2 * Math.PI)));

				// Position bridges in an arc facing the hub (scaled to share the full 360° circle cleanly with targets)
				const bridgeSpan =
					bridgesRaw.length <= 1 ? 0 : maxTargets === 0 ? 1.44 : Math.min(Math.PI * 1.32, Math.max(Math.PI * 0.58, (bridgesRaw.length / Math.max(totalCount, 1)) * Math.PI * 1.8));
				bridgeNodes = bridgesRaw.map((d, bIdx) => {
					const spread = bridgesRaw.length === 1 ? 0 : (bIdx / (bridgesRaw.length - 1) - 0.5) * bridgeSpan;
					const r = bridgesRaw.length === 1 ? (singleSite ? 132 : 96) : dynamicR + (bridgesRaw.length >= 5 ? (bIdx % 2) * 22 : 0);
					const a = dirToHub + spread;
					return makeNode(d, clampX(sx + Math.cos(a) * r), clampY(sy + Math.sin(a) * r), true, false);
				});

				// Position non-bridge devices fanning around the complementary outward arc (or full 360° if no bridges)
				if (maxTargets >= 3 && bridgesRaw.length === 0) {
					const r = Math.min(150, Math.max(singleSite ? 148 : 112, (maxTargets * 112) / (2 * Math.PI)));
					const offset = Math.PI / maxTargets;
					targetNodes = targetsRaw.slice(0, maxTargets).map((d, tIdx) => {
						const a = outwardAngle + offset + (tIdx / maxTargets) * Math.PI * 2;
						const stagger = maxTargets >= 7 ? (tIdx % 2) * 24 : 0;
						return makeNode(d, clampX(sx + Math.cos(a) * (r + stagger)), clampY(sy + Math.sin(a) * (r + stagger)), false, false);
					});
				} else {
					const targetSpan = maxTargets <= 1 ? 0 : Math.min(Math.PI * 1.45, Math.max(Math.PI * 0.62, (maxTargets / Math.max(totalCount, 1)) * Math.PI * 1.85));
					targetNodes = targetsRaw.slice(0, maxTargets).map((d, tIdx) => {
						const step = maxTargets === 1 ? 0 : (tIdx / (maxTargets - 1) - 0.5) * targetSpan;
						const a = outwardAngle + step;
						const r = dynamicR + (totalCount >= 6 ? (tIdx % 2) * 24 : 0);
						return makeNode(d, clampX(sx + Math.cos(a) * r), clampY(sy + Math.sin(a) * r), false, false);
					});
				}
			}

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

		// Roaming devices orbit directly off the central Pulse Hub (outside Home/Work site clusters)
		const roamingRaw = devices.filter((d) => Boolean(d.roaming));
		const computedRoaming: MeshDeviceNode[] = roamingRaw.map((d, rIdx) => {
			const isThisPc = Boolean(normalizedLocalMac && d.macAddress.toUpperCase() === normalizedLocalMac) || Boolean(thisDeviceId && d.id === thisDeviceId);
			const spread = roamingRaw.length === 1 ? 0 : (rIdx - (roamingRaw.length - 1) / 2) * 0.72;
			const a = (sites.length === 3 ? Math.PI / 2 : -Math.PI / 2) + spread;
			const r = 135;
			return {
				device: d,
				x: clampX(hubPos.x + Math.cos(a) * r),
				y: clampY(hubPos.y + Math.sin(a) * r),
				isBridge: false,
				isRoaming: true,
				isOnline: d.online || isThisPc,
				isThisPc,
				siteId: d.siteId,
			};
		});

		const flatDevices = [...computedSites.flatMap((s) => s.devices), ...computedRoaming];
		return { hub: hubPos, siteNodes: computedSites, roamingNodes: computedRoaming, allDeviceNodes: flatDevices };
	}, [sites, devices, localMac, thisDeviceId, thisPcWolBridge, isCloudConnected]);

	const activeSelectedSite =
		selected?.kind === 'site'
			? siteNodes.find((s) => s.site.id === selected.id) || null
			: selected?.kind === 'device'
				? siteNodes.find((s) => s.devices.some((d) => d.device.id === selected.id)) || null
				: null;

	const activeSelectedDevice = selected?.kind === 'device' ? allDeviceNodes.find((d) => d.device.id === selected.id) || null : null;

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

	const totalOnlineBridges = siteNodes.reduce((acc, s) => acc + s.onlineBridges.length, 0);

	return (
		<div className="space-y-4">
			{/* Mesh Canvas */}
			<div className="relative overflow-hidden rounded-3xl border border-(--border)/10 bg-(--background)/45 backdrop-blur-md">
				<div className="pointer-events-none absolute left-4 top-4 z-10 flex flex-wrap items-center gap-2">
					{viewerMode === 'local-site' ? (
						<Badge variant="green">
							<Wifi className="h-3 w-3" />
							<span>{viewerSiteName ? `On network: ${viewerSiteName}` : 'On local network'}</span>
						</Badge>
					) : viewerMode === 'roaming' ? (
						<Badge variant="accent">
							<Cloud className="h-3 w-3" />
							<span>Via Cloud • Roaming</span>
						</Badge>
					) : viewerMode === 'cloud' ? (
						<Badge variant="accent">
							<Cloud className="h-3 w-3" />
							<span>Via Cloud</span>
						</Badge>
					) : null}
					<Badge variant={totalOnlineBridges > 0 ? 'green' : 'muted'}>
						<span className={`h-1.5 w-1.5 rounded-full ${totalOnlineBridges > 0 ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)'}`} />
						<span>{totalOnlineBridges === 1 ? t('networks.bridgeActiveSingle') : t('networks.bridgeActivePlural', { count: totalOnlineBridges })}</span>
					</Badge>
					<Badge variant="muted">
						{sites.length} {sites.length === 1 ? t('common.network').toLowerCase() : t('common.networks').toLowerCase()} • {devices.length} {t('common.devices').toLowerCase()}
					</Badge>
				</div>

				{!isCloudConnected && onOpenCloudSync && (
					<div className="absolute right-4 top-4 z-10">
						<Button size="sm" variant="secondary" onClick={onOpenCloudSync} className="rounded-xl">
							<Cloud className="h-3.5 w-3.5 text-(--accent)" />
							<span>{t('networks.connectCloud')}</span>
						</Button>
					</div>
				)}

				<svg viewBox="0 0 1160 680" className="block h-[500px] w-full select-none sm:h-[560px]">
					<defs>
						<radialGradient id="pulseHubGlow" cx="50%" cy="50%" r="50%">
							<stop offset="0%" stopColor="var(--accent)" stopOpacity="0.34" />
							<stop offset="65%" stopColor="var(--accent)" stopOpacity="0.06" />
							<stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
						</radialGradient>
						<radialGradient id="pulseBridgeGlow" cx="50%" cy="50%" r="50%">
							<stop offset="0%" stopColor="var(--accent-green)" stopOpacity="0.32" />
							<stop offset="100%" stopColor="var(--accent-green)" stopOpacity="0" />
						</radialGradient>
						<filter id="meshGlow" x="-40%" y="-40%" width="180%" height="180%">
							<feGaussianBlur stdDeviation="4" result="blur" />
							<feMerge>
								<feMergeNode in="blur" />
								<feMergeNode in="SourceGraphic" />
							</feMerge>
						</filter>
					</defs>

					{/* Soft hub aura */}
					<circle cx={hub.x} cy={hub.y} r="135" fill="url(#pulseHubGlow)" />

					{/* LAYER 1: Site Cluster Halos */}
					{siteNodes.map((sn) => {
						const isActiveSite = hoveredId === sn.site.id || activeSelectedSite?.site.id === sn.site.id;
						const maxNodeDist = sn.devices.length > 0 ? Math.max(...sn.devices.map((d) => Math.hypot(d.x - sn.x, d.y - sn.y))) : 0;
						const haloR = sn.devices.length === 0 ? 74 : Math.max(110, Math.round(maxNodeDist + 44));
						return (
							<circle
								key={`halo-${sn.site.id}`}
								cx={sn.x}
								cy={sn.y}
								r={haloR}
								fill="color-mix(in srgb, var(--foreground) 35%, transparent)"
								stroke={isActiveSite ? 'var(--accent)' : 'color-mix(in srgb, var(--border) 14%, transparent)'}
								strokeWidth={isActiveSite ? 1.5 : 1}
								strokeDasharray={sn.onlineBridges.length > 0 ? undefined : '5 5'}
								className="transition-all duration-200"
							/>
						);
					})}

					{/* LAYER 2: Hub <-> Bridges / Sites Links */}
					{siteNodes.map((sn) => {
						if (sn.bridges.length === 0) {
							const isHighlighted = hoveredId === sn.site.id || activeSelectedSite?.site.id === sn.site.id;
							return (
								<line
									key={`hub-site-${sn.site.id}`}
									x1={hub.x}
									y1={hub.y}
									x2={sn.x}
									y2={sn.y}
									stroke={isHighlighted ? 'var(--accent)' : 'color-mix(in srgb, var(--border) 26%, transparent)'}
									strokeWidth={isHighlighted ? 2 : 1.5}
									strokeDasharray="6 6"
								/>
							);
						}

						return sn.bridges.map((b, bIdx) => {
							const pathId = `path-hub-${b.device.id}`;
							const mx = (hub.x + b.x) / 2;
							const my = (hub.y + b.y) / 2 + (bIdx % 2 === 0 ? -18 : 18);
							const dStr = `M ${hub.x} ${hub.y} Q ${mx} ${my} ${b.x} ${b.y}`;
							const highlighted = hoveredId === b.device.id || hoveredId === sn.site.id || activeSelectedDevice?.device.id === b.device.id || wakingDeviceId !== null;
							const strokeColor = b.isOnline ? (isCloudConnected && relayLive ? 'var(--accent-green)' : 'var(--accent)') : 'color-mix(in srgb, var(--border) 28%, transparent)';

							return (
								<g key={pathId}>
									<path
										id={pathId}
										d={dStr}
										fill="none"
										stroke={strokeColor}
										strokeOpacity={b.isOnline ? (highlighted ? 0.95 : 0.65) : 0.45}
										strokeWidth={b.isOnline ? (highlighted ? 2.8 : 2) : 1.4}
										strokeDasharray={b.isOnline ? undefined : '5 5'}
									/>
									{b.isOnline && (
										<circle r={highlighted ? 3.8 : 3} fill={strokeColor} filter="url(#meshGlow)">
											<animateMotion dur="2.6s" repeatCount="indefinite" path={dStr} />
										</circle>
									)}
								</g>
							);
						});
					})}

					{/* LAYER 3: Full Bridge Mesh Web — Every Bridge connects to EVERY other device in the same Site */}
					{siteNodes.map((sn) => {
						const links: React.ReactNode[] = [];
						const seenPairs = new Set<string>();

						for (const bridge of sn.bridges) {
							for (const other of sn.devices) {
								if (other.device.id === bridge.device.id) continue;
								const pairKey = [bridge.device.id, other.device.id].sort().join('::');
								if (seenPairs.has(pairKey)) continue;
								seenPairs.add(pairKey);

								const isPairSelected =
									activeSelectedDevice?.device.id === bridge.device.id ||
									activeSelectedDevice?.device.id === other.device.id ||
									hoveredId === bridge.device.id ||
									hoveredId === other.device.id;
								const isWakeActive = wakingDeviceId === other.device.id || wakingDeviceId === bridge.device.id;
								const bothBridges = bridge.isBridge && other.isBridge;
								const activeLink = bridge.isOnline || (other.isBridge && other.isOnline) || isWakeActive;

								// Always orient pulse flow OUTWARD from the active/selected bridge (and prefer always-on servers/NAS as source)
								let source = bridge;
								let target = other;
								const isServerLike = (n: MeshDeviceNode) => n.device.deviceType === 'server' || n.device.deviceType === 'nas';
								if (wakingDeviceId === bridge.device.id && other.isBridge) {
									source = other;
									target = bridge;
								} else if (wakingDeviceId === other.device.id) {
									source = bridge;
									target = other;
								} else if ((activeSelectedDevice?.device.id === other.device.id || hoveredId === other.device.id) && other.isBridge) {
									source = other;
									target = bridge;
								} else if ((activeSelectedDevice?.device.id === bridge.device.id || hoveredId === bridge.device.id) && bridge.isBridge) {
									source = bridge;
									target = other;
								} else if (bothBridges) {
									if (other.isOnline && !bridge.isOnline) {
										source = other;
										target = bridge;
									} else if (isServerLike(other) && !isServerLike(bridge) && other.isOnline) {
										source = other;
										target = bridge;
									}
								}

								// Slight quadratic arc so dense webs remain crisp and readable
								const mx = (source.x + target.x) / 2;
								const my = (source.y + target.y) / 2 + (bothBridges ? -16 : 12);
								const dStr = `M ${source.x} ${source.y} Q ${mx} ${my} ${target.x} ${target.y}`;
								const strokeColor = isWakeActive
									? 'var(--accent)'
									: activeLink
										? bothBridges
											? 'var(--accent-green)'
											: 'var(--accent)'
										: 'color-mix(in srgb, var(--border) 24%, transparent)';

								links.push(
									<g key={`mesh-${pairKey}`}>
										<path
											d={dStr}
											fill="none"
											stroke={strokeColor}
											strokeOpacity={isWakeActive ? 1 : isPairSelected ? 0.92 : activeLink ? (bothBridges ? 0.55 : 0.45) : 0.28}
											strokeWidth={isWakeActive ? 3 : isPairSelected ? 2.2 : bothBridges ? 1.6 : 1.35}
											strokeDasharray={activeLink ? (bothBridges && !isPairSelected ? '4 4' : undefined) : '4 4'}
										/>
										{(isWakeActive || (activeLink && isPairSelected)) && (
											<circle r={isWakeActive ? 4.2 : 3} fill={strokeColor} filter="url(#meshGlow)">
												<animateMotion dur={isWakeActive ? '0.7s' : '2.1s'} repeatCount="indefinite" path={dStr} />
											</circle>
										)}
									</g>
								);
							}
						}

						// If a site has NO bridges yet, connect its devices to the site anchor so they stay grouped
						if (sn.bridges.length === 0) {
							for (const dev of sn.devices) {
								const isHover = hoveredId === dev.device.id || activeSelectedDevice?.device.id === dev.device.id;
								links.push(
									<line
										key={`site-dev-${sn.site.id}-${dev.device.id}`}
										x1={sn.x}
										y1={sn.y}
										x2={dev.x}
										y2={dev.y}
										stroke={isHover ? 'var(--accent)' : 'color-mix(in srgb, var(--border) 24%, transparent)'}
										strokeWidth={isHover ? 1.8 : 1.2}
										strokeDasharray="4 4"
									/>
								);
							}
						}

						return links;
					})}

					{/* LAYER 4: Subtle Site-center anchor spokes to bridges */}
					{siteNodes.map((sn) =>
						sn.bridges.map((b) => (
							<line
								key={`anchor-${sn.site.id}-${b.device.id}`}
								x1={sn.x}
								y1={sn.y}
								x2={b.x}
								y2={b.y}
								stroke="color-mix(in srgb, var(--border) 22%, transparent)"
								strokeWidth="1"
								strokeDasharray="2 4"
							/>
						))
					)}

					{/* LAYER 4.5: Hub <-> Roaming Devices Links */}
					{roamingNodes.map((rn) => {
						const dStr = `M ${rn.x} ${rn.y} L ${hub.x} ${hub.y}`;
						const highlighted = hoveredId === rn.device.id || activeSelectedDevice?.device.id === rn.device.id;
						return (
							<g key={`roam-link-${rn.device.id}`}>
								<path d={dStr} fill="none" stroke="#38bdf8" strokeOpacity={highlighted ? 0.95 : 0.65} strokeWidth={highlighted ? 2.4 : 1.7} strokeDasharray="5 4" />
								{rn.isOnline && (
									<circle r="3" fill="#38bdf8" filter="url(#meshGlow)">
										<animateMotion dur="2.4s" repeatCount="indefinite" path={dStr} />
									</circle>
								)}
							</g>
						);
					})}

					{/* LAYER 5: Site Center Anchor Nodes */}
					{siteNodes.map((sn) => {
						const isSelected = selected?.kind === 'site' && selected.id === sn.site.id;
						const hasOnline = sn.onlineBridges.length > 0;
						return (
							<g
								key={`site-node-${sn.site.id}`}
								transform={`translate(${sn.x}, ${sn.y})`}
								onClick={() => {
									setSelected({ kind: 'site', id: sn.site.id });
									setRenamingSiteId(null);
								}}
								onMouseEnter={() => setHoveredId(sn.site.id)}
								onMouseLeave={() => setHoveredId(null)}
								className="cursor-pointer"
							>
								<circle
									r={22}
									fill={isSelected ? 'var(--accent)' : 'var(--foreground)'}
									stroke={isSelected ? 'var(--text)' : hasOnline ? 'var(--accent-green)' : 'color-mix(in srgb, var(--border) 35%, transparent)'}
									strokeWidth={isSelected ? 2.5 : 1.8}
								/>
								<SvgGlobeIcon color={isSelected ? '#ffffff' : hasOnline ? 'var(--accent-green)' : 'var(--accent)'} />
								<text y={36} textAnchor="middle" fill="var(--text)" fontSize="12" fontWeight="700">
									{sn.site.name}
								</text>
								<text y={50} textAnchor="middle" fill="var(--text-muted)" fontSize="10">
									{sn.onlineBridges.length > 0 ? t('networks.bridgesOnShort', { count: sn.onlineBridges.length }) : `${sn.devices.length} ${t('common.devices').toLowerCase()}`}
								</text>
							</g>
						);
					})}

					{/* LAYER 6: Bridge & Device Nodes */}
					{allDeviceNodes.map((node) => {
						const isSelected = selected?.kind === 'device' && selected.id === node.device.id;
						const isWaking = wakingDeviceId === node.device.id;
						const r = node.isBridge ? 20 : 16;
						const iconColor = isSelected ? '#ffffff' : node.isRoaming ? '#38bdf8' : node.isOnline ? 'var(--text)' : 'var(--text-muted)';
						const statusColor = node.isRoaming ? '#38bdf8' : node.isOnline ? 'var(--accent-green)' : node.isBridge ? 'var(--accent-orange)' : 'var(--text-muted)';

						return (
							<g
								key={`dev-node-${node.device.id}`}
								transform={`translate(${node.x}, ${node.y})`}
								onClick={() => setSelected({ kind: 'device', id: node.device.id })}
								onMouseEnter={() => setHoveredId(node.device.id)}
								onMouseLeave={() => setHoveredId(null)}
								className="cursor-pointer"
							>
								{node.isBridge && node.isOnline && <circle r={32} fill="url(#pulseBridgeGlow)" />}
								{isWaking && (
									<circle r={r + 8} fill="none" stroke="var(--accent)" strokeWidth="2" strokeOpacity="0.8">
										<animate attributeName="r" from={r} to={r + 18} dur="0.9s" repeatCount="indefinite" />
										<animate attributeName="opacity" from="0.9" to="0" dur="0.9s" repeatCount="indefinite" />
									</circle>
								)}
								<circle
									r={r}
									fill={isSelected ? 'var(--accent)' : 'var(--foreground)'}
									stroke={
										isSelected
											? 'var(--text)'
											: node.isRoaming
												? '#38bdf8'
												: node.isBridge
													? node.isOnline
														? 'var(--accent-green)'
														: 'var(--accent-orange)'
													: node.isOnline
														? 'var(--accent-green)'
														: 'color-mix(in srgb, var(--border) 35%, transparent)'
									}
									strokeWidth={node.isBridge || node.isRoaming ? 2.4 : 1.7}
								/>
								<SvgDeviceNodeIcon type={node.device.deviceType} color={iconColor} scale={node.isBridge ? 0.78 : 0.66} />
								<circle cx={r * 0.72} cy={-r * 0.72} r={4.2} fill={statusColor} stroke="var(--background)" strokeWidth="1.6" />
								<text y={r + 14} textAnchor="middle" fill="var(--text)" fontSize={node.isBridge ? '11' : '10'} fontWeight={node.isBridge ? '700' : '600'}>
									{node.device.name.length > 16 ? `${node.device.name.slice(0, 15)}…` : node.device.name}
								</text>
								{node.isBridge && (
									<text y={r + 26} textAnchor="middle" fill={node.isOnline ? 'var(--accent-green)' : 'var(--text-muted)'} fontSize="9" fontWeight="700">
										{node.isThisPc ? `BRIDGE • ${t('networks.thisPc').toUpperCase()}` : 'BRIDGE'}
									</text>
								)}
								{node.isRoaming && (
									<text y={r + 26} textAnchor="middle" fill="#38bdf8" fontSize="9" fontWeight="700">
										{node.isThisPc ? `ROAMING • ${t('networks.thisPc').toUpperCase()}` : 'ROAMING'}
									</text>
								)}
							</g>
						);
					})}

					{/* LAYER 7: Central Hub Node */}
					<g transform={`translate(${hub.x}, ${hub.y})`} onClick={() => setSelected({ kind: 'hub' })} className="cursor-pointer">
						{(relayLive || totalOnlineBridges > 0) && (
							<circle r="44" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeOpacity="0.45">
								<animate attributeName="r" from="34" to="54" dur="2.8s" repeatCount="indefinite" />
								<animate attributeName="opacity" from="0.55" to="0" dur="2.8s" repeatCount="indefinite" />
							</circle>
						)}
						<circle r="34" fill="var(--background)" stroke={selected?.kind === 'hub' ? 'var(--text)' : 'var(--accent)'} strokeWidth="2.5" filter="url(#meshGlow)" />
						<circle r="27" fill="color-mix(in srgb, var(--accent) 16%, var(--foreground))" />
						<text y="-2" textAnchor="middle" fill="var(--accent)" fontSize="11" fontWeight="800" letterSpacing="1">
							PULSE
						</text>
						<text y="12" textAnchor="middle" fill="var(--text-muted)" fontSize="9" fontWeight="600">
							{isCloudConnected ? (relayLive ? t('networks.hubCloudLive') : t('networks.hubCloud')) : t('networks.hubLocalTag')}
						</text>
						<text y="50" textAnchor="middle" fill="var(--text)" fontSize="11" fontWeight="700">
							{isCloudConnected ? cloudUsername || 'Xernerx Cloud' : t('networks.hubLocal')}
						</text>
					</g>
				</svg>
			</div>

			{/* RICH DETAIL INSPECTOR VIEW */}
			{activeSelectedDevice ? (
				(() => {
					const d = activeSelectedDevice.device;
					const isThisPc = activeSelectedDevice.isThisPc;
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
						<div className="space-y-4 rounded-3xl border border-(--border)/12 bg-(--foreground)/40 p-5 backdrop-blur-md">
							{/* Header Bar */}
							<div className="flex flex-wrap items-start justify-between gap-4">
								<div className="flex items-center gap-3.5">
									{d.wallpaperDataUrl ? (
										<img src={d.wallpaperDataUrl} alt={d.name} className="h-14 w-24 shrink-0 rounded-2xl border border-(--border)/15 object-cover shadow-xs" />
									) : (
										<div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
											<DeviceKindIcon type={d.deviceType} className="h-5 w-5" />
										</div>
									)}
									<div>
										<div className="flex flex-wrap items-center gap-2">
											<h3 className="text-base font-bold text-(--text)">{d.name}</h3>
											<Badge variant={activeSelectedDevice.isOnline ? 'green' : 'muted'}>
												<span className={`h-1.5 w-1.5 rounded-full ${activeSelectedDevice.isOnline ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)'}`} />
												<span>{activeSelectedDevice.isOnline ? t('common.online') : t('common.offline')}</span>
											</Badge>
											{activeSelectedDevice.isRoaming ? (
												<Badge variant="accent">Roaming</Badge>
											) : activeSelectedDevice.isBridge ? (
												<Badge variant="accent">
													<Shield className="h-3 w-3" /> WOL-Bridge
												</Badge>
											) : null}
											{activeSelectedDevice.isThisPc && <Badge variant="muted">{t('networks.thisPc')}</Badge>}
											{d.appVersion && <Badge variant="muted">v{d.appVersion}</Badge>}
										</div>
										<p className="mt-0.5 text-xs text-(--text-muted)">
											{activeSelectedDevice.isRoaming ? 'Roaming' : activeSelectedSite?.site.name || '-'} • {d.deviceType} • {d.osVersion || d.os}
										</p>
									</div>
								</div>

								<div className="flex flex-wrap items-center gap-1.5">
									{!activeSelectedDevice.isOnline ? (
										supportsWakeOnLan(d) ? (
											<Button size="sm" onClick={() => handleTriggerWake(activeSelectedDevice)} className="rounded-xl">
												<Zap className="h-3.5 w-3.5" />
												<span>{t('devices.wakeSend')}</span>
											</Button>
										) : null
									) : (
										<>
											{host && onSshDevice && (supportsComputerActions(d) || d.deviceType === 'router') && (
												<Button size="sm" variant="secondary" onClick={() => onSshDevice(d, host)} className="rounded-xl">
													<Terminal className="h-3.5 w-3.5" />
													<span>SSH</span>
												</Button>
											)}
											{host && onVscodeDevice && supportsComputerActions(d) && (
												<Button size="sm" variant="secondary" onClick={() => onVscodeDevice(d, host)} className="rounded-xl">
													<Code2 className="h-3.5 w-3.5" />
													<span>Code</span>
												</Button>
											)}
											{(host || d.rdpHost) && onRdpDevice && supportsComputerActions(d) && (
												<Button size="sm" variant="secondary" onClick={() => onRdpDevice(d, d.rdpHost || host || '')} className="rounded-xl">
													{d.rdpHost && d.rdpMode === 'cloudflare' ? <Cloud className="h-3.5 w-3.5 text-(--accent)" /> : <Monitor className="h-3.5 w-3.5" />}
													<span>RDP</span>
												</Button>
											)}
											{supportsComputerActions(d) && onConfigureRdpDevice && (
												<Button size="sm" variant="ghost" onClick={() => onConfigureRdpDevice(d)} className="rounded-xl">
													<Monitor className="h-3.5 w-3.5" />
													<span>{t('rdp.configureBtn')}</span>
												</Button>
											)}
											{supportsComputerActions(d) && (host || isThisPc) && onOpenExplorer && (
												<Button size="sm" variant="secondary" onClick={() => onOpenExplorer(d)} className="rounded-xl">
													<FolderOpen className="h-3.5 w-3.5" />
													<span>Explorer</span>
												</Button>
											)}
											{d.kind === 'managed' && d.capabilities.remoteUpdate && onUpdateDevice && (
												<Button size="sm" variant="secondary" onClick={() => onUpdateDevice(d)} className="rounded-xl">
													<Download className="h-3.5 w-3.5 text-(--accent)" />
													<span>Update</span>
												</Button>
											)}
											{d.kind === 'managed' && onPowerDevice && (
												<>
													<button
														type="button"
														disabled={!d.powerPolicy.allowSleep}
														title={d.powerPolicy.allowSleep ? t('devices.sleep') : `${t('devices.sleep')} (locked)`}
														onClick={() => onPowerDevice(d, 'sleep')}
														className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-(--border)/14 bg-(--background)/55 text-(--text-muted) transition hover:border-(--accent)/45 hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-35"
													>
														{d.powerPolicy.allowSleep ? <Moon className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
													</button>
													<button
														type="button"
														disabled={!d.powerPolicy.allowRestart}
														title={d.powerPolicy.allowRestart ? t('devices.restart') : `${t('devices.restart')} (locked)`}
														onClick={() => onPowerDevice(d, 'restart')}
														className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-(--border)/14 bg-(--background)/55 text-(--text-muted) transition hover:border-(--accent)/45 hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-35"
													>
														{d.powerPolicy.allowRestart ? <RotateCw className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
													</button>
													<button
														type="button"
														disabled={!d.powerPolicy.allowShutdown}
														title={d.powerPolicy.allowShutdown ? t('devices.shutdown') : `${t('devices.shutdown')} (locked)`}
														onClick={() => onPowerDevice(d, 'shutdown')}
														className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[var(--accent-red)]/30 bg-[var(--accent-red)]/12 text-[var(--accent-red)] transition hover:bg-[var(--accent-red)]/25 disabled:cursor-not-allowed disabled:opacity-35"
													>
														{d.powerPolicy.allowShutdown ? <Power className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
													</button>
												</>
											)}
										</>
									)}
									<Button size="sm" variant="secondary" onClick={() => onViewSiteDevices(activeSelectedDevice.siteId)} className="rounded-xl">
										{t('networks.openInDevices')}
									</Button>
									<button
										type="button"
										onClick={() => setSelected(null)}
										aria-label={t('common.close')}
										className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-(--border)/12 bg-(--background)/50 text-(--text-muted) hover:text-(--text)"
									>
										<X className="h-3.5 w-3.5" />
									</button>
								</div>
							</div>

							{/* Full Detail Grid */}
							<div className="grid gap-3 md:grid-cols-3">
								{/* 1. Network & Identity */}
								<div className="space-y-2 rounded-2xl border border-(--border)/10 bg-(--background)/45 p-3.5 text-xs">
									<div className="text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">Network &amp; Identity</div>
									<div className="divide-y divide-(--border)/10">
										<div className="flex justify-between py-1.5">
											<span className="text-(--text-muted)">Site</span>
											{activeSelectedDevice.isRoaming || !activeSelectedSite ? (
												<span className="font-semibold text-sky-400">Roaming</span>
											) : (
												<button
													type="button"
													onClick={() => setSelected({ kind: 'site', id: activeSelectedSite.site.id })}
													className="cursor-pointer font-semibold text-(--accent) hover:underline"
												>
													{activeSelectedSite.site.name}
												</button>
											)}
										</div>
										<div className="flex justify-between py-1.5">
											<span className="text-(--text-muted)">Hostname</span>
											<span className="font-mono font-semibold text-(--text)">{d.hostname || d.name}</span>
										</div>
										<div className="flex justify-between py-1.5">
											<span className="text-(--text-muted)">LAN IP</span>
											<span className="font-mono text-(--text)">{d.lanIp || '-'}</span>
										</div>
										<div className="flex justify-between py-1.5">
											<span className="text-(--text-muted)">MAC</span>
											<span className="font-mono text-(--text)">{d.macAddress}</span>
										</div>
										{d.tailscaleIp && (
											<div className="flex justify-between py-1.5">
												<span className="text-(--text-muted)">Tailscale</span>
												<span className="font-mono text-(--accent)">{d.tailscaleIp}</span>
											</div>
										)}
										<div className="flex justify-between py-1.5">
											<span className="text-(--text-muted)">Ports</span>
											<span className="font-mono text-(--text)">
												SSH :{d.sshPort} • RDP :{d.rdpPort}
											</span>
										</div>
										{d.rdpHost && (
											<div className="flex justify-between gap-2 py-1.5">
												<span className="text-(--text-muted)">Remote RDP</span>
												<span className="truncate font-mono text-(--accent)">{d.rdpMode === 'cloudflare' ? `CF • ${d.rdpHost}` : d.rdpHost}</span>
											</div>
										)}
									</div>
								</div>

								{/* 2. Live Telemetry */}
								<div className="space-y-2.5 rounded-2xl border border-(--border)/10 bg-(--background)/45 p-3.5 text-xs">
									<div className="flex items-center justify-between">
										<span className="text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">Live Telemetry</span>
										<span className="inline-flex items-center gap-1 text-[10px] text-(--text-muted)">
											<Clock className="h-3 w-3" />
											{formatLastSeen(d.lastSeenAt)}
										</span>
									</div>

									{d.telemetry ? (
										<div className="space-y-2.5">
											{typeof d.telemetry.cpuTempC === 'number' || typeof d.telemetry.gpuTempC === 'number' ? (
												<div className="grid grid-cols-3 gap-2 text-center">
													<div className="rounded-xl border border-(--border)/10 bg-(--foreground)/40 p-2">
														<div className="text-[10px] text-(--text-muted)">CELL</div>
														<div className="font-mono font-bold text-(--text)">{d.telemetry.cpuTempC ?? '-'}°C</div>
													</div>
													<div className="rounded-xl border border-(--border)/10 bg-(--foreground)/40 p-2">
														<div className="text-[10px] text-(--text-muted)">RSX</div>
														<div className="font-mono font-bold text-(--text)">{d.telemetry.gpuTempC ?? '-'}°C</div>
													</div>
													<div className="rounded-xl border border-(--border)/10 bg-(--foreground)/40 p-2">
														<div className="text-[10px] text-(--text-muted)">Fan</div>
														<div className="font-mono font-bold text-(--text)">{d.telemetry.fanPercent ?? '-'}%</div>
													</div>
												</div>
											) : d.deviceType !== 'console' ? (
												<>
													<div>
														<div className="mb-1 flex justify-between text-[11px]">
															<span className="flex items-center gap-1 text-(--text-muted)">
																<Cpu className="h-3 w-3 text-(--accent)" /> CPU
															</span>
															<span className="font-mono font-bold text-(--text)">{d.telemetry.cpuPercent}%</span>
														</div>
														<div className="h-1.5 w-full overflow-hidden rounded-full bg-(--border)/15">
															<div className="h-full rounded-full bg-(--accent)" style={{ width: `${Math.min(100, Math.max(2, d.telemetry.cpuPercent))}%` }} />
														</div>
													</div>

													<div>
														<div className="mb-1 flex justify-between text-[11px]">
															<span className="text-(--text-muted)">RAM</span>
															<span className="font-mono font-bold text-(--text)">
																{d.telemetry.ramPercent}%
																{ramUsedGb && ramTotalGb ? (
																	<span className="font-normal text-(--text-muted)">
																		{' '}
																		({ramUsedGb}/{ramTotalGb} GB)
																	</span>
																) : null}
															</span>
														</div>
														<div className="h-1.5 w-full overflow-hidden rounded-full bg-(--border)/15">
															<div className="h-full rounded-full bg-[var(--accent-green)]" style={{ width: `${Math.min(100, Math.max(2, d.telemetry.ramPercent))}%` }} />
														</div>
													</div>
												</>
											) : null}

											{d.telemetry.nowPlaying && (
												<div className="flex items-center justify-between rounded-xl border border-(--accent)/25 bg-(--accent)/10 px-2.5 py-1.5 text-[11px]">
													<span className="text-(--text-muted)">Now Playing</span>
													<span className="truncate font-semibold text-(--text)">{d.telemetry.nowPlaying}</span>
												</div>
											)}

											{d.telemetry.storageVolumes && d.telemetry.storageVolumes.length > 0 ? (
												<div className="space-y-2">
													{d.telemetry.storageVolumes.map((vol) => (
														<div key={vol.mount}>
															<div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
																<span className="flex min-w-0 items-center gap-1.5 text-(--text-muted)">
																	<HardDrive className="h-3 w-3 shrink-0 text-sky-400" />
																	<span className="truncate font-mono font-semibold text-(--text)">{vol.mount}</span>
																	{onOpenExplorer && (host || isThisPc) && (
																		<button
																			type="button"
																			title={
																				isThisPc
																					? `Open ${vol.mount} in Explorer`
																					: /^([A-Za-z]):?$/.test(vol.mount) && host
																						? `Open \\\\${host}\\${vol.mount[0]!.toUpperCase()}$ in Explorer`
																						: `Open ${host} in Explorer`
																			}
																			onClick={() => onOpenExplorer(d, vol.mount)}
																			className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border border-(--border)/15 bg-(--foreground)/45 text-(--text-muted) transition hover:border-(--accent)/50 hover:bg-(--accent)/15 hover:text-(--accent)"
																		>
																			<FolderOpen className="h-3 w-3" />
																		</button>
																	)}
																</span>
																<span className="shrink-0 font-mono font-bold text-(--text)">
																	{vol.percent}%
																	<span className="font-normal text-(--text-muted)">
																		{' '}
																		({vol.usedGb}/{vol.totalGb} GB)
																	</span>
																</span>
															</div>
															<div className="h-1.5 w-full overflow-hidden rounded-full bg-(--border)/15">
																<div className="h-full rounded-full bg-sky-400" style={{ width: `${Math.min(100, Math.max(2, vol.percent))}%` }} />
															</div>
														</div>
													))}
												</div>
											) : typeof d.telemetry.storagePercent === 'number' ? (
												<div>
													<div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
														<span className="flex items-center gap-1.5 text-(--text-muted)">
															<HardDrive className="h-3 w-3 text-sky-400" /> Storage
															{onOpenExplorer && (host || isThisPc) && (
																<button
																	type="button"
																	title="Open in Explorer"
																	onClick={() => onOpenExplorer(d)}
																	className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-md border border-(--border)/15 bg-(--foreground)/45 text-(--text-muted) transition hover:border-(--accent)/50 hover:bg-(--accent)/15 hover:text-(--accent)"
																>
																	<FolderOpen className="h-3 w-3" />
																</button>
															)}
														</span>
														<span className="font-mono font-bold text-(--text)">
															{d.telemetry.storagePercent}%
															{d.telemetry.storageUsedGb !== undefined && d.telemetry.storageTotalGb !== undefined ? (
																<span className="font-normal text-(--text-muted)">
																	{' '}
																	({d.telemetry.storageUsedGb}/{d.telemetry.storageTotalGb} GB)
																</span>
															) : null}
														</span>
													</div>
													<div className="h-1.5 w-full overflow-hidden rounded-full bg-(--border)/15">
														<div className="h-full rounded-full bg-sky-400" style={{ width: `${Math.min(100, Math.max(2, d.telemetry.storagePercent))}%` }} />
													</div>
												</div>
											) : null}

											<div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--border)/10 pt-2 text-[11px]">
												<span className="text-(--text-muted)">
													Uptime: <strong className="font-mono text-(--text)">{formatUptime(d.telemetry.uptimeSeconds)}</strong>
												</span>
												<div className="flex gap-1">
													{d.telemetry.sshOpen && <Badge variant="green">SSH Open</Badge>}
													{d.telemetry.rdpOpen && <Badge variant="green">RDP Open</Badge>}
												</div>
											</div>
										</div>
									) : (
										<div className="py-4 text-center text-[11px] text-(--text-muted)">{t('devices.infoNoTelemetry')}</div>
									)}
								</div>

								{/* 3. Capabilities, Policy & Mesh Connections */}
								<div className="space-y-2.5 rounded-2xl border border-(--border)/10 bg-(--background)/45 p-3.5 text-xs">
									<div className="text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">Capabilities &amp; Mesh Links</div>

									<div className="flex flex-wrap gap-1.5">
										{d.capabilities.wolBridge && <Badge variant="green">WOL-Bridge</Badge>}
										{d.capabilities.lanScanner && <Badge variant="muted">LAN Scanner</Badge>}
										{d.capabilities.remotePower && <Badge variant="accent">Remote Power</Badge>}
										{d.capabilities.remoteUpdate && <Badge variant="accent">Remote Update</Badge>}
										{d.capabilities.wolConfigured && <Badge variant="muted">WOL Ready</Badge>}
										{d.kind === 'generic' && <Badge variant="muted">Generic WOL</Badge>}
									</div>

									{d.kind === 'managed' && (
										<div className="flex flex-wrap gap-1.5 border-t border-(--border)/10 pt-2">
											<Badge variant={d.powerPolicy.allowSleep ? 'green' : 'muted'}>
												{d.powerPolicy.allowSleep ? '✓' : '✕'} {t('devices.sleep')}
											</Badge>
											<Badge variant={d.powerPolicy.allowRestart ? 'green' : 'muted'}>
												{d.powerPolicy.allowRestart ? '✓' : '✕'} {t('devices.restart')}
											</Badge>
											<Badge variant={d.powerPolicy.allowShutdown ? 'green' : 'muted'}>
												{d.powerPolicy.allowShutdown ? '✓' : '✕'} {t('devices.shutdown')}
											</Badge>
										</div>
									)}

									<div className="border-t border-(--border)/10 pt-2">
										<div className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase text-(--text-muted)">
											<Link2 className="h-3 w-3 text-(--accent)" />
											<span>{activeSelectedDevice.isBridge ? `Connected Devices (${connectedPeers.length})` : `Reachable via Bridges (${connectedPeers.length})`}</span>
										</div>
										{connectedPeers.length === 0 ? (
											<div className="text-[11px] text-(--text-muted)">-</div>
										) : (
											<div className="flex flex-wrap gap-1.5">
												{connectedPeers.map((peer) => (
													<button
														key={peer.device.id}
														type="button"
														onClick={() => setSelected({ kind: 'device', id: peer.device.id })}
														className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-(--border)/14 bg-(--foreground)/60 px-2.5 py-0.5 text-[11px] font-semibold text-(--text) transition hover:border-(--accent)/50 hover:text-(--accent)"
													>
														<span className={`h-1.5 w-1.5 rounded-full ${peer.isOnline ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)'}`} />
														<span>{peer.device.name}</span>
													</button>
												))}
											</div>
										)}
									</div>
								</div>
							</div>
						</div>
					);
				})()
			) : activeSelectedSite ? (
				<div className="space-y-4 rounded-3xl border border-(--border)/12 bg-(--foreground)/40 p-5 backdrop-blur-md">
					<div className="flex flex-wrap items-center justify-between gap-4">
						<div className="flex items-center gap-3">
							<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
								<Network className="h-5 w-5" />
							</div>
							<div>
								{renamingSiteId === activeSelectedSite.site.id ? (
									<form
										onSubmit={(e) => {
											e.preventDefault();
											void submitRename(activeSelectedSite.site.id);
										}}
										className="flex items-center gap-2"
									>
										<Input value={renameInput} onChange={(e) => setRenameInput(e.target.value)} className="h-8 w-52 text-xs" autoFocus required />
										<Button size="sm" type="submit" loading={renamingBusy} className="h-8 rounded-xl px-2.5">
											<Check className="h-3.5 w-3.5" />
										</Button>
										<Button size="sm" type="button" variant="secondary" onClick={() => setRenamingSiteId(null)} className="h-8 rounded-xl px-2.5">
											<X className="h-3.5 w-3.5" />
										</Button>
									</form>
								) : (
									<div className="flex flex-wrap items-center gap-2">
										<h3 className="text-base font-bold text-(--text)">{activeSelectedSite.site.name}</h3>
										{onRenameSite && (
											<button
												type="button"
												title="Rename network"
												onClick={() => startRename(activeSelectedSite.site)}
												className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-(--border)/12 bg-(--background)/50 text-(--text-muted) transition hover:border-(--accent)/40 hover:text-(--accent)"
											>
												<Pencil className="h-3 w-3" />
											</button>
										)}
										<Badge variant={activeSelectedSite.onlineBridges.length > 0 ? 'green' : 'orange'}>
											{activeSelectedSite.onlineBridges.length > 0
												? activeSelectedSite.onlineBridges.length === 1
													? t('networks.bridgeOnlineSingle')
													: t('networks.bridgeOnlinePlural', { count: activeSelectedSite.onlineBridges.length })
												: t('networks.noActiveBridge')}
										</Badge>
									</div>
								)}
								<p className="mt-0.5 text-xs text-(--text-muted)">
									{t('networks.devicesInNetwork', { count: activeSelectedSite.devices.length })}
									{activeSelectedSite.site.subnetCidr ? ` • ${activeSelectedSite.site.subnetCidr}` : ''}
									{activeSelectedSite.site.broadcastIp ? ` • Broadcast ${activeSelectedSite.site.broadcastIp}` : ''}
								</p>
							</div>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							{onLearnCurrentNetwork && (
								<Button size="sm" variant="secondary" onClick={() => void onLearnCurrentNetwork(activeSelectedSite.site.id)} className="rounded-xl">
									<Wifi className="h-3.5 w-3.5 text-(--accent)" />
									<span>{t('machine.linkNetworkBtn', { site: activeSelectedSite.site.name })}</span>
								</Button>
							)}
							{activeSelectedSite.bridges.length === 0 && onSetupBridge && (
								<Button size="sm" onClick={() => onSetupBridge(activeSelectedSite.site.id)} className="rounded-xl">
									<Shield className="h-3.5 w-3.5" />
									<span>{t('networks.setThisPcAsBridge')}</span>
								</Button>
							)}
							<Button size="sm" variant="secondary" onClick={() => onScanSite(activeSelectedSite.site.id)} className="rounded-xl">
								<Radar className="h-3.5 w-3.5 text-(--accent)" />
								<span>{t('networks.scanAction')}</span>
							</Button>
							<Button size="sm" variant="secondary" onClick={() => onViewSiteDevices(activeSelectedSite.site.id)} className="rounded-xl">
								<Monitor className="h-3.5 w-3.5" />
								<span>{t('networks.devicesAction')}</span>
							</Button>
							{onDeleteSite && activeSelectedSite.devices.length === 0 && (
								<Button
									size="sm"
									variant="danger"
									onClick={() => {
										onDeleteSite(activeSelectedSite.site);
										setSelected(null);
									}}
									className="rounded-xl"
								>
									<Trash2 className="h-3.5 w-3.5" />
									<span>{t('common.delete')}</span>
								</Button>
							)}
							<button
								type="button"
								onClick={() => setSelected(null)}
								aria-label={t('common.close')}
								className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-(--border)/12 bg-(--background)/50 text-(--text-muted) hover:text-(--text)"
							>
								<X className="h-3.5 w-3.5" />
							</button>
						</div>
					</div>

					{/* Learned Network Fingerprints (Gateway MAC / Wi-Fi SSID / Subnet) */}
					{(activeSelectedSite.site.fingerprints || []).length > 0 && (
						<div className="flex flex-wrap items-center gap-1.5 text-[11px]">
							<span className="text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">Auto-detect:</span>
							{Array.from(
								new Map(
									(activeSelectedSite.site.fingerprints || []).map((fp, i) => {
										const label = [fp.ssid, fp.gatewayMac ? `GW ${fp.gatewayMac}` : null, fp.subnetCidr].filter(Boolean).join(' • ');
										return [label || `fp-${i}`, { fp, label }] as const;
									})
								).entries()
							).map(([uniqueKey, { label }]) => (
								<Badge key={uniqueKey} variant="muted">
									<span className="font-mono">{label}</span>
								</Badge>
							))}
						</div>
					)}

					{/* Clickable Devices in this Network */}
					{activeSelectedSite.devices.length > 0 && (
						<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
							{activeSelectedSite.devices.map((node) => (
								<button
									key={node.device.id}
									type="button"
									onClick={() => setSelected({ kind: 'device', id: node.device.id })}
									className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-(--border)/10 bg-(--background)/45 px-3 py-2.5 text-left transition hover:border-(--accent)/45"
								>
									<div className="flex min-w-0 items-center gap-2.5">
										<span className={`h-2 w-2 shrink-0 rounded-full ${node.isOnline ? 'bg-[var(--accent-green)]' : 'bg-(--text-muted)'}`} />
										<div className="min-w-0">
											<div className="truncate text-xs font-bold text-(--text)">{node.device.name}</div>
											<div className="truncate font-mono text-[10px] text-(--text-muted)">{node.device.lanIp || node.device.macAddress}</div>
										</div>
									</div>
									{node.isBridge && <Badge variant="green">Bridge</Badge>}
								</button>
							))}
						</div>
					)}
				</div>
			) : selected?.kind === 'hub' ? (
				<div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-(--border)/12 bg-(--foreground)/40 p-5 backdrop-blur-md">
					<div className="flex items-center gap-3">
						<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							{isCloudConnected ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
						</div>
						<div>
							<div className="flex flex-wrap items-center gap-2">
								<h3 className="text-base font-bold text-(--text)">{isCloudConnected ? cloudUsername || 'Xernerx Cloud' : t('networks.hubLocal')}</h3>
								<Badge variant={relayLive ? 'green' : 'muted'}>{relayLive ? t('modal.relayLive') : isCloudConnected ? t('modal.relayOffline') : t('common.local')}</Badge>
							</div>
							<p className="mt-0.5 text-xs text-(--text-muted)">
								{sites.length} {sites.length === 1 ? t('common.network').toLowerCase() : t('common.networks').toLowerCase()} • {devices.length} {t('common.devices').toLowerCase()} •{' '}
								{totalOnlineBridges} {t('devices.bridge').toLowerCase()}
							</p>
						</div>
					</div>
					<div className="flex items-center gap-2">
						<Button size="sm" variant="secondary" onClick={onAddSite} className="rounded-xl">
							{t('networks.newNetwork')}
						</Button>
						{!isCloudConnected && onOpenCloudSync && (
							<Button size="sm" onClick={onOpenCloudSync} className="rounded-xl">
								{t('networks.connectCloud')}
							</Button>
						)}
					</div>
				</div>
			) : (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--border)/10 bg-(--foreground)/25 px-4 py-3 text-xs text-(--text-muted) backdrop-blur-md">
					<div className="flex items-center gap-2">
						{isCloudConnected ? <Wifi className="h-3.5 w-3.5 text-[var(--accent-green)]" /> : <CloudOff className="h-3.5 w-3.5 text-(--accent)" />}
						<span>{t('networks.meshHint')}</span>
					</div>
					{sites[0] && totalOnlineBridges === 0 && onSetupBridge && (
						<Button size="sm" variant="secondary" onClick={() => onSetupBridge(sites[0].id)} className="rounded-xl">
							{t('networks.setThisPcAsBridgeLong')}
						</Button>
					)}
				</div>
			)}
		</div>
	);
}
