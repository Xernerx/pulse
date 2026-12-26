/** @format */

'use client';

import React, { useEffect, useState } from 'react';
import { Cloud, Globe, Monitor, Save, Shield, Trash2, X } from 'lucide-react';
import { normalizeRdpHostInput, type Device, type PulseTranslator, type RdpMode } from '@xernerx/pulse-shared';
import { Button, Input } from '@xernerx/react-ui';

export interface RemoteRdpModalProps {
	device: Device | null;
	onClose: () => void;
	onSave: (device: Device, values: { rdpHost: string; rdpPort: number; rdpMode: RdpMode }) => Promise<void> | void;
	onTestRemote?: (target: { host: string; port: number; mode: RdpMode; deviceName: string }) => Promise<void> | void;
	t: PulseTranslator;
}

export function RemoteRdpModal({ device, onClose, onSave, onTestRemote, t }: RemoteRdpModalProps) {
	const [mode, setMode] = useState<RdpMode>('cloudflare');
	const [host, setHost] = useState('');
	const [port, setPort] = useState('3389');
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!device) return;
		setMode(device.rdpHost ? (device.rdpMode === 'direct' ? 'direct' : 'cloudflare') : 'cloudflare');
		setHost(device.rdpHost || '');
		setPort(String(device.rdpPort || 3389));
		setSaving(false);
	}, [device]);

	if (!device) return null;

	const lanTarget = `${device.lanIp || '192.168.1.x'}:${Number(port) || 3389}`;
	const parsedPreview = normalizeRdpHostInput(host);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const normalized = normalizeRdpHostInput(host);
		const parsedPort = Math.min(65535, Math.max(1, Number(port) || normalized?.port || 3389));
		setSaving(true);
		try {
			await onSave(device, {
				rdpHost: normalized?.host || '',
				rdpPort: parsedPort,
				rdpMode: mode,
			});
			onClose();
		} finally {
			setSaving(false);
		}
	};

	const handleClear = async () => {
		setSaving(true);
		try {
			await onSave(device, {
				rdpHost: '',
				rdpPort: 3389,
				rdpMode: 'direct',
			});
			onClose();
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md" onClick={onClose}>
			<div className="w-full max-w-md rounded-3xl border border-(--border)/18 bg-(--background)/95 p-5 shadow-2xl backdrop-blur-xl" onClick={(e) => e.stopPropagation()}>
				<div className="mb-4 flex items-start justify-between gap-3">
					<div className="flex items-center gap-2.5">
						<div className="flex h-9 w-9 items-center justify-center rounded-2xl border border-(--accent)/35 bg-(--accent)/15 text-(--accent)">
							<Monitor className="h-4.5 w-4.5" />
						</div>
						<div>
							<h2 className="text-sm font-bold text-(--text)">{t('rdp.title')}</h2>
							<p className="text-[11px] text-(--text-muted)">{t('rdp.subtitle', { name: device.name })}</p>
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label={t('common.cancel')}
						className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-(--border)/15 text-(--text-muted) transition hover:text-(--text)"
					>
						<X className="h-3.5 w-3.5" />
					</button>
				</div>

				<form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
					<div>
						<label className="mb-1.5 block text-[11px] font-bold tracking-wider uppercase text-(--text-muted)">{t('rdp.modeLabel')}</label>
						<div className="grid grid-cols-2 gap-2">
							<button
								type="button"
								onClick={() => setMode('cloudflare')}
								className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-semibold transition ${
									mode === 'cloudflare' ? 'border-(--accent) bg-(--accent)/18 text-(--text)' : 'border-(--border)/14 bg-(--foreground)/35 text-(--text-muted) hover:text-(--text)'
								}`}
							>
								<Cloud className="h-3.5 w-3.5 text-(--accent)" />
								<span>{t('rdp.modeCloudflare')}</span>
							</button>
							<button
								type="button"
								onClick={() => setMode('direct')}
								className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-semibold transition ${
									mode === 'direct' ? 'border-(--accent) bg-(--accent)/18 text-(--text)' : 'border-(--border)/14 bg-(--foreground)/35 text-(--text-muted) hover:text-(--text)'
								}`}
							>
								<Globe className="h-3.5 w-3.5 text-(--accent)" />
								<span>{t('rdp.modeDirect')}</span>
							</button>
						</div>
					</div>

					<div className={mode === 'direct' ? 'grid grid-cols-3 gap-2.5' : ''}>
						<div className={mode === 'direct' ? 'col-span-2' : ''}>
							<label className="mb-1.5 block text-[11px] font-bold tracking-wider uppercase text-(--text-muted)">
								{mode === 'cloudflare' ? t('rdp.hostLabelCloudflare') : t('rdp.hostLabelDirect')}
							</label>
							<Input
								value={host}
								onChange={(e) => setHost(e.target.value)}
								placeholder={mode === 'cloudflare' ? t('rdp.hostPlaceholderCloudflare') : t('rdp.hostPlaceholderDirect')}
								autoFocus
							/>
						</div>

						{mode === 'direct' && (
							<div>
								<label className="mb-1.5 block text-[11px] font-bold tracking-wider uppercase text-(--text-muted)">{t('rdp.portLabel')}</label>
								<Input type="number" min={1} max={65535} value={port} onChange={(e) => setPort(e.target.value)} />
							</div>
						)}
					</div>

					<div className="space-y-2 rounded-2xl border border-(--border)/12 bg-(--foreground)/30 p-3 text-[11px] leading-relaxed text-(--text-muted)">
						<div className="flex items-start gap-2">
							<Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
							<span>{t('rdp.lanSmartNote', { ip: device.lanIp || 'LAN IP' })}</span>
						</div>
						<div className="border-t border-(--border)/10 pt-2">
							{mode === 'cloudflare' ? (
								<span>
									{t('rdp.cloudflareHint', { service: `rdp://${lanTarget}` })}
									{parsedPreview?.host && <span className="mt-1.5 block font-mono text-[10px] text-(--accent)">cloudflared access rdp --hostname {parsedPreview.host}</span>}
								</span>
							) : (
								<span>{t('rdp.directHint')}</span>
							)}
						</div>
					</div>

					<div className="flex items-center justify-between gap-2 pt-1">
						{device.rdpHost ? (
							<Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => void handleClear()} className="text-red-400 hover:text-red-300">
								<Trash2 className="h-3.5 w-3.5" />
								<span>{t('rdp.clear')}</span>
							</Button>
						) : (
							<div />
						)}
						<div className="flex items-center gap-2">
							{onTestRemote && parsedPreview?.host && (
								<Button
									type="button"
									variant="secondary"
									size="sm"
									disabled={saving}
									onClick={() =>
										void onTestRemote({
											host: parsedPreview.host,
											port: Math.min(65535, Math.max(1, Number(port) || parsedPreview.port || 3389)),
											mode,
											deviceName: device.name,
										})
									}
								>
									<Cloud className="h-3.5 w-3.5 text-(--accent)" />
									<span>Test</span>
								</Button>
							)}
							<Button type="button" variant="secondary" size="sm" disabled={saving} onClick={onClose}>
								{t('common.cancel')}
							</Button>
							<Button type="submit" size="sm" disabled={saving}>
								<Save className="h-3.5 w-3.5" />
								<span>{t('rdp.save')}</span>
							</Button>
						</div>
					</div>
				</form>
			</div>
		</div>
	);
}
