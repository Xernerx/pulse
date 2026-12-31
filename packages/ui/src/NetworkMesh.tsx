/** @format */

'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
	Camera,
	Cast,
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
	Home,
	Laptop,
	Link2,
	Lock,
	Maximize2,
	Minus,
	Monitor,
	Moon,
	Network,
	Pencil,
	Plus,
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
import { Badge, Button, Card, Input, Selector } from '@xernerx/react-ui';
import { groupDevicesBySubnet } from './subnet';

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
	clusterId: string;
	subnet?: string;
}

interface MeshSiteNode {
	clusterId: string;
	site: NetworkSite;
	subnet?: string;
	isSplitSubnet: boolean;
	x: number;
	y: number;
	haloR: number;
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
	onMoveDeviceSite?: (device: Device, targetSiteId: string) => Promise<void> | void;
	onLearnCurrentNetwork?: (siteId: string) => Promise<void>;
	onScanSite: (siteId: string, subnet?: string) => void;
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
	if (type === 'media') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
				<path d="M2 12a9 9 0 0 1 8 8" />
				<path d="M2 16a5 5 0 0 1 4 4" />
				<line x1="2" y1="20" x2="2.01" y2="20" />
			</g>
		);
	}
	if (type === 'smarthome') {
		return (
			<g transform={t} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M3 10.5L12 3l9 7.5" />
				<path d="M5.5 9.5V20h13V9.5" />
				<path d="M9.5 20v-5.5h5V20" />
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
	if (type === 'media') return <Cast className={className} />;
	if (type === 'smarthome') return <Home className={className} />;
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
	onMoveDeviceSite,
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
	const [movingDeviceId, setMovingDeviceId] = useState<string | null>(null);
	const [zoom, setZoom] = useState(1);
	const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
	const [isPanning, setIsPanning] = useState(false);
	const svgRef = useRef<SVGSVGElement | null>(null);
	const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; startPanX: number; startPanY: number }>({
		active: false,
		moved: false,
		startX: 0,
		startY: 0,
		startPanX: 0,
		startPanY: 0,
	});

	const { hub, siteNodes, roamingNodes, allDeviceNodes, hasSplitSubnets, baseViewBox } = useMemo(() => {
		const normalizedLocalMac = localMac?.toUpperCase();

		const isDeviceBridge = (d: Device) => {
			const isThisPc = Boolean(normalizedLocalMac && d.macAddress.toUpperCase() === normalizedLocalMac) || Boolean(thisDeviceId && d.id === thisDeviceId);
			return Boolean(d.capabilities.wolBridge || (isThisPc && thisPcWolBridge));
		};

		// Build cluster definitions: if a site spans 2+ distinct /24 subnets, split it cleanly into separate subnet clusters
		const clusterInputs: Array<{
			clusterId: string;
			site: NetworkSite;
			subnet?: string;
			isSplitSubnet: boolean;
			bridgesRaw: Device[];
			targetsRaw: Device[];
		}> = [];

		for (const site of sites) {
			const siteDevicesRaw = devices.filter((d) => d.siteId === site.id && !d.roaming);
			const groups = groupDevicesBySubnet(siteDevicesRaw, site.subnetCidr);
			const emitCluster = (clusterId: string, subnet: string | undefined, isSplitSubnet: boolean, rawList: Device[]) => {
				const bridgesRaw = rawList.filter(isDeviceBridge).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
				const targetsRaw = rawList.filter((d) => !isDeviceBridge(d)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
				clusterInputs.push({ clusterId, site, subnet, isSplitSubnet, bridgesRaw, targetsRaw });
			};
			if (groups.length >= 2) {
				for (const g of groups) {
					emitCluster(`${site.id}::${g.subnet}`, g.subnet, true, g.devices);
				}
			} else {
				emitCluster(site.id, groups[0]?.subnet || site.subnetCidr || undefined, false, siteDevicesRaw);
			}
		}

		// Step 1: Compute concentric multi-ring layout (relative to cluster center) for EVERY device — no 12-device cap!
		const NODE_ARC_GAP = 76;
		const RING_STEP = 74;

		type PlannedOffset = { device: Device; dx: number; dy: number; isBridge: boolean };
		const planClusterRings = (
			bridgesRaw: Device[],
			targetsRaw: Device[],
			dirToHub: number
		): { offsets: PlannedOffset[]; haloR: number } => {
			const outwardAngle = dirToHub + Math.PI;
			const offsets: PlannedOffset[] = [];
			let maxDist = 0;

			// Pure bridge-only cluster (3+ bridges, 0 targets) -> full 360° ring
			if (bridgesRaw.length >= 3 && targetsRaw.length === 0) {
				const r = Math.max(115, Math.round((bridgesRaw.length * 92) / (2 * Math.PI)));
				const offset = Math.PI / bridgesRaw.length;
				bridgesRaw.forEach((d, idx) => {
					const a = dirToHub + offset + (idx / bridgesRaw.length) * Math.PI * 2;
					offsets.push({ device: d, dx: Math.cos(a) * r, dy: Math.sin(a) * r, isBridge: true });
				});
				maxDist = r;
				return { offsets, haloR: Math.max(110, Math.round(maxDist + 48)) };
			}

			// Bridges sit on an inner arc facing the Hub
			let bridgeR = 0;
			if (bridgesRaw.length > 0) {
				bridgeR = bridgesRaw.length === 1 ? 102 : Math.max(112, Math.min(148, Math.round((bridgesRaw.length * 86) / (Math.PI * 1.15))));
				const bridgeSpan = bridgesRaw.length === 1 ? 0 : Math.min(Math.PI * 1.15, Math.max(Math.PI * 0.55, (bridgesRaw.length - 1) * 0.52));
				bridgesRaw.forEach((d, bIdx) => {
					const spread = bridgesRaw.length === 1 ? 0 : (bIdx / (bridgesRaw.length - 1) - 0.5) * bridgeSpan;
					const a = dirToHub + spread;
					offsets.push({ device: d, dx: Math.cos(a) * bridgeR, dy: Math.sin(a) * bridgeR, isBridge: true });
				});
				maxDist = Math.max(maxDist, bridgeR);
			}

			// Distribute ALL targets cleanly across concentric rings so labels never overlap
			if (targetsRaw.length > 0) {
				let cursor = 0;
				let ringIdx = 0;
				const baseTargetR = bridgesRaw.length > 0 ? Math.max(bridgeR + 12, 122) : Math.max(108, Math.min(138, Math.round((targetsRaw.length * NODE_ARC_GAP) / (2 * Math.PI))));

				while (cursor < targetsRaw.length) {
					const remaining = targetsRaw.length - cursor;
					const r = baseTargetR + ringIdx * RING_STEP;
					const useFullCircle = bridgesRaw.length === 0 && ringIdx === 0;
					const arcSpan = useFullCircle ? Math.PI * 2 : ringIdx === 0 ? (bridgesRaw.length <= 2 ? Math.PI * 1.38 : Math.PI * 1.18) : Math.PI * 1.72;
					const capacity = Math.max(useFullCircle ? 6 : 5, Math.floor((arcSpan * r) / NODE_ARC_GAP));
					const take = Math.min(remaining, capacity);
					const slice = targetsRaw.slice(cursor, cursor + take);

					if (useFullCircle) {
						const startOff = take >= 3 ? Math.PI / take : 0;
						slice.forEach((d, i) => {
							const a = outwardAngle + startOff + (i / take) * Math.PI * 2;
							offsets.push({ device: d, dx: Math.cos(a) * r, dy: Math.sin(a) * r, isBridge: false });
						});
					} else {
						const effectiveSpan = take === 1 ? 0 : Math.min(arcSpan, ((take - 1) * NODE_ARC_GAP) / r);
						slice.forEach((d, i) => {
							const step = take === 1 ? 0 : (i / (take - 1) - 0.5) * effectiveSpan;
							const a = outwardAngle + step;
							offsets.push({ device: d, dx: Math.cos(a) * r, dy: Math.sin(a) * r, isBridge: false });
						});
					}

					maxDist = Math.max(maxDist, r);
					cursor += take;
					ringIdx += 1;
				}
			}

			const haloR = maxDist === 0 ? 78 : Math.max(110, Math.round(maxDist + 50));
			return { offsets, haloR };
		};

		// Step 2: Estimate each cluster's haloR first, then position cluster centers around Hub (0,0) with guaranteed zero halo overlap
		const hubPos: MeshPoint = { x: 0, y: 0 };
		const clusterCount = clusterInputs.length;
		const estimatedRadii = clusterInputs.map((c) => planClusterRings(c.bridgesRaw, c.targetsRaw, Math.PI).haloR);

		const clusterAngles = clusterInputs.map((_, idx) => {
			if (clusterCount === 1) return 0; // single cluster to the right of hub
			if (clusterCount === 2) return idx === 0 ? Math.PI : 0; // left & right
			if (clusterCount === 3) {
				// Top, bottom-right, bottom-left (classic balanced triangle)
				return idx === 0 ? -Math.PI / 2 : idx === 1 ? Math.PI / 6 : (5 * Math.PI) / 6;
			}
			const startAngle = clusterCount === 4 ? -Math.PI / 4 : -Math.PI / 2;
			return (idx / Math.max(clusterCount, 1)) * Math.PI * 2 + startAngle;
		});

		const clusterDists = estimatedRadii.map((hr) => hr + (clusterCount === 1 ? 165 : 125));

		// Push apart any pair of clusters whose halos would touch or overlap
		for (let pass = 0; pass < 4; pass += 1) {
			for (let i = 0; i < clusterCount; i += 1) {
				for (let j = i + 1; j < clusterCount; j += 1) {
					const xi = Math.cos(clusterAngles[i]!) * clusterDists[i]!;
					const yi = Math.sin(clusterAngles[i]!) * clusterDists[i]!;
					const xj = Math.cos(clusterAngles[j]!) * clusterDists[j]!;
					const yj = Math.sin(clusterAngles[j]!) * clusterDists[j]!;
					const dist = Math.hypot(xi - xj, yi - yj);
					const minDist = estimatedRadii[i]! + estimatedRadii[j]! + 56;
					if (dist < minDist) {
						const push = (minDist - dist) * 0.55;
						clusterDists[i] = clusterDists[i]! + push;
						clusterDists[j] = clusterDists[j]! + push;
					}
				}
			}
		}

		// Step 3: Materialize all cluster nodes & device nodes using the final angles/positions
		const computedSites: MeshSiteNode[] = clusterInputs.map((cluster, idx) => {
			const { clusterId, site, subnet, isSplitSubnet, bridgesRaw, targetsRaw } = cluster;
			const angleFromHub = clusterAngles[idx]!;
			const distFromHub = clusterDists[idx]!;
			const sx = hubPos.x + Math.cos(angleFromHub) * distFromHub;
			const sy = hubPos.y + Math.sin(angleFromHub) * distFromHub;
			const dirToHub = Math.atan2(hubPos.y - sy, hubPos.x - sx);

			const { offsets, haloR } = planClusterRings(bridgesRaw, targetsRaw, dirToHub);

			const makeNode = (d: Device, x: number, y: number, isBridge: boolean, isRoaming = false): MeshDeviceNode => {
				const isThisPc = Boolean(normalizedLocalMac && d.macAddress.toUpperCase() === normalizedLocalMac) || Boolean(thisDeviceId && d.id === thisDeviceId);
				const isOnline = d.online || (isThisPc && (Boolean(thisPcWolBridge) || !isCloudConnected));
				return { device: d, x, y, isBridge, isRoaming, isOnline, isThisPc, siteId: site.id, clusterId, subnet };
			};

			const combined = offsets.map((o) => makeNode(o.device, sx + o.dx, sy + o.dy, o.isBridge, false));
			const bridgeNodes = combined.filter((n) => n.isBridge);

			return {
				clusterId,
				site,
				subnet,
				isSplitSubnet,
				x: sx,
				y: sy,
				haloR,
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
			const a = (clusterCount === 3 ? Math.PI / 2 : -Math.PI / 2) + spread;
			const r = 135;
			return {
				device: d,
				x: hubPos.x + Math.cos(a) * r,
				y: hubPos.y + Math.sin(a) * r,
				isBridge: false,
				isRoaming: true,
				isOnline: d.online || isThisPc,
				isThisPc,
				siteId: d.siteId,
				clusterId: d.siteId,
			};
		});

		// Step 4: Auto-fit bounding box around Hub + all cluster halos + roaming devices
		let minX = hubPos.x - 110;
		let maxX = hubPos.x + 110;
		let minY = hubPos.y - 110;
		let maxY = hubPos.y + 110;

		for (const sn of computedSites) {
			minX = Math.min(minX, sn.x - sn.haloR);
			maxX = Math.max(maxX, sn.x + sn.haloR);
			minY = Math.min(minY, sn.y - sn.haloR);
			maxY = Math.max(maxY, sn.y + sn.haloR);
		}
		for (const rn of computedRoaming) {
			minX = Math.min(minX, rn.x - 55);
			maxX = Math.max(maxX, rn.x + 55);
			minY = Math.min(minY, rn.y - 55);
			maxY = Math.max(maxY, rn.y + 55);
		}

		const pad = 54;
		minX -= pad;
		maxX += pad;
		minY -= pad + 18; // extra breathing room for top badges
		maxY += pad;

		let vbW = maxX - minX;
		let vbH = maxY - minY;
		const minW = 1040;
		const minH = 580;
		if (vbW < minW) {
			const diff = (minW - vbW) / 2;
			minX -= diff;
			vbW = minW;
		}
		if (vbH < minH) {
			const diff = (minH - vbH) / 2;
			minY -= diff;
			vbH = minH;
		}

		const flatDevices = [...computedSites.flatMap((s) => s.devices), ...computedRoaming];
		return {
			hub: hubPos,
			siteNodes: computedSites,
			roamingNodes: computedRoaming,
			allDeviceNodes: flatDevices,
			hasSplitSubnets: computedSites.some((s) => s.isSplitSubnet),
			baseViewBox: { x: minX, y: minY, w: vbW, h: vbH },
		};
	}, [sites, devices, localMac, thisDeviceId, thisPcWolBridge, isCloudConnected]);

	const activeSelectedSite =
		selected?.kind === 'site'
			? siteNodes.find((s) => s.clusterId === selected.id || s.site.id === selected.id) || null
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

	const activeVbW = baseViewBox.w / zoom;
	const activeVbH = baseViewBox.h / zoom;
	const activeVbX = baseViewBox.x + (baseViewBox.w - activeVbW) / 2 - pan.x;
	const activeVbY = baseViewBox.y + (baseViewBox.h - activeVbH) / 2 - pan.y;

	const clampZoom = (z: number) => Math.max(0.6, Math.min(3.5, Math.round(z * 100) / 100));
	const resetView = () => {
		setZoom(1);
		setPan({ x: 0, y: 0 });
	};

	const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
		if (e.button !== 0) return;
		dragRef.current = {
			active: true,
			moved: false,
			startX: e.clientX,
			startY: e.clientY,
			startPanX: pan.x,
			startPanY: pan.y,
		};
	};

	const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
		if (!dragRef.current.active || !svgRef.current) return;
		const dxPx = e.clientX - dragRef.current.startX;
		const dyPx = e.clientY - dragRef.current.startY;
		if (!dragRef.current.moved && Math.hypot(dxPx, dyPx) > 4) {
			dragRef.current.moved = true;
			setIsPanning(true);
		}
		if (!dragRef.current.moved) return;
		const rect = svgRef.current.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const scaleX = activeVbW / rect.width;
		const scaleY = activeVbH / rect.height;
		const scale = Math.max(scaleX, scaleY);
		setPan({
			x: dragRef.current.startPanX + dxPx * scale,
			y: dragRef.current.startPanY + dyPx * scale,
		});
	};

	const handleSvgPointerUp = () => {
		dragRef.current.active = false;
		setIsPanning(false);
	};

	const handleSvgWheel = (e: React.WheelEvent<SVGSVGElement>) => {
		if (!e.ctrlKey && !e.metaKey && zoom === 1 && Math.abs(e.deltaY) < 40) return;
		e.preventDefault();
		const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
		setZoom((prev) => clampZoom(prev * factor));
	};

	return (
		<div className="space-y-4">
			{/* Mesh Canvas */}
			<Card padded={false} className="relative overflow-hidden bg-(--background)/45">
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
						{sites.length} {sites.length === 1 ? t('common.network').toLowerCase() : t('common.networks').toLowerCase()}
						{hasSplitSubnets ? ` • ${siteNodes.length} subnets` : ''} • {devices.length} {t('common.devices').toLowerCase()}
					</Badge>
				</div>

				{!isCloudConnected && onOpenCloudSync && (
					<div className="absolute right-4 top-4 z-10">
						<Button size="sm" variant="secondary" onClick={onOpenCloudSync}>
							<Cloud className="h-3.5 w-3.5 text-(--accent)" />
							<span>{t('networks.connectCloud')}</span>
						</Button>
					</div>
				)}

				{/* Zoom & Pan Controls */}
				<div className="absolute right-4 bottom-4 z-10 flex items-center gap-1.5">
					{zoom !== 1 && (
						<Badge size="sm" variant="muted" className="font-mono">
							{Math.round(zoom * 100)}%
						</Badge>
					)}
					<Button size="icon-sm" variant="secondary" title="Zoom out" aria-label="Zoom out" onClick={() => setZoom((z) => clampZoom(z / 1.25))}>
						<Minus className="h-3.5 w-3.5" />
					</Button>
					<Button size="icon-sm" variant="secondary" title="Zoom in" aria-label="Zoom in" onClick={() => setZoom((z) => clampZoom(z * 1.25))}>
						<Plus className="h-3.5 w-3.5" />
					</Button>
					{(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
						<Button size="icon-sm" variant="secondary" title="Reset view" aria-label="Reset view" onClick={resetView}>
							<Maximize2 className="h-3.5 w-3.5" />
						</Button>
					)}
				</div>

				<svg
					ref={svgRef}
					viewBox={`${activeVbX.toFixed(1)} ${activeVbY.toFixed(1)} ${activeVbW.toFixed(1)} ${activeVbH.toFixed(1)}`}
					onPointerDown={handleSvgPointerDown}
					onPointerMove={handleSvgPointerMove}
					onPointerUp={handleSvgPointerUp}
					onPointerLeave={handleSvgPointerUp}
					onWheel={handleSvgWheel}
					onDoubleClick={(e) => {
						if (e.target === svgRef.current) resetView();
					}}
					className={`block h-[540px] w-full select-none sm:h-[620px] ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
				>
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

					{/* LAYER 1: Site / Subnet Cluster Halos */}
					{siteNodes.map((sn) => {
						const isActiveSite = hoveredId === sn.clusterId || activeSelectedSite?.clusterId === sn.clusterId;
						const haloR = sn.haloR;
						return (
							<circle
								key={`halo-${sn.clusterId}`}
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
							const isHighlighted = hoveredId === sn.clusterId || activeSelectedSite?.clusterId === sn.clusterId;
							return (
								<line
									key={`hub-site-${sn.clusterId}`}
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
							const highlighted = hoveredId === b.device.id || hoveredId === sn.clusterId || activeSelectedDevice?.device.id === b.device.id || wakingDeviceId !== null;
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

								const denseCluster = sn.devices.length >= 16;
								links.push(
									<g key={`mesh-${pairKey}`}>
										<path
											d={dStr}
											fill="none"
											stroke={strokeColor}
											strokeOpacity={isWakeActive ? 1 : isPairSelected ? 0.92 : activeLink ? (bothBridges ? 0.55 : denseCluster ? 0.2 : 0.42) : denseCluster ? 0.14 : 0.26}
											strokeWidth={isWakeActive ? 3 : isPairSelected ? 2.2 : bothBridges ? 1.6 : denseCluster ? 1 : 1.35}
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

						// If a cluster has NO bridges yet, connect its devices to the cluster anchor so they stay grouped
						if (sn.bridges.length === 0) {
							for (const dev of sn.devices) {
								const isHover = hoveredId === dev.device.id || activeSelectedDevice?.device.id === dev.device.id;
								links.push(
									<line
										key={`site-dev-${sn.clusterId}-${dev.device.id}`}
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
								key={`anchor-${sn.clusterId}-${b.device.id}`}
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

					{/* LAYER 5: Site / Subnet Center Anchor Nodes */}
					{siteNodes.map((sn) => {
						const isSelected = selected?.kind === 'site' && selected.id === sn.clusterId;
						const hasOnline = sn.onlineBridges.length > 0;
						return (
							<g
								key={`site-node-${sn.clusterId}`}
								transform={`translate(${sn.x}, ${sn.y})`}
								onClick={() => {
									if (dragRef.current.moved) return;
									setSelected({ kind: 'site', id: sn.clusterId });
									setRenamingSiteId(null);
								}}
								onMouseEnter={() => setHoveredId(sn.clusterId)}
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
								{sn.isSplitSubnet && sn.subnet ? (
									<>
										<text y={49} textAnchor="middle" fill="var(--accent)" fontSize="9.5" fontWeight="600" fontFamily="ui-monospace, monospace">
											{sn.subnet}
										</text>
										<text y={61} textAnchor="middle" fill="var(--text-muted)" fontSize="9.5">
											{sn.onlineBridges.length > 0 ? t('networks.bridgesOnShort', { count: sn.onlineBridges.length }) : `${sn.devices.length} ${t('common.devices').toLowerCase()}`}
										</text>
									</>
								) : (
									<text y={50} textAnchor="middle" fill="var(--text-muted)" fontSize="10">
										{sn.onlineBridges.length > 0 ? t('networks.bridgesOnShort', { count: sn.onlineBridges.length }) : `${sn.devices.length} ${t('common.devices').toLowerCase()}`}
									</text>
								)}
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
								onClick={() => {
									if (dragRef.current.moved) return;
									setSelected({ kind: 'device', id: node.device.id });
								}}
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
			</Card>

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
						<Card className="space-y-4">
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
											<Button size="sm" onClick={() => handleTriggerWake(activeSelectedDevice)}>
												<Zap className="h-3.5 w-3.5" />
												<span>{t('devices.wakeSend')}</span>
											</Button>
										) : null
									) : (
										<>
											{host && onSshDevice && (supportsComputerActions(d) || d.deviceType === 'router') && (
												<Button size="sm" variant="secondary" onClick={() => onSshDevice(d, host)}>
													<Terminal className="h-3.5 w-3.5" />
													<span>SSH</span>
												</Button>
											)}
											{host && onVscodeDevice && supportsComputerActions(d) && (
												<Button size="sm" variant="secondary" onClick={() => onVscodeDevice(d, host)}>
													<Code2 className="h-3.5 w-3.5" />
													<span>Code</span>
												</Button>
											)}
											{(host || d.rdpHost) && onRdpDevice && supportsComputerActions(d) && (
												<Button size="sm" variant="secondary" onClick={() => onRdpDevice(d, d.rdpHost || host || '')}>
													{d.rdpHost && d.rdpMode === 'cloudflare' ? <Cloud className="h-3.5 w-3.5 text-(--accent)" /> : <Monitor className="h-3.5 w-3.5" />}
													<span>RDP</span>
												</Button>
											)}
											{supportsComputerActions(d) && onConfigureRdpDevice && (
												<Button size="sm" variant="secondary" ghost onClick={() => onConfigureRdpDevice(d)}>
													<Monitor className="h-3.5 w-3.5" />
													<span>{t('rdp.configureBtn')}</span>
												</Button>
											)}
											{supportsComputerActions(d) && (host || isThisPc) && onOpenExplorer && (
												<Button size="sm" variant="secondary" onClick={() => onOpenExplorer(d)}>
													<FolderOpen className="h-3.5 w-3.5" />
													<span>Explorer</span>
												</Button>
											)}
											{d.kind === 'managed' && d.capabilities.remoteUpdate && onUpdateDevice && (
												<Button size="sm" variant="secondary" onClick={() => onUpdateDevice(d)}>
													<Download className="h-3.5 w-3.5 text-(--accent)" />
													<span>Update</span>
												</Button>
											)}
											{d.kind === 'managed' && onPowerDevice && (
												<>
													<Button
														size="icon-sm"
														variant="secondary"
														disabled={!d.powerPolicy.allowSleep}
														title={d.powerPolicy.allowSleep ? t('devices.sleep') : `${t('devices.sleep')} (locked)`}
														onClick={() => onPowerDevice(d, 'sleep')}
													>
														{d.powerPolicy.allowSleep ? <Moon className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
													</Button>
													<Button
														size="icon-sm"
														variant="secondary"
														disabled={!d.powerPolicy.allowRestart}
														title={d.powerPolicy.allowRestart ? t('devices.restart') : `${t('devices.restart')} (locked)`}
														onClick={() => onPowerDevice(d, 'restart')}
													>
														{d.powerPolicy.allowRestart ? <RotateCw className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
													</Button>
													<Button
														size="icon-sm"
														variant="danger"
														disabled={!d.powerPolicy.allowShutdown}
														title={d.powerPolicy.allowShutdown ? t('devices.shutdown') : `${t('devices.shutdown')} (locked)`}
														onClick={() => onPowerDevice(d, 'shutdown')}
													>
														{d.powerPolicy.allowShutdown ? <Power className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
													</Button>
												</>
											)}
										</>
									)}
									<Button size="sm" variant="secondary" onClick={() => onViewSiteDevices(activeSelectedDevice.siteId)}>
										{t('networks.openInDevices')}
									</Button>
									<Button size="icon-sm" variant="secondary" onClick={() => setSelected(null)} aria-label={t('common.close')}>
										<X className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>

							{/* Full Detail Grid */}
							<div className="grid gap-3 md:grid-cols-3">
								{/* 1. Network & Identity */}
								<div className="space-y-2 rounded-2xl border border-(--border)/10 bg-(--background)/45 p-3.5 text-xs">
									<div className="text-[10px] font-bold tracking-wider uppercase text-(--text-muted)">Network &amp; Identity</div>
									<div className="divide-y divide-(--border)/10">
										<div className="flex items-center justify-between gap-2 py-1.5">
											<span className="shrink-0 text-(--text-muted)">Site</span>
											{onMoveDeviceSite && sites.length > 1 ? (
												<Selector
													size="sm"
													disabled={movingDeviceId === d.id}
													value={d.siteId}
													options={sites.map((s) => ({ value: s.id, label: s.name }))}
													onChange={(nextSiteId) => {
														if (!nextSiteId || nextSiteId === d.siteId) return;
														setMovingDeviceId(d.id);
														Promise.resolve(onMoveDeviceSite(d, nextSiteId)).finally(() => setMovingDeviceId(null));
													}}
													className="min-w-[140px]"
												/>
											) : activeSelectedDevice.isRoaming || !activeSelectedSite ? (
												<span className="font-semibold text-sky-400">Roaming</span>
											) : (
												<button
													type="button"
													onClick={() => setSelected({ kind: 'site', id: activeSelectedSite.clusterId })}
													className="cursor-pointer font-semibold text-(--accent) hover:underline"
												>
													{activeSelectedSite.site.name}
													{activeSelectedSite.isSplitSubnet && activeSelectedSite.subnet ? ` (${activeSelectedSite.subnet})` : ''}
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
						</Card>
					);
				})()
			) : activeSelectedSite ? (
				<Card className="space-y-4">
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
										<Input size="sm" value={renameInput} onChange={(e) => setRenameInput(e.target.value)} className="w-52" autoFocus required />
										<Button size="sm" type="submit" loading={renamingBusy}>
											<Check className="h-3.5 w-3.5" />
										</Button>
										<Button size="sm" type="button" variant="secondary" onClick={() => setRenamingSiteId(null)}>
											<X className="h-3.5 w-3.5" />
										</Button>
									</form>
								) : (
									<div className="flex flex-wrap items-center gap-2">
										<h3 className="text-base font-bold text-(--text)">{activeSelectedSite.site.name}</h3>
										{activeSelectedSite.isSplitSubnet && activeSelectedSite.subnet && (
											<Badge variant="accent" className="font-mono">
												{activeSelectedSite.subnet}
											</Badge>
										)}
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
									{activeSelectedSite.subnet ? ` • ${activeSelectedSite.subnet}` : activeSelectedSite.site.subnetCidr ? ` • ${activeSelectedSite.site.subnetCidr}` : ''}
									{!activeSelectedSite.isSplitSubnet && activeSelectedSite.site.broadcastIp ? ` • Broadcast ${activeSelectedSite.site.broadcastIp}` : ''}
								</p>
							</div>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							{onLearnCurrentNetwork && (
								<Button size="sm" variant="secondary" onClick={() => void onLearnCurrentNetwork(activeSelectedSite.site.id)}>
									<Wifi className="h-3.5 w-3.5 text-(--accent)" />
									<span>{t('machine.linkNetworkBtn', { site: activeSelectedSite.site.name })}</span>
								</Button>
							)}
							{activeSelectedSite.bridges.length === 0 && onSetupBridge && (
								<Button size="sm" onClick={() => onSetupBridge(activeSelectedSite.site.id)}>
									<Shield className="h-3.5 w-3.5" />
									<span>{t('networks.setThisPcAsBridge')}</span>
								</Button>
							)}
							<Button size="sm" variant="secondary" onClick={() => onScanSite(activeSelectedSite.site.id, activeSelectedSite.isSplitSubnet ? activeSelectedSite.subnet : undefined)}>
								<Radar className="h-3.5 w-3.5 text-(--accent)" />
								<span>{t('networks.scanAction')}</span>
							</Button>
							<Button size="sm" variant="secondary" onClick={() => onViewSiteDevices(activeSelectedSite.site.id)}>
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
								>
									<Trash2 className="h-3.5 w-3.5" />
									<span>{t('common.delete')}</span>
								</Button>
							)}
							<Button size="icon-sm" variant="secondary" onClick={() => setSelected(null)} aria-label={t('common.close')}>
								<X className="h-3.5 w-3.5" />
							</Button>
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
									onClick={() => {
									if (dragRef.current.moved) return;
									setSelected({ kind: 'device', id: node.device.id });
								}}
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
				</Card>
			) : selected?.kind === 'hub' ? (
				<Card className="flex flex-wrap items-center justify-between gap-4">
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
						<Button size="sm" variant="secondary" onClick={onAddSite}>
							{t('networks.newNetwork')}
						</Button>
						{!isCloudConnected && onOpenCloudSync && (
							<Button size="sm" onClick={onOpenCloudSync}>
								{t('networks.connectCloud')}
							</Button>
						)}
					</div>
				</Card>
			) : (
				<Card size="sm" className="flex flex-wrap items-center justify-between gap-3 text-xs text-(--text-muted)">
					<div className="flex items-center gap-2">
						{isCloudConnected ? <Wifi className="h-3.5 w-3.5 text-[var(--accent-green)]" /> : <CloudOff className="h-3.5 w-3.5 text-(--accent)" />}
						<span>{t('networks.meshHint')}</span>
					</div>
					{sites[0] && totalOnlineBridges === 0 && onSetupBridge && (
						<Button size="sm" variant="secondary" onClick={() => onSetupBridge(sites[0].id)}>
							{t('networks.setThisPcAsBridgeLong')}
						</Button>
					)}
				</Card>
			)}
		</div>
	);
}
