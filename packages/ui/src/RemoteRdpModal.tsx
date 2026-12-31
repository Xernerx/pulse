/** @format */

'use client';

import React, { useEffect, useState } from 'react';
import { Cloud, Globe, Monitor, Save, Shield, Trash2 } from 'lucide-react';
import { normalizeRdpHostInput, type Device, type PulseTranslator, type RdpMode } from '@xernerx/pulse-shared';
import { Button, Input } from '@xernerx/react-ui';
import { Tabs } from '@xernerx/react-components';
import { Modal } from './Modal';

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
		<Modal
			open={Boolean(device)}
			onClose={onClose}
			title={t('rdp.title')}
			subtitle={t('rdp.subtitle', { name: device.name })}
			icon={
				<div className="flex h-9 w-9 items-center justify-center rounded-2xl border border-(--accent)/35 bg-(--accent)/15 text-(--accent)">
					<Monitor className="h-4.5 w-4.5" />
				</div>
			}
			size="md"
		>
			<form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
				<div>
					<label className="mb-1.5 block text-[11px] font-bold tracking-wider uppercase text-(--text-muted)">{t('rdp.modeLabel')}</label>
					<Tabs
						fullWidth
						size="sm"
						activeTab={mode}
						onChange={(id) => setMode(id as RdpMode)}
						tabs={[
							{ id: 'cloudflare', label: t('rdp.modeCloudflare'), icon: <Cloud className="h-3.5 w-3.5" /> },
							{ id: 'direct', label: t('rdp.modeDirect'), icon: <Globe className="h-3.5 w-3.5" /> },
						]}
					/>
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
						<Button type="button" variant="danger" ghost size="sm" disabled={saving} onClick={() => void handleClear()}>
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
						<Button type="submit" size="sm" loading={saving}>
							<Save className="h-3.5 w-3.5" />
							<span>{t('rdp.save')}</span>
						</Button>
					</div>
				</div>
			</form>
		</Modal>
	);
}
