/** @format */

'use client';

import React, { useMemo, useState } from 'react';
import { Cloud, CloudOff, Monitor, Network, Radar, Server, Shield, Wifi, Zap } from 'lucide-react';
import type { Device, NetworkSite, PulseTranslator } from '@xernerx/pulse-shared';
import { Badge, Button } from './primitives';

interface MeshPoint {
	x: number;
	y: number;
}

interface MeshDeviceNode {
	device: Device;
	x: number;
	y: number;
	isBridge: boolean;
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
	localMac?: string;
	thisDeviceId?: string;
	thisPcWolBridge?: boolean;
	onWakeDevice: (device: Device) => void;
	onScanSite: (siteId: string) => void;
	onViewSiteDevices: (siteId: string) => void;
	onSetupBridge?: (siteId: string) => void;
	onAddSite: () => void;
	onOpenCloudSync?: () => void;
	t: PulseTranslator;
}

export function NetworkMesh({
	sites,
	devices,
	isCloudConnected,
	relayLive,
	cloudUsername,
	localMac,
	thisDeviceId,
	thisPcWolBridge,
	onWakeDevice,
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

	const { hub, siteNodes, allDeviceNodes } = useMemo(() => {
		const normalizedLocalMac = localMac?.toUpperCase();
		const singleSite = sites.length === 1;
		const hubPos: MeshPoint = singleSite ? { x: 230, y: 270 } : { x: 500, y: 270 };

		const computedSites: MeshSiteNode[] = sites.map((site, idx) => {
			let sx = 635;
			let sy = 270;
			let baseAngle = 0;

			if (!singleSite) {
				const angle = (idx / Math.max(sites.length, 1)) * Math.PI * 2 - Math.PI / 2;
				baseAngle = angle;
				const rx = sites.length === 2 ? 275 : 295;
				const ry = sites.length === 2 ? 40 : 155;
				sx = hubPos.x + Math.cos(angle) * rx;
				sy = hubPos.y + Math.sin(angle) * ry;
			}

			const siteDevicesRaw = devices.filter((d) => d.siteId === site.id);
			const bridgesRaw = siteDevicesRaw.filter((d) => d.capabilities.wolBridge || d.kind === 'managed');
			const targetsRaw = siteDevicesRaw.filter((d) => !(d.capabilities.wolBridge || d.kind === 'managed'));

			const makeNode = (d: Device, x: number, y: number, isBridge: boolean): MeshDeviceNode => {
				const isThisPc = Boolean(normalizedLocalMac && d.macAddress.toUpperCase() === normalizedLocalMac) || Boolean(thisDeviceId && d.id === thisDeviceId);
				const isOnline = d.online || (isThisPc && (Boolean(thisPcWolBridge) || !isCloudConnected));
				return { device: d, x, y, isBridge, isOnline, isThisPc, siteId: site.id };
			};

			// Position bridges slightly toward the hub so they visually act as the site's gateway
			const dirToHub = Math.atan2(hubPos.y - sy, hubPos.x - sx);
			const bridgeNodes: MeshDeviceNode[] = bridgesRaw.map((d, bIdx) => {
				const spread = bridgesRaw.length === 1 ? 0 : (bIdx - (bridgesRaw.length - 1) / 2) * 0.55;
				const r = singleSite ? 115 : 78;
				const a = dirToHub + spread;
				return makeNode(d, sx + Math.cos(a) * r, sy + Math.sin(a) * r, true);
			});

			// Position regular devices fanning outward away from the hub
			const outwardAngle = singleSite ? 0 : baseAngle;
			const maxShown = Math.min(targetsRaw.length, 10);
			const targetNodes: MeshDeviceNode[] = targetsRaw.slice(0, maxShown).map((d, tIdx) => {
				const span = singleSite ? Math.PI * 1.15 : Math.PI * 0.85;
				const step = maxShown === 1 ? 0 : (tIdx / (maxShown - 1) - 0.5) * span;
				const a = outwardAngle + step;
				const r = singleSite ? 155 + (tIdx % 2) * 34 : 96 + (tIdx % 2) * 24;
				const nx = Math.max(55, Math.min(945, sx + Math.cos(a) * r));
				const ny = Math.max(55, Math.min(485, sy + Math.sin(a) * r));
				return makeNode(d, nx, ny, false);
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

		const flatDevices = computedSites.flatMap((s) => s.devices);
		return { hub: hubPos, siteNodes: computedSites, allDeviceNodes: flatDevices };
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

	const totalOnlineBridges = siteNodes.reduce((acc, s) => acc + s.onlineBridges.length, 0);

	return (
		<div className="space-y-4">
			{/* Mesh Canvas */}
			<div className="relative overflow-hidden rounded-3xl border border-(--border)/10 bg-(--background)/45 backdrop-blur-md">
				{/* Subtle top-left legend & top-right add button */}
				<div className="pointer-events-none absolute left-4 top-4 z-10 flex flex-wrap items-center gap-2">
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

				<svg viewBox="0 0 1000 540" className="block h-[470px] w-full select-none sm:h-[520px]">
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
						const haloR = sites.length === 1 ? 195 : 122;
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

					{/* LAYER 3: Peer-to-peer Bridge Mesh Links inside same site */}
					{siteNodes.map((sn) => {
						const links: React.ReactNode[] = [];
						for (let i = 0; i < sn.bridges.length; i++) {
							for (let j = i + 1; j < sn.bridges.length; j++) {
								const a = sn.bridges[i]!;
								const b = sn.bridges[j]!;
								links.push(
									<line
										key={`peer-${a.device.id}-${b.device.id}`}
										x1={a.x}
										y1={a.y}
										x2={b.x}
										y2={b.y}
										stroke="var(--accent)"
										strokeOpacity={a.isOnline && b.isOnline ? 0.5 : 0.2}
										strokeWidth="1.4"
										strokeDasharray="3 4"
									/>
								);
							}
						}
						return links;
					})}

					{/* LAYER 4: Bridges / Site Hub <-> LAN Target Devices */}
					{siteNodes.map((sn) => {
						const targets = sn.devices.filter((d) => !d.isBridge);
						const anchors = sn.bridges.length > 0 ? sn.bridges : [{ x: sn.x, y: sn.y, isOnline: false, device: { id: sn.site.id } }];

						return targets.map((t) =>
							anchors.map((anchor) => {
								const isWakeActive = wakingDeviceId === t.device.id;
								const isHover = hoveredId === t.device.id || activeSelectedDevice?.device.id === t.device.id;
								const activeLink = anchor.isOnline || isWakeActive;
								const dStr = `M ${anchor.x} ${anchor.y} L ${t.x} ${t.y}`;

								return (
									<g key={`link-${anchor.device.id}-${t.device.id}`}>
										<path
											d={dStr}
											fill="none"
											stroke={isWakeActive ? 'var(--accent)' : activeLink ? 'var(--accent)' : 'color-mix(in srgb, var(--border) 24%, transparent)'}
											strokeOpacity={isWakeActive ? 1 : isHover ? 0.85 : activeLink ? 0.42 : 0.35}
											strokeWidth={isWakeActive ? 3 : isHover ? 2 : 1.3}
											strokeDasharray={activeLink ? undefined : '4 4'}
										/>
										{isWakeActive && (
											<circle r="4.5" fill="var(--accent)" filter="url(#meshGlow)">
												<animateMotion dur="0.7s" repeatCount="indefinite" path={dStr} />
											</circle>
										)}
									</g>
								);
							})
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
								onClick={() => setSelected({ kind: 'site', id: sn.site.id })}
								onMouseEnter={() => setHoveredId(sn.site.id)}
								onMouseLeave={() => setHoveredId(null)}
								className="cursor-pointer"
							>
								<circle
									r={22}
									fill="var(--foreground)"
									stroke={isSelected ? 'var(--accent)' : hasOnline ? 'var(--accent-green)' : 'color-mix(in srgb, var(--border) 35%, transparent)'}
									strokeWidth={isSelected ? 2.5 : 1.8}
								/>
								<circle r={5} fill={hasOnline ? 'var(--accent-green)' : 'var(--accent)'} />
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
						const r = node.isBridge ? 18 : 13;

						return (
							<g
								key={`dev-node-${node.device.id}`}
								transform={`translate(${node.x}, ${node.y})`}
								onClick={() => setSelected({ kind: 'device', id: node.device.id })}
								onMouseEnter={() => setHoveredId(node.device.id)}
								onMouseLeave={() => setHoveredId(null)}
								className="cursor-pointer"
							>
								{node.isBridge && node.isOnline && <circle r={30} fill="url(#pulseBridgeGlow)" />}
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
											: node.isBridge
												? node.isOnline
													? 'var(--accent-green)'
													: 'var(--accent-orange)'
												: node.isOnline
													? 'var(--accent-green)'
													: 'color-mix(in srgb, var(--border) 35%, transparent)'
									}
									strokeWidth={node.isBridge ? 2.4 : 1.6}
								/>
								{/* Status core dot */}
								<circle
									r={node.isBridge ? 5 : 3.5}
									fill={isSelected ? '#ffffff' : node.isOnline ? 'var(--accent-green)' : node.isBridge ? 'var(--accent-orange)' : 'var(--text-muted)'}
								/>
								<text y={r + 14} textAnchor="middle" fill="var(--text)" fontSize={node.isBridge ? '11' : '10'} fontWeight={node.isBridge ? '700' : '600'}>
									{node.device.name.length > 16 ? `${node.device.name.slice(0, 15)}…` : node.device.name}
								</text>
								{node.isBridge && (
									<text y={r + 26} textAnchor="middle" fill={node.isOnline ? 'var(--accent-green)' : 'var(--text-muted)'} fontSize="9" fontWeight="700">
										{node.isThisPc ? `BRIDGE • ${t('networks.thisPc').toUpperCase()}` : 'BRIDGE'}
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

			{/* Inspector Card below the Mesh */}
			{activeSelectedDevice ? (
				<div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-(--border)/10 bg-(--foreground)/35 p-4 backdrop-blur-md">
					<div className="flex items-center gap-3">
						<div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							{activeSelectedDevice.device.deviceType === 'server' ? <Server className="h-5 w-5" /> : <Monitor className="h-5 w-5" />}
						</div>
						<div>
							<div className="flex flex-wrap items-center gap-2">
								<span className="text-sm font-bold text-(--text)">{activeSelectedDevice.device.name}</span>
								<Badge variant={activeSelectedDevice.isOnline ? 'green' : 'muted'}>{activeSelectedDevice.isOnline ? t('common.online') : t('common.offline')}</Badge>
								{activeSelectedDevice.isBridge && (
									<Badge variant="accent">
										<Shield className="h-3 w-3" /> WOL-Bridge
									</Badge>
								)}
								{activeSelectedDevice.isThisPc && <Badge variant="muted">{t('networks.thisPc')}</Badge>}
							</div>
							<p className="mt-0.5 font-mono text-xs text-(--text-muted)">
								{activeSelectedDevice.device.lanIp || t('common.noIp')} • {activeSelectedDevice.device.macAddress}
								{activeSelectedDevice.device.telemetry ? ` • CPU ${activeSelectedDevice.device.telemetry.cpuPercent}% • RAM ${activeSelectedDevice.device.telemetry.ramPercent}%` : ''}
							</p>
						</div>
					</div>

					<div className="flex items-center gap-2">
						<Button size="sm" onClick={() => handleTriggerWake(activeSelectedDevice)} className="rounded-xl">
							<Zap className="h-3.5 w-3.5" />
							<span>{t('devices.wakeSend')}</span>
						</Button>
						<Button size="sm" variant="secondary" onClick={() => onViewSiteDevices(activeSelectedDevice.siteId)} className="rounded-xl">
							{t('networks.openInDevices')}
						</Button>
					</div>
				</div>
			) : activeSelectedSite ? (
				<div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-(--border)/10 bg-(--foreground)/35 p-4 backdrop-blur-md">
					<div className="flex items-center gap-3">
						<div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<Network className="h-5 w-5" />
						</div>
						<div>
							<div className="flex flex-wrap items-center gap-2">
								<span className="text-sm font-bold text-(--text)">{activeSelectedSite.site.name}</span>
								<Badge variant={activeSelectedSite.onlineBridges.length > 0 ? 'green' : 'orange'}>
									{activeSelectedSite.onlineBridges.length > 0
										? activeSelectedSite.onlineBridges.length === 1
											? t('networks.bridgeOnlineSingle')
											: t('networks.bridgeOnlinePlural', { count: activeSelectedSite.onlineBridges.length })
										: t('networks.noActiveBridge')}
								</Badge>
							</div>
							<p className="mt-0.5 text-xs text-(--text-muted)">
								{t('networks.devicesInNetwork', { count: activeSelectedSite.devices.length })}
								{activeSelectedSite.site.subnetCidr ? ` • ${activeSelectedSite.site.subnetCidr}` : ''}
							</p>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-2">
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
