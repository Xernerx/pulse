/** @format */

'use client';

import React, { useState } from 'react';
import { Activity, Code2, Cpu, HardDrive, Info, Laptop, Lock, Monitor, Moon, Power, RotateCw, Server, Shield, Terminal, Trash2, X, Zap } from 'lucide-react';
import type { Device, PowerAction, PulseTranslator } from '@xernerx/pulse-shared';
import { Button } from './primitives';

export interface DeviceTileProps {
	device: Device;
	siteName: string;
	osLabel: string;
	deviceTypeLabel: string;
	wakeLabel: string;
	showPowerControls?: boolean;
	pingMs?: number;
	isPinging?: boolean;
	showSsh?: boolean;
	showVscode?: boolean;
	showRdp?: boolean;
	onWake: () => void;
	onPing?: () => void;
	onPower?: (action: PowerAction) => void;
	onSsh?: (host: string) => void;
	onVscode?: (host: string) => void;
	onRdp?: (host: string) => void;
	onDelete: () => void;
	t: PulseTranslator;
}

function getFallbackBackdrop(device: Device): string {
	if (device.deviceType === 'server') {
		return 'radial-gradient(circle at 20% 20%, rgba(249, 115, 22, 0.35), transparent 60%), radial-gradient(circle at 85% 80%, rgba(139, 124, 246, 0.25), transparent 55%), linear-gradient(135deg, #16121f 0%, #1c1412 100%)';
	}
	if (device.deviceType === 'nas') {
		return 'radial-gradient(circle at 20% 25%, rgba(16, 185, 129, 0.32), transparent 60%), radial-gradient(circle at 85% 80%, rgba(56, 189, 248, 0.22), transparent 55%), linear-gradient(135deg, #0d1917 0%, #101520 100%)';
	}
	if (device.os === 'windows') {
		return 'radial-gradient(circle at 18% 20%, rgba(139, 124, 246, 0.42), transparent 58%), radial-gradient(circle at 85% 75%, rgba(59, 130, 246, 0.32), transparent 58%), linear-gradient(135deg, #121024 0%, #0f172a 100%)';
	}
	if (device.os === 'macos') {
		return 'radial-gradient(circle at 22% 20%, rgba(168, 85, 247, 0.38), transparent 58%), radial-gradient(circle at 80% 80%, rgba(236, 72, 153, 0.24), transparent 55%), linear-gradient(135deg, #191224 0%, #14121d 100%)';
	}
	return 'radial-gradient(circle at 22% 20%, rgba(139, 124, 246, 0.3), transparent 60%), radial-gradient(circle at 85% 80%, rgba(148, 163, 184, 0.16), transparent 55%), linear-gradient(135deg, #13131b 0%, #0d0e14 100%)';
}

function DeviceTypeIcon({ type, className = 'h-4 w-4' }: { type: Device['deviceType']; className?: string }) {
	if (type === 'server') return <Server className={className} />;
	if (type === 'laptop') return <Laptop className={className} />;
	if (type === 'nas') return <HardDrive className={className} />;
	return <Monitor className={className} />;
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
	showSsh = false,
	showVscode = false,
	showRdp = false,
	onWake,
	onPing,
	onPower,
	onSsh,
	onVscode,
	onRdp,
	onDelete,
	t,
}: DeviceTileProps) {
	const [infoOpen, setInfoOpen] = useState(false);
	const host = device.tailscaleIp || device.lanIp;
	const hasWallpaper = Boolean(device.wallpaperDataUrl);

	const enabledShortcuts: Array<{ key: string; label: string; icon: React.ReactNode; onClick: () => void }> = [];
	if (host) {
		if (showSsh && onSsh) {
			enabledShortcuts.push({
				key: 'ssh',
				label: 'SSH',
				icon: <Terminal className="h-3.5 w-3.5" />,
				onClick: () => onSsh(host),
			});
		}
		if (showVscode && onVscode) {
			enabledShortcuts.push({
				key: 'vscode',
				label: 'VS Code',
				icon: <Code2 className="h-3.5 w-3.5" />,
				onClick: () => onVscode(host),
			});
		}
		if (showRdp && onRdp) {
			enabledShortcuts.push({
				key: 'rdp',
				label: 'RDP',
				icon: <Monitor className="h-3.5 w-3.5" />,
				onClick: () => onRdp(host),
			});
		}
	}

	const ramUsedGb = device.telemetry ? (device.telemetry.ramUsedMb / 1024).toFixed(1) : null;
	const ramTotalGb = device.telemetry ? (device.telemetry.ramTotalMb / 1024).toFixed(0) : null;

	return (
		<div
			className={`group flex flex-col overflow-hidden rounded-3xl border bg-(--foreground)/35 backdrop-blur-md transition-all ${
				device.online ? 'border-(--accent)/35 shadow-[0_0_24px_-12px_var(--accent)]' : 'border-(--border)/12 hover:border-(--border)/25'
			}`}
		>
			{/* Hero Wallpaper Banner + Frosted Info Overlay */}
			<div className="relative h-44 w-full overflow-hidden bg-zinc-950">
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
						<span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
							<span className={`h-2 w-2 rounded-full ${device.online ? 'bg-[var(--accent-green)] shadow-[0_0_8px_var(--accent-green)]' : 'bg-zinc-500'}`} />
							<span>{device.online ? t('common.online') : t('common.offline')}</span>
							{typeof pingMs === 'number' && <span className="font-mono text-[10px] text-emerald-300">{pingMs} ms</span>}
						</span>

						{device.capabilities.wolBridge && (
							<span
								title={t('devices.bridge')}
								className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/20 px-2 py-1 text-[10px] font-bold text-emerald-200 backdrop-blur-md"
							>
								<Shield className="h-3 w-3" />
								<span className="hidden sm:inline">{t('devices.bridge')}</span>
							</span>
						)}
					</div>

					<div className="flex items-center gap-1.5">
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

				{/* Bottom Identity Overlay (Visible when Info Drawer is closed) */}
				{!infoOpen && (
					<div className="absolute inset-x-3.5 bottom-3 z-10 flex items-end justify-between gap-2">
						<div className="flex min-w-0 items-center gap-2.5">
							<div
								className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border backdrop-blur-md ${
									device.online ? 'border-white/20 bg-white/12 text-white' : 'border-white/12 bg-black/50 text-white/75'
								}`}
							>
								<DeviceTypeIcon type={device.deviceType} className="h-4 w-4" />
							</div>
							<div className="min-w-0">
								<h3 className="truncate text-sm font-bold text-white drop-shadow-sm">{device.name}</h3>
								<p className="truncate text-[11px] text-white/75">
									{siteName} • {device.osVersion || osLabel}
								</p>
							</div>
						</div>

						{device.telemetry && (
							<div className="hidden shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-black/55 px-2.5 py-1 font-mono text-[10px] font-semibold text-white/90 backdrop-blur-md sm:inline-flex">
								<Cpu className="h-3 w-3 text-(--accent)" />
								<span>{device.telemetry.cpuPercent}%</span>
							</div>
						)}
					</div>
				)}

				{/* Frosted Glass Info Overlay (`i` button): IP, MAC, Ping, CPU, RAM */}
				{infoOpen && (
					<div className="absolute inset-0 z-10 flex flex-col justify-between bg-black/82 px-3.5 pt-12 pb-3 text-white backdrop-blur-xl">
						<div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
							<div className="min-w-0">
								<div className="text-[9px] font-bold tracking-wider uppercase text-white/50">{t('devices.infoIp')}</div>
								<div className="truncate font-mono text-xs font-semibold text-white">{device.lanIp || '-'}</div>
								{device.tailscaleIp && <div className="truncate font-mono text-[10px] text-purple-300">TS {device.tailscaleIp}</div>}
							</div>

							<div className="min-w-0">
								<div className="text-[9px] font-bold tracking-wider uppercase text-white/50">{t('devices.infoMac')}</div>
								<div className="truncate font-mono text-xs text-white/90">{device.macAddress}</div>
								<div className="truncate text-[10px] text-white/55">
									{deviceTypeLabel} • {device.kind === 'managed' ? t('devices.appDevice') : t('devices.generic')}
								</div>
							</div>
						</div>

						<div className="space-y-1.5">
							{device.telemetry ? (
								<div className="grid grid-cols-2 gap-2.5">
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
												{ramUsedGb && ramTotalGb ? (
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
								</div>
							) : (
								<div className="text-[10px] text-white/55">{t('devices.infoNoTelemetry')}</div>
							)}

							{onPing && host && (
								<div className="flex items-center justify-between border-t border-white/10 pt-1.5 text-[11px]">
									<span className="text-white/60">
										{t('devices.infoPing')}:{' '}
										<strong className="font-mono text-white">{typeof pingMs === 'number' ? `${pingMs} ms` : device.online ? t('common.online') : '--'}</strong>
									</span>
									<button
										type="button"
										disabled={isPinging}
										onClick={onPing}
										className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold text-white transition hover:border-(--accent)/60 hover:bg-(--accent)/30 disabled:opacity-50"
									>
										<Activity className={`h-3 w-3 ${isPinging ? 'animate-spin' : ''}`} />
										<span>{isPinging ? t('devices.pinging') : t('devices.ping')}</span>
									</button>
								</div>
							)}
						</div>
					</div>
				)}
			</div>

			{/* Compact Action Strip: Wake + Quick Actions (SSH / VS Code / RDP) + Remote Power */}
			<div className="flex flex-col gap-2 p-3">
				<Button className="w-full" size="sm" onClick={onWake}>
					<Zap className="h-3.5 w-3.5" />
					<span>{wakeLabel}</span>
				</Button>

				{enabledShortcuts.length > 0 && (
					<div className="flex items-center gap-1.5">
						{enabledShortcuts.map((shortcut) => (
							<button
								key={shortcut.key}
								type="button"
								onClick={shortcut.onClick}
								className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-(--border)/12 bg-(--background)/55 px-2.5 py-1.5 text-[11px] font-semibold text-(--text-muted) transition hover:border-(--accent)/40 hover:bg-(--accent)/15 hover:text-(--text)"
							>
								{shortcut.icon}
								<span>{shortcut.label}</span>
							</button>
						))}
					</div>
				)}

				{showPowerControls && onPower && (
					<div className="grid grid-cols-3 gap-1.5">
						<Button size="sm" variant="secondary" disabled={!device.online || !device.powerPolicy.allowSleep} onClick={() => onPower('sleep')}>
							{device.powerPolicy.allowSleep ? <Moon className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
							<span>{t('devices.sleep')}</span>
						</Button>
						<Button size="sm" variant="secondary" disabled={!device.online || !device.powerPolicy.allowRestart} onClick={() => onPower('restart')}>
							{device.powerPolicy.allowRestart ? <RotateCw className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
							<span>{t('devices.restart')}</span>
						</Button>
						<Button size="sm" variant="danger" disabled={!device.online || !device.powerPolicy.allowShutdown} onClick={() => onPower('shutdown')}>
							{device.powerPolicy.allowShutdown ? <Power className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
							<span>{t('devices.shutdown')}</span>
						</Button>
					</div>
				)}
			</div>
		</div>
	);
}
