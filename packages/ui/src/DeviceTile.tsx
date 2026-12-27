/** @format */

'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
	Activity,
	Bell,
	BellRing,
	Camera,
	Check,
	Cloud,
	Code2,
	Copy,
	Cpu,
	Download,
	ExternalLink,
	Flame,
	Gamepad2,
	Globe,
	HardDrive,
	Info,
	Laptop,
	Loader2,
	Lock,
	Monitor,
	Moon,
	Power,
	Printer,
	RotateCw,
	Router,
	Server,
	Shield,
	SlidersHorizontal,
	Smartphone,
	Speaker,
	Tablet,
	Terminal,
	Trash2,
	Tv,
	Wind,
	X,
	Zap,
} from 'lucide-react';
import {
	isDeviceOnSameLan,
	isPrivateLanIp,
	resolveRdpTarget,
	resolveReachableHost,
	supportsComputerActions,
	supportsWakeOnLan,
	type Device,
	type PowerAction,
	type PulseTranslator,
	type ResolvedRdpTarget,
} from '@xernerx/pulse-shared';

export interface DeviceTileProps {
	device: Device;
	siteName: string;
	osLabel: string;
	deviceTypeLabel: string;
	wakeLabel: string;
	showPowerControls?: boolean;
	pingMs?: number;
	isPinging?: boolean;
	pendingActionLabel?: string;
	showSsh?: boolean;
	showVscode?: boolean;
	showRdp?: boolean;
	viewerSiteId?: string | null;
	viewerRoaming?: boolean;
	viewerLanIp?: string | null;
	onWake: () => void;
	onPing?: () => void;
	onPower?: (action: PowerAction) => void;
	onSsh?: (host: string) => void;
	onVscode?: (host: string) => void;
	onRdp?: (host: string, resolved?: ResolvedRdpTarget) => void;
	onConfigureRdp?: () => void;
	onOpenUrl?: (url: string) => void;
	onToggleNotify?: () => void;
	onUpdate?: () => void;
	isUpdating?: boolean;
	onDelete: () => void;
	t: PulseTranslator;
}

function getFallbackBackdrop(device: Device): string {
	if (device.deviceType === 'console' || device.os === 'playstation') {
		return 'radial-gradient(circle at 20% 20%, rgba(37, 99, 235, 0.48), transparent 58%), radial-gradient(circle at 85% 80%, rgba(99, 102, 241, 0.34), transparent 58%), linear-gradient(135deg, #090d1f 0%, #0f172a 100%)';
	}
	if (device.deviceType === 'server') {
		return 'radial-gradient(circle at 20% 20%, rgba(249, 115, 22, 0.35), transparent 60%), radial-gradient(circle at 85% 80%, rgba(139, 124, 246, 0.25), transparent 55%), linear-gradient(135deg, #16121f 0%, #1c1412 100%)';
	}
	if (device.deviceType === 'nas') {
		return 'radial-gradient(circle at 20% 25%, rgba(16, 185, 129, 0.32), transparent 60%), radial-gradient(circle at 85% 80%, rgba(56, 189, 248, 0.22), transparent 55%), linear-gradient(135deg, #0d1917 0%, #101520 100%)';
	}
	if (device.deviceType === 'router') {
		return 'radial-gradient(circle at 20% 20%, rgba(14, 165, 233, 0.38), transparent 58%), radial-gradient(circle at 85% 80%, rgba(16, 185, 129, 0.26), transparent 58%), linear-gradient(135deg, #091622 0%, #0b191d 100%)';
	}
	if (device.deviceType === 'tv') {
		return 'radial-gradient(circle at 22% 20%, rgba(236, 72, 153, 0.34), transparent 58%), radial-gradient(circle at 82% 80%, rgba(139, 124, 246, 0.32), transparent 58%), linear-gradient(135deg, #190e1d 0%, #121024 100%)';
	}
	if (device.deviceType === 'iot') {
		return 'radial-gradient(circle at 20% 20%, rgba(245, 158, 11, 0.32), transparent 58%), radial-gradient(circle at 85% 80%, rgba(16, 185, 129, 0.26), transparent 58%), linear-gradient(135deg, #19150d 0%, #0f1916 100%)';
	}
	if (device.deviceType === 'phone' || device.deviceType === 'tablet') {
		return 'radial-gradient(circle at 20% 20%, rgba(56, 189, 248, 0.34), transparent 58%), radial-gradient(circle at 85% 80%, rgba(168, 85, 247, 0.28), transparent 58%), linear-gradient(135deg, #0d1522 0%, #161124 100%)';
	}
	if (device.deviceType === 'camera') {
		return 'radial-gradient(circle at 20% 20%, rgba(239, 68, 68, 0.32), transparent 58%), radial-gradient(circle at 85% 80%, rgba(99, 102, 241, 0.24), transparent 58%), linear-gradient(135deg, #1c1012 0%, #111320 100%)';
	}
	if (device.deviceType === 'printer' || device.deviceType === 'audio') {
		return 'radial-gradient(circle at 20% 20%, rgba(20, 184, 166, 0.32), transparent 58%), radial-gradient(circle at 85% 80%, rgba(139, 124, 246, 0.24), transparent 58%), linear-gradient(135deg, #0d1a19 0%, #131122 100%)';
	}
	if (device.os === 'windows') {
		return 'radial-gradient(circle at 18% 20%, rgba(139, 124, 246, 0.42), transparent 58%), radial-gradient(circle at 85% 75%, rgba(59, 130, 246, 0.32), transparent 58%), linear-gradient(135deg, #121024 0%, #0f172a 100%)';
	}
	if (device.os === 'macos') {
		return 'radial-gradient(circle at 22% 20%, rgba(168, 85, 247, 0.38), transparent 58%), radial-gradient(circle at 80% 80%, rgba(236, 72, 153, 0.24), transparent 55%), linear-gradient(135deg, #191224 0%, #14121d 100%)';
	}
	return 'radial-gradient(circle at 22% 20%, rgba(139, 124, 246, 0.3), transparent 60%), radial-gradient(circle at 85% 80%, rgba(148, 163, 184, 0.16), transparent 55%), linear-gradient(135deg, #13131b 0%, #0d0e14 100%)';
}

export function DeviceTypeIcon({ type, className = 'h-4 w-4' }: { type: Device['deviceType']; className?: string }) {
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

function OsIcon({ os, className = 'h-3.5 w-3.5' }: { os: Device['os']; className?: string }) {
	if (os === 'playstation') {
		return <Gamepad2 className={className} />;
	}
	if (os === 'windows') {
		return (
			<svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
				<path d="M1 2.5L7.3 1.6V7.5H1V2.5ZM8.3 1.45L15 0.5V7.5H8.3V1.45ZM1 8.5H7.3V14.4L1 13.5V8.5ZM8.3 8.5H15V15.5L8.3 14.55V8.5Z" />
			</svg>
		);
	}
	if (os === 'macos') {
		return (
			<svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
				<path d="M11.6 8.4c0-1.6 1.3-2.4 1.4-2.4-.8-1.1-2-1.3-2.4-1.3-1-.1-2 .6-2.5.6-.5 0-1.3-.6-2.2-.6-1.1 0-2.2.7-2.8 1.7-1.2 2-.3 5 .8 6.6.6.8 1.2 1.7 2.1 1.6.8 0 1.2-.5 2.2-.5s1.3.5 2.2.5c.9 0 1.5-.8 2-1.6.7-.9.9-1.8.9-1.9 0 0-1.7-.7-1.7-2.7zM9.9 3.6c.5-.6.8-1.4.7-2.2-.7 0-1.6.5-2.1 1.1-.4.5-.8 1.3-.7 2.1.8.1 1.6-.4 2.1-1z" />
			</svg>
		);
	}
	if (os === 'linux') {
		return <Terminal className={className} />;
	}
	return <Cpu className={className} />;
}

function HoverIconChip({ label, align = 'right', children }: { label: string; align?: 'left' | 'right'; children: React.ReactNode }) {
	return (
		<span
			title={label}
			className="group/tip relative inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white/85 backdrop-blur-md transition hover:border-white/35 hover:text-white"
		>
			{children}
			<span
				className={`pointer-events-none absolute bottom-full z-30 mb-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-zinc-950/95 px-2 py-1 text-[10px] font-semibold text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100 ${
					align === 'left' ? 'left-0' : 'right-0'
				}`}
			>
				{label}
			</span>
		</span>
	);
}

export function DeviceTile({
	device,
	siteName,
	osLabel,
	deviceTypeLabel,
	wakeLabel,
	showPowerControls = false,
	pingMs,
	isPinging = false,
	pendingActionLabel,
	showSsh = false,
	showVscode = false,
	showRdp = false,
	viewerSiteId,
	viewerRoaming,
	viewerLanIp,
	onWake,
	onPing,
	onPower,
	onSsh,
	onVscode,
	onRdp,
	onConfigureRdp,
	onOpenUrl,
	onToggleNotify,
	onUpdate,
	isUpdating = false,
	onDelete,
	t,
}: DeviceTileProps) {
	const [infoOpen, setInfoOpen] = useState(false);
	const [copiedKey, setCopiedKey] = useState<string | null>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
		};
	}, []);

	const copyValue = (key: string, value?: string | null) => {
		const text = value?.trim();
		if (!text) return;
		const markCopied = () => {
			setCopiedKey(key);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				setCopiedKey((prev) => (prev === key ? null : prev));
			}, 1600);
		};
		if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
			void navigator.clipboard
				.writeText(text)
				.then(markCopied)
				.catch(() => {
					try {
						const ta = document.createElement('textarea');
						ta.value = text;
						ta.style.position = 'fixed';
						ta.style.opacity = '0';
						document.body.appendChild(ta);
						ta.select();
						document.execCommand('copy');
						document.body.removeChild(ta);
						markCopied();
					} catch {
						// ignore
					}
				});
		}
	};
	const host = device.tailscaleIp || device.lanIp;
	const viewerContext = { viewerSiteId, viewerRoaming, viewerLanIp };
	const onSameLan = isDeviceOnSameLan(device, viewerContext);
	const reachableHost = resolveReachableHost(device, viewerContext);
	const rdpTarget = resolveRdpTarget(device, viewerContext);
	const rdpReachable = Boolean(rdpTarget && (rdpTarget.viaRemote || onSameLan || !isPrivateLanIp(rdpTarget.host)));
	const hasWallpaper = Boolean(device.wallpaperDataUrl);
	const osFullLabel = device.osVersion || osLabel;
	const isConsole = device.deviceType === 'console' || Boolean(device.consolePlatform);
	const isPs3 = device.consolePlatform === 'ps3';
	const canWake = supportsWakeOnLan(device);
	const isComputer = supportsComputerActions(device);
	const isStandby = device.telemetry?.consoleState === 'standby';
	const nowPlaying = device.telemetry?.nowPlaying;
	const hasPs3Temps = typeof device.telemetry?.cpuTempC === 'number' || typeof device.telemetry?.gpuTempC === 'number';

	const enabledShortcuts: Array<{ key: string; label: string; title?: string; icon: React.ReactNode; onClick: () => void }> = [];
	if (device.online) {
		if (reachableHost && showSsh && onSsh && (isComputer || device.deviceType === 'router')) {
			enabledShortcuts.push({
				key: 'ssh',
				label: 'SSH',
				icon: <Terminal className="h-3.5 w-3.5" />,
				onClick: () => onSsh(reachableHost),
			});
		}
		if (reachableHost && showVscode && onVscode && isComputer) {
			enabledShortcuts.push({
				key: 'vscode',
				label: 'Code',
				icon: <Code2 className="h-3.5 w-3.5" />,
				onClick: () => onVscode(reachableHost),
			});
		}
		if (rdpTarget && rdpReachable && showRdp && onRdp && isComputer) {
			const rdpTitle =
				rdpTarget.mode === 'cloudflare'
					? `RDP • Cloudflare (${rdpTarget.host})`
					: rdpTarget.viaRemote
						? `RDP • Remote (${rdpTarget.host}:${rdpTarget.port})`
						: `RDP • LAN (${rdpTarget.host}:${rdpTarget.port})`;
			enabledShortcuts.push({
				key: 'rdp',
				label: 'RDP',
				title: rdpTitle,
				icon: rdpTarget.mode === 'cloudflare' ? <Cloud className="h-3.5 w-3.5 text-(--accent)" /> : <Monitor className="h-3.5 w-3.5" />,
				onClick: () => onRdp(rdpTarget.host, rdpTarget),
			});
		}
		if (reachableHost && onOpenUrl && ['router', 'nas', 'printer', 'iot', 'camera'].includes(device.deviceType)) {
			const webUrl = `http://${reachableHost}`;
			enabledShortcuts.push({
				key: 'web',
				label: 'Web',
				title: `${t('scanner.openInBrowser')} (${webUrl})`,
				icon: <ExternalLink className="h-3.5 w-3.5" />,
				onClick: () => onOpenUrl(webUrl),
			});
		}
	}

	const ramUsedGb = device.telemetry ? (device.telemetry.ramUsedMb / 1024).toFixed(1) : null;
	const ramTotalGb = device.telemetry ? (device.telemetry.ramTotalMb / 1024).toFixed(0) : null;
	const canShowPower = device.online && showPowerControls && Boolean(onPower);

	return (
		<div
			className={`group flex flex-col overflow-hidden rounded-3xl border bg-(--foreground)/35 backdrop-blur-md transition-all ${
				device.online ? 'border-(--accent)/35 shadow-[0_0_24px_-12px_var(--accent)]' : 'border-(--border)/12 hover:border-(--border)/25'
			}`}
		>
			{/* Hero Wallpaper Banner + Frosted Info Overlay */}
			<div className="relative h-40 w-full overflow-hidden bg-zinc-950">
				{hasWallpaper ? (
					<img src={device.wallpaperDataUrl} alt={device.name} className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" loading="lazy" />
				) : (
					<div className="relative h-full w-full" style={{ background: getFallbackBackdrop(device) }}>
						<div className="pointer-events-none absolute -right-4 -bottom-4 text-white/[0.06]">
							<DeviceTypeIcon type={device.deviceType} className="h-32 w-32" />
						</div>
					</div>
				)}

				{/* Scrim so text & floating pills remain legible over any wallpaper */}
				<div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/35" />

				{/* Floating Top Bar: Status Pill (Left) + Info & Delete (Right) */}
				<div className="absolute inset-x-3 top-3 z-20 flex items-center justify-between gap-2">
					<div className="flex min-w-0 items-center gap-1.5">
						{pendingActionLabel ? (
							<span className="inline-flex items-center gap-1.5 rounded-full border border-(--accent)/55 bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
								<Loader2 className="h-3 w-3 animate-spin text-(--accent)" />
								<span>{pendingActionLabel}</span>
							</span>
						) : (
							<span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
								<span
									className={`h-2 w-2 rounded-full ${
										device.online
											? 'bg-[var(--accent-green)] shadow-[0_0_8px_var(--accent-green)]'
											: isStandby
												? 'bg-[var(--accent-orange)] shadow-[0_0_8px_var(--accent-orange)]'
												: 'bg-zinc-500'
									}`}
								/>
								<span>{device.online ? t('common.online') : isStandby ? 'Rest Mode' : t('common.offline')}</span>
								{typeof pingMs === 'number' && device.online && <span className="font-mono text-[10px] text-emerald-300">{pingMs} ms</span>}
							</span>
						)}

						{nowPlaying && device.online && (
							<span
								title={nowPlaying}
								className="hidden max-w-[140px] items-center gap-1 truncate rounded-full border border-blue-400/30 bg-blue-500/20 px-2 py-0.5 text-[10px] font-bold text-blue-200 backdrop-blur-md sm:inline-flex"
							>
								<Gamepad2 className="h-3 w-3 shrink-0" />
								<span className="truncate">{nowPlaying}</span>
							</span>
						)}

						{device.roaming ? (
							<span
								title="Roaming"
								className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-200 backdrop-blur-md"
							>
								Roaming
							</span>
						) : device.capabilities.wolBridge ? (
							<span
								title={t('devices.bridge')}
								className="group/bridge relative inline-flex h-6 w-6 items-center justify-center rounded-full border border-emerald-400/30 bg-emerald-500/20 text-emerald-200 backdrop-blur-md"
							>
								<Shield className="h-3 w-3" />
								<span className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-zinc-950/95 px-2 py-1 text-[10px] font-semibold text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/bridge:opacity-100">
									{t('devices.bridge')}
								</span>
							</span>
						) : null}
					</div>

					<div className="flex items-center gap-1.5">
						{device.appVersion && (
							<span
								title={`Xernerx Pulse v${device.appVersion}`}
								className="inline-flex h-6 items-center rounded-full border border-white/15 bg-black/55 px-2 font-mono text-[10px] font-semibold text-white/80 backdrop-blur-md"
							>
								v{device.appVersion}
							</span>
						)}
						{onToggleNotify && (
							<button
								type="button"
								title={device.notifyOnStatusChange ? t('devices.notifyDisable') : t('devices.notifyEnable')}
								aria-label={device.notifyOnStatusChange ? t('devices.notifyDisable') : t('devices.notifyEnable')}
								aria-pressed={Boolean(device.notifyOnStatusChange)}
								onClick={onToggleNotify}
								className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition ${
									device.notifyOnStatusChange
										? 'border-(--accent) bg-(--accent) text-(--accent-contrast)'
										: 'border-white/15 bg-black/55 text-white/80 hover:border-(--accent)/60 hover:bg-(--accent)/30 hover:text-white'
								}`}
							>
								{device.notifyOnStatusChange ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
							</button>
						)}

						<button
							type="button"
							title={t('devices.infoToggle')}
							aria-label={t('devices.infoToggle')}
							aria-pressed={infoOpen}
							onClick={() => setInfoOpen((prev) => !prev)}
							className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition ${
								infoOpen
									? 'border-(--accent) bg-(--accent) text-(--accent-contrast)'
									: 'border-white/15 bg-black/55 text-white/85 hover:border-(--accent)/60 hover:bg-(--accent)/30 hover:text-white'
							}`}
						>
							{infoOpen ? <X className="h-3.5 w-3.5" /> : <Info className="h-3.5 w-3.5" />}
						</button>

						<button
							type="button"
							title={t('common.delete')}
							aria-label={t('common.delete')}
							onClick={onDelete}
							className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/75 backdrop-blur-md transition hover:border-red-400/50 hover:bg-red-500/30 hover:text-red-200"
						>
							<Trash2 className="h-3.5 w-3.5" />
						</button>
					</div>
				</div>

				{/* Bottom Identity Overlay (Name + Globe & OS Hover Icon Chips) */}
				{!infoOpen && (
					<div className="absolute inset-x-3 bottom-2.5 z-10 flex items-center justify-between gap-2">
						<div className="flex min-w-0 items-center gap-2">
							<div
								title={deviceTypeLabel}
								className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border backdrop-blur-md ${
									device.online ? 'border-white/20 bg-white/12 text-white' : 'border-white/12 bg-black/50 text-white/75'
								}`}
							>
								<DeviceTypeIcon type={device.deviceType} className="h-4 w-4" />
							</div>
							<h3 className="truncate text-sm font-bold text-white drop-shadow-sm">{device.name}</h3>
						</div>

						<div className="flex shrink-0 items-center gap-1.5">
							<HoverIconChip label={device.roaming ? 'Roaming' : siteName}>
								<Globe className="h-3.5 w-3.5" />
							</HoverIconChip>
							<HoverIconChip label={osFullLabel}>
								<OsIcon os={device.os} className="h-3 w-3" />
							</HoverIconChip>
						</div>
					</div>
				)}

				{/* Frosted Glass Info Overlay (`i` button): IP, MAC, Ping, CPU, RAM */}
				{infoOpen && (
					<div className="absolute inset-0 z-10 flex flex-col justify-between bg-black/84 px-3.5 pt-11 pb-2.5 text-white backdrop-blur-xl">
						<div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
							<div className="min-w-0">
								<div className="text-[9px] font-bold tracking-wider uppercase text-white/50">{t('devices.infoIp')}</div>
								{device.lanIp ? (
									<button
										type="button"
										onClick={() => copyValue('ip', device.lanIp)}
										title={copiedKey === 'ip' ? 'Copied!' : `Copy ${device.lanIp}`}
										className="group/copy inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 text-left transition hover:text-(--accent)"
									>
										<span className="truncate font-mono text-xs font-semibold text-white group-hover/copy:text-(--accent)">{device.lanIp}</span>
										{copiedKey === 'ip' ? (
											<Check className="h-3 w-3 shrink-0 text-emerald-400" />
										) : (
											<Copy className="h-3 w-3 shrink-0 text-white/45 transition group-hover/copy:text-(--accent)" />
										)}
									</button>
								) : (
									<div className="truncate font-mono text-xs font-semibold text-white">-</div>
								)}
								{device.tailscaleIp && (
									<button
										type="button"
										onClick={() => copyValue('ts', device.tailscaleIp)}
										title={copiedKey === 'ts' ? 'Copied!' : `Copy ${device.tailscaleIp}`}
										className="group/copy flex max-w-full cursor-pointer items-center gap-1 text-left transition"
									>
										<span className="truncate font-mono text-[10px] text-purple-300 group-hover/copy:text-purple-200">TS {device.tailscaleIp}</span>
										{copiedKey === 'ts' ? (
											<Check className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
										) : (
											<Copy className="h-2.5 w-2.5 shrink-0 text-purple-300/60 transition group-hover/copy:text-purple-200" />
										)}
									</button>
								)}
							</div>

							<div className="min-w-0">
								<div className="text-[9px] font-bold tracking-wider uppercase text-white/50">{t('devices.infoMac')}</div>
								{device.macAddress ? (
									<button
										type="button"
										onClick={() => copyValue('mac', device.macAddress)}
										title={copiedKey === 'mac' ? 'Copied!' : `Copy ${device.macAddress}`}
										className="group/copy inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 text-left transition hover:text-(--accent)"
									>
										<span className="truncate font-mono text-xs text-white/90 group-hover/copy:text-(--accent)">{device.macAddress}</span>
										{copiedKey === 'mac' ? (
											<Check className="h-3 w-3 shrink-0 text-emerald-400" />
										) : (
											<Copy className="h-3 w-3 shrink-0 text-white/45 transition group-hover/copy:text-(--accent)" />
										)}
									</button>
								) : (
									<div className="truncate font-mono text-xs text-white/90">-</div>
								)}
								<div className="truncate text-[10px] text-white/55">
									{siteName} • {osFullLabel}
									{device.appVersion ? ` • Pulse v${device.appVersion}` : ''}
								</div>
							</div>
						</div>

						<div className="space-y-1.5">
							{hasPs3Temps && device.telemetry ? (
								<div className="space-y-1.5">
									<div className="grid grid-cols-3 gap-2 text-[10px]">
										<div className="rounded-lg border border-white/10 bg-white/5 px-2 py-1">
											<div className="flex items-center gap-1 font-bold uppercase text-white/50">
												<Flame className="h-2.5 w-2.5 text-orange-400" /> CELL
											</div>
											<div className="font-mono text-xs font-bold text-white">{device.telemetry.cpuTempC ?? '-'}°C</div>
										</div>
										<div className="rounded-lg border border-white/10 bg-white/5 px-2 py-1">
											<div className="flex items-center gap-1 font-bold uppercase text-white/50">
												<Flame className="h-2.5 w-2.5 text-amber-400" /> RSX
											</div>
											<div className="font-mono text-xs font-bold text-white">{device.telemetry.gpuTempC ?? '-'}°C</div>
										</div>
										<div className="rounded-lg border border-white/10 bg-white/5 px-2 py-1">
											<div className="flex items-center gap-1 font-bold uppercase text-white/50">
												<Wind className="h-2.5 w-2.5 text-sky-400" /> Fan
											</div>
											<div className="font-mono text-xs font-bold text-white">{device.telemetry.fanPercent ?? '-'}%</div>
										</div>
									</div>
									{typeof device.telemetry.storagePercent === 'number' && (
										<div>
											<div className="mb-0.5 flex justify-between text-[10px]">
												<span className="font-bold uppercase text-white/55">HDD</span>
												<span className="font-mono text-white">
													{device.telemetry.storageUsedGb}/{device.telemetry.storageTotalGb} GB ({Math.round(device.telemetry.storagePercent)}%)
												</span>
											</div>
											<div className="h-1 w-full overflow-hidden rounded-full bg-white/12">
												<div className="h-full rounded-full bg-sky-400" style={{ width: `${Math.min(100, Math.max(2, device.telemetry.storagePercent))}%` }} />
											</div>
										</div>
									)}
								</div>
							) : isConsole && nowPlaying ? (
								<div className="flex items-center gap-1.5 rounded-lg border border-blue-400/25 bg-blue-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-blue-100">
									<Gamepad2 className="h-3.5 w-3.5 shrink-0 text-blue-300" />
									<span className="truncate">{nowPlaying}</span>
								</div>
							) : device.telemetry && !isConsole ? (
								<div className={`grid gap-2 ${typeof device.telemetry.storagePercent === 'number' ? 'grid-cols-3' : 'grid-cols-2'}`}>
									<div>
										<div className="mb-1 flex items-center justify-between text-[10px]">
											<span className="font-bold tracking-wider uppercase text-white/55">{t('devices.infoCpu')}</span>
											<span className="font-mono font-semibold text-white">{device.telemetry.cpuPercent}%</span>
										</div>
										<div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12">
											<div className="h-full rounded-full bg-(--accent) transition-all" style={{ width: `${Math.min(100, Math.max(2, device.telemetry.cpuPercent))}%` }} />
										</div>
									</div>

									<div>
										<div className="mb-1 flex items-center justify-between text-[10px]">
											<span className="font-bold tracking-wider uppercase text-white/55">{t('devices.infoRam')}</span>
											<span className="font-mono font-semibold text-white">
												{device.telemetry.ramPercent}%
												{typeof device.telemetry.storagePercent !== 'number' && ramUsedGb && ramTotalGb ? (
													<span className="text-white/55">
														{' '}
														({ramUsedGb}/{ramTotalGb}G)
													</span>
												) : null}
											</span>
										</div>
										<div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12">
											<div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${Math.min(100, Math.max(2, device.telemetry.ramPercent))}%` }} />
										</div>
									</div>

									{typeof device.telemetry.storagePercent === 'number' && (
										<div
											title={
												device.telemetry.storageVolumes && device.telemetry.storageVolumes.length > 0
													? device.telemetry.storageVolumes.map((v) => `${v.mount} ${v.usedGb}/${v.totalGb} GB (${Math.round(v.percent)}%)`).join(' • ')
													: device.telemetry.storageUsedGb !== undefined && device.telemetry.storageTotalGb !== undefined
														? `${device.telemetry.storageUsedGb} / ${device.telemetry.storageTotalGb} GB`
														: undefined
											}
										>
											<div className="mb-1 flex items-center justify-between text-[10px]">
												<span className="font-bold tracking-wider uppercase text-white/55">
													{device.telemetry.storageVolumes && device.telemetry.storageVolumes.length > 1 ? `Disk (${device.telemetry.storageVolumes.length})` : 'Disk'}
												</span>
												<span className="font-mono font-semibold text-white">{Math.round(device.telemetry.storagePercent)}%</span>
											</div>
											<div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12">
												<div className="h-full rounded-full bg-sky-400 transition-all" style={{ width: `${Math.min(100, Math.max(2, device.telemetry.storagePercent))}%` }} />
											</div>
										</div>
									)}
								</div>
							) : (
								<div className="text-[10px] text-white/55">{t('devices.infoNoTelemetry')}</div>
							)}

							{((onPing && host) || (isComputer && onConfigureRdp)) && (
								<div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1 text-[11px]">
									{onPing && host ? (
										<span className="truncate text-white/60">
											{t('devices.infoPing')}:{' '}
											<strong className="font-mono text-white">{typeof pingMs === 'number' ? `${pingMs} ms` : device.online ? t('common.online') : '--'}</strong>
										</span>
									) : (
										<span className="truncate text-[10px] text-white/55">
											{device.rdpHost ? `${device.rdpMode === 'cloudflare' ? 'CF' : 'RDP'}: ${device.rdpHost}` : t('rdp.configureBtn')}
										</span>
									)}
									<div className="flex shrink-0 items-center gap-1.5">
										{isComputer && onConfigureRdp && (
											<button
												type="button"
												title={device.rdpHost ? `${t('rdp.configureBtn')}: ${device.rdpHost}` : t('rdp.configureBtn')}
												onClick={onConfigureRdp}
												className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
													device.rdpHost
														? 'border-(--accent)/55 bg-(--accent)/25 text-white hover:bg-(--accent)/40'
														: 'border-white/15 bg-white/10 text-white/90 hover:border-(--accent)/60 hover:bg-(--accent)/30'
												}`}
											>
												{device.rdpHost && device.rdpMode === 'cloudflare' ? <Cloud className="h-3 w-3 text-purple-200" /> : <SlidersHorizontal className="h-2.5 w-2.5" />}
												<span>RDP</span>
											</button>
										)}
										{onPing && host && (
											<button
												type="button"
												disabled={isPinging}
												onClick={onPing}
												className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold text-white transition hover:border-(--accent)/60 hover:bg-(--accent)/30 disabled:opacity-50"
											>
												<Activity className={`h-3 w-3 ${isPinging ? 'animate-spin' : ''}`} />
												<span>{isPinging ? t('devices.pinging') : t('devices.ping')}</span>
											</button>
										)}
									</div>
								</div>
							)}
						</div>
					</div>
				)}
			</div>

			{/* Single Compact Context-Aware Action Row */}
			<div className="flex items-center justify-between gap-2 px-3 py-2.5">
				{!device.online ? (
					/* OFFLINE / REST MODE */
					!canWake ? (
						<div className="flex h-8 w-full items-center justify-between gap-2 text-[11px] text-(--text-muted)">
							<button
								type="button"
								onClick={() => copyValue('bottom-off', device.lanIp || device.macAddress)}
								title={copiedKey === 'bottom-off' ? 'Copied!' : `Copy ${device.lanIp || device.macAddress}`}
								className="group/copy inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full px-1.5 py-1 transition hover:bg-(--background)/55 hover:text-(--text)"
							>
								<span className="truncate font-mono">{device.lanIp || device.macAddress}</span>
								{copiedKey === 'bottom-off' ? (
									<Check className="h-3 w-3 shrink-0 text-[var(--accent-green)]" />
								) : (
									<Copy className="h-3 w-3 shrink-0 opacity-55 transition group-hover/copy:opacity-100" />
								)}
							</button>
							<div className="flex shrink-0 items-center gap-1.5">
								{reachableHost && onOpenUrl && ['router', 'nas', 'printer', 'iot', 'camera'].includes(device.deviceType) && (
									<button
										type="button"
										title={`${t('scanner.openInBrowser')} (http://${reachableHost})`}
										onClick={() => onOpenUrl(`http://${reachableHost}`)}
										className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-(--border)/14 bg-(--background)/55 px-2.5 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/45 hover:text-(--text)"
									>
										<ExternalLink className="h-3 w-3" />
										<span>Web</span>
									</button>
								)}
								{onPing && host && (
									<button
										type="button"
										disabled={isPinging}
										onClick={onPing}
										className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-(--border)/14 bg-(--background)/55 px-2.5 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/45 hover:text-(--text)"
									>
										<Activity className={`h-3 w-3 ${isPinging ? 'animate-spin text-(--accent)' : ''}`} />
										<span>{t('devices.ping')}</span>
									</button>
								)}
							</div>
						</div>
					) : (
						<button
							type="button"
							onClick={onWake}
							className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-(--accent) px-3 text-xs font-semibold text-(--accent-contrast) shadow-xs transition hover:bg-(--hover-accent)"
						>
							<Zap className="h-3.5 w-3.5" />
							<span>{device.consolePlatform ? `Wake ${device.consolePlatform.toUpperCase()}` : wakeLabel}</span>
						</button>
					)
				) : isPs3 ? (
					/* ONLINE PS3 (HEN / webMAN MOD): webMAN Quick Link + Restart / Shutdown */
					<>
						<div className="flex min-w-0 flex-1 items-center gap-1.5">
							{reachableHost && (
								<button
									type="button"
									onClick={() => (onOpenUrl ? onOpenUrl(`http://${reachableHost}/`) : window.open(`http://${reachableHost}/`, '_blank', 'noopener,noreferrer'))}
									className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-(--border)/14 bg-(--background)/55 px-2.5 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text)"
								>
									<ExternalLink className="h-3.5 w-3.5" />
									<span>webMAN</span>
								</button>
							)}
							{typeof device.telemetry?.cpuTempC === 'number' && (
								<span className="truncate font-mono text-[11px] text-(--text-muted)">
									{device.telemetry.cpuTempC}°/{device.telemetry.gpuTempC ?? '-'}°C
								</span>
							)}
						</div>
						{onPower && (
							<div className="flex shrink-0 items-center gap-1">
								<button
									type="button"
									title={t('devices.restart')}
									aria-label={t('devices.restart')}
									onClick={() => onPower('restart')}
									className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-(--border)/14 bg-(--background)/55 text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text)"
								>
									<RotateCw className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									title={t('devices.shutdown')}
									aria-label={t('devices.shutdown')}
									onClick={() => onPower('shutdown')}
									className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[var(--accent-red)]/30 bg-[var(--accent-red)]/12 text-[var(--accent-red)] transition hover:bg-[var(--accent-red)]/25"
								>
									<Power className="h-3.5 w-3.5" />
								</button>
							</div>
						)}
					</>
				) : (
					/* ONLINE: Quick Actions (left) + Compact Power Icon Controls (right), NO Wake */
					<>
						<div className="flex min-w-0 flex-1 items-center gap-1.5">
							{enabledShortcuts.length > 0 ? (
								enabledShortcuts.map((shortcut) => (
									<button
										key={shortcut.key}
										type="button"
										title={shortcut.title}
										onClick={shortcut.onClick}
										className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-(--border)/14 bg-(--background)/55 px-2.5 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text)"
									>
										{shortcut.icon}
										<span>{shortcut.label}</span>
									</button>
								))
							) : (
								<button
									type="button"
									onClick={() => copyValue('bottom-on', device.lanIp || device.macAddress)}
									title={copiedKey === 'bottom-on' ? 'Copied!' : `Copy ${device.lanIp || device.macAddress}`}
									className="group/copy inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full px-1.5 py-1 text-[11px] text-(--text-muted) transition hover:bg-(--background)/55 hover:text-(--text)"
								>
									<span className="truncate font-mono">{device.lanIp || device.macAddress}</span>
									{copiedKey === 'bottom-on' ? (
										<Check className="h-3 w-3 shrink-0 text-[var(--accent-green)]" />
									) : (
										<Copy className="h-3 w-3 shrink-0 opacity-55 transition group-hover/copy:opacity-100" />
									)}
								</button>
							)}
						</div>

						{canShowPower && onPower ? (
							<div className="flex shrink-0 items-center gap-1">
								{device.capabilities.remoteUpdate && onUpdate && (
									<button
										type="button"
										disabled={isUpdating}
										title="Remote Update (Headless)"
										aria-label="Remote Update"
										onClick={onUpdate}
										className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-(--accent)/35 bg-(--accent)/14 text-(--accent) transition hover:bg-(--accent)/25 disabled:cursor-not-allowed disabled:opacity-50"
									>
										{isUpdating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
									</button>
								)}
								<button
									type="button"
									disabled={!device.powerPolicy.allowSleep}
									title={device.powerPolicy.allowSleep ? t('devices.sleep') : `${t('devices.sleep')} (locked)`}
									aria-label={t('devices.sleep')}
									onClick={() => onPower('sleep')}
									className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-(--border)/14 bg-(--background)/55 text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-35"
								>
									{device.powerPolicy.allowSleep ? <Moon className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
								</button>
								<button
									type="button"
									disabled={!device.powerPolicy.allowRestart}
									title={device.powerPolicy.allowRestart ? t('devices.restart') : `${t('devices.restart')} (locked)`}
									aria-label={t('devices.restart')}
									onClick={() => onPower('restart')}
									className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-(--border)/14 bg-(--background)/55 text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text) disabled:cursor-not-allowed disabled:opacity-35"
								>
									{device.powerPolicy.allowRestart ? <RotateCw className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
								</button>
								<button
									type="button"
									disabled={!device.powerPolicy.allowShutdown}
									title={device.powerPolicy.allowShutdown ? t('devices.shutdown') : `${t('devices.shutdown')} (locked)`}
									aria-label={t('devices.shutdown')}
									onClick={() => onPower('shutdown')}
									className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[var(--accent-red)]/30 bg-[var(--accent-red)]/12 text-[var(--accent-red)] transition hover:bg-[var(--accent-red)]/25 disabled:cursor-not-allowed disabled:opacity-35"
								>
									{device.powerPolicy.allowShutdown ? <Power className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
								</button>
							</div>
						) : onPing && host ? (
							<button
								type="button"
								disabled={isPinging}
								title={t('devices.ping')}
								onClick={onPing}
								className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-(--border)/14 bg-(--background)/55 px-2.5 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/45 hover:bg-(--accent)/15 hover:text-(--text) disabled:opacity-50"
							>
								<Activity className={`h-3.5 w-3.5 ${isPinging ? 'animate-spin text-(--accent)' : ''}`} />
								<span>{t('devices.ping')}</span>
							</button>
						) : null}
					</>
				)}
			</div>
		</div>
	);
}
