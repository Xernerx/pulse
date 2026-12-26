/** @format */

'use client';

import React, { useState } from 'react';
import { CheckCircle2, Cpu, Monitor, Power, Radar, Rocket, Server, ShieldCheck, Zap } from 'lucide-react';
import { getDefaultPowerPolicy, type DeviceCapabilities, type DeviceType, type NetworkSite, type PowerPolicy, type PulseTranslator } from '@xernerx/pulse-shared';
import { Badge, Button, Input, Modal, Selector, Toggle } from '@xernerx/pulse-ui';
import type { SystemInfoSnapshot } from '@/types';

export interface WizardCompletionPayload {
	deviceName: string;
	siteId: string;
	deviceType: DeviceType;
	capabilities: DeviceCapabilities;
	powerPolicy: PowerPolicy;
	startHidden: boolean;
}

interface PermissionWizardProps {
	systemInfo: SystemInfoSnapshot;
	sites: NetworkSite[];
	initialSiteId?: string;
	onCreateSite: (name: string) => Promise<NetworkSite>;
	onComplete: (payload: WizardCompletionPayload) => Promise<void>;
	onClose: () => void;
	t: PulseTranslator;
}

export function PermissionWizard({ systemInfo, sites, initialSiteId, onCreateSite, onComplete, onClose, t }: PermissionWizardProps) {
	const [step, setStep] = useState(1);
	const [deviceName, setDeviceName] = useState(systemInfo.osInfo.hostname || 'Mijn PC');
	const [siteId, setSiteId] = useState(initialSiteId || sites[0]?.id || '');
	const [newSiteName, setNewSiteName] = useState('Home LAN');
	const [creatingSite, setCreatingSite] = useState(false);

	const [deviceType, setDeviceType] = useState<DeviceType>(systemInfo.osInfo.suggestedDeviceType);
	const [wolStatus, setWolStatus] = useState(systemInfo.wolStatus);
	const [wolBusy, setWolBusy] = useState(false);
	const [wolMessage, setWolMessage] = useState<string | null>(null);
	const [wolConfigured, setWolConfigured] = useState(Boolean(systemInfo.wolStatus.wakeOnMagicPacketEnabled));

	const [wolBridge, setWolBridge] = useState(true);
	const [remotePower, setRemotePower] = useState(true);
	const [powerPolicy, setPowerPolicy] = useState<PowerPolicy>(getDefaultPowerPolicy(systemInfo.osInfo.suggestedDeviceType));
	const [autostart, setAutostart] = useState(systemInfo.autostartEnabled);
	const [startHidden, setStartHidden] = useState(systemInfo.startHidden ?? true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleSelectDeviceType = (nextType: DeviceType) => {
		setDeviceType(nextType);
		setPowerPolicy(getDefaultPowerPolicy(nextType));
	};

	const handleQuickCreateSite = async () => {
		if (!newSiteName.trim()) return;
		setCreatingSite(true);
		setError(null);
		try {
			const created = await onCreateSite(newSiteName.trim());
			setSiteId(created.id);
			setNewSiteName('');
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Site aanmaken mislukt');
		} finally {
			setCreatingSite(false);
		}
	};

	const handleConfigureWol = async () => {
		if (!window.pulseDesktop) return;
		setWolBusy(true);
		setWolMessage(null);
		try {
			const res = await window.pulseDesktop.configureWindowsWol();
			setWolStatus(res.status);
			if (res.ok) {
				setWolConfigured(true);
				setWolMessage(t('wizard.wolSuccessMsg'));
			} else {
				setWolMessage(res.error || t('wizard.wolCancelledMsg'));
			}
		} finally {
			setWolBusy(false);
		}
	};

	const handleFinish = async (enableAutostart: boolean) => {
		setSaving(true);
		setError(null);
		try {
			let finalAutostart = enableAutostart;
			if (window.pulseDesktop) {
				const autoRes = await window.pulseDesktop.setAutostart(enableAutostart, startHidden);
				finalAutostart = autoRes.enabled;
			}
			setAutostart(finalAutostart);

			let targetSiteId = siteId;
			if (!targetSiteId) {
				const created = await onCreateSite('Lokaal Netwerk');
				targetSiteId = created.id;
			}

			await onComplete({
				deviceName: deviceName.trim() || systemInfo.osInfo.hostname,
				siteId: targetSiteId,
				deviceType,
				capabilities: {
					wolBridge,
					lanScanner: wolBridge,
					remotePower,
					autostart: finalAutostart,
					wolConfigured,
				},
				powerPolicy,
				startHidden,
			});
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Opslaan mislukt');
		} finally {
			setSaving(false);
		}
	};

	return (
		<Modal open onClose={onClose} maxWidth="max-w-lg">
			<div className="mb-4 flex items-center justify-between">
				<Badge variant="accent">
					<ShieldCheck className="h-3.5 w-3.5" />
					<span>{t('wizard.stepBadge', { step })}</span>
				</Badge>
				<button type="button" onClick={onClose} className="cursor-pointer text-xs font-semibold text-(--text-muted) hover:text-(--text)">
					{t('common.doLater')}
				</button>
			</div>

			<div className="mb-6 flex gap-1.5">
				{[1, 2, 3, 4, 5].map((s) => (
					<div key={s} className={`h-1.5 flex-1 rounded-full transition ${s <= step ? 'bg-(--accent)' : 'bg-(--border)/15'}`} />
				))}
			</div>

			{error && <div className="mb-4 rounded-2xl border border-[var(--accent-red)]/35 bg-[var(--accent-red)]/12 px-4 py-2.5 text-xs text-[var(--accent-red)]">{error}</div>}

			{step === 1 && (
				<div className="space-y-4">
					<div className="flex items-center gap-3">
						<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<Cpu className="h-5 w-5" />
						</div>
						<div>
							<h2 className="text-lg font-bold text-(--text)">{t('wizard.step1Title')}</h2>
							<p className="text-xs text-(--text-muted)">
								{t('wizard.detectedOs')} <strong className="text-(--text)">{systemInfo.osInfo.osVersion}</strong>
							</p>
						</div>
					</div>

					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('wizard.deviceNameLabel')}</label>
						<Input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
					</div>

					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('wizard.categoryLabel')}</label>
						<div className="grid grid-cols-2 gap-2.5">
							<button
								type="button"
								onClick={() => handleSelectDeviceType('workstation')}
								className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border p-3.5 text-left transition ${
									deviceType === 'workstation' ? 'border-(--accent) bg-(--accent)/12 text-(--text)' : 'border-(--border)/12 bg-(--background)/50 text-(--text-muted)'
								}`}
							>
								<Monitor className="h-5 w-5 text-(--accent)" />
								<div>
									<div className="text-sm font-bold text-(--text)">{t('type.workstation')}</div>
									<div className="text-[11px] text-(--text-muted)">{t('wizard.workstationSub')}</div>
								</div>
							</button>
							<button
								type="button"
								onClick={() => handleSelectDeviceType('server')}
								className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border p-3.5 text-left transition ${
									deviceType === 'server'
										? 'border-[var(--accent-orange)] bg-[var(--accent-orange)]/12 text-(--text)'
										: 'border-(--border)/12 bg-(--background)/50 text-(--text-muted)'
								}`}
							>
								<Server className="h-5 w-5 text-[var(--accent-orange)]" />
								<div>
									<div className="text-sm font-bold text-(--text)">{t('type.server')}</div>
									<div className="text-[11px] text-(--text-muted)">{t('wizard.serverSub')}</div>
								</div>
							</button>
						</div>
					</div>

					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">
							{t('common.network')} ({t('common.site')})
						</label>
						{sites.length > 0 ? (
							<Selector value={siteId} options={sites.map((s) => ({ value: s.id, label: s.name }))} onChange={setSiteId} />
						) : (
							<div className="flex gap-2">
								<Input value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} placeholder="Home LAN" className="flex-1" />
								<Button loading={creatingSite} onClick={handleQuickCreateSite}>
									{t('wizard.createSiteBtn')}
								</Button>
							</div>
						)}
					</div>

					<div className="flex justify-end pt-2">
						<Button disabled={sites.length === 0 && !siteId} onClick={() => setStep(2)}>
							{t('wizard.agreeNext')}
						</Button>
					</div>
				</div>
			)}

			{step === 2 && (
				<div className="space-y-4">
					<div className="flex items-center gap-3">
						<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<Zap className="h-5 w-5" />
						</div>
						<div>
							<h2 className="text-lg font-bold text-(--text)">{t('wizard.step2Title')}</h2>
							<p className="text-xs text-(--text-muted)">{t('wizard.step2Sub')}</p>
						</div>
					</div>

					<div className="space-y-2 rounded-2xl border border-(--border)/10 bg-(--background)/55 p-4 text-xs">
						<div className="flex justify-between">
							<span className="text-(--text-muted)">{t('machine.adapter')}</span>
							<span className="font-semibold text-(--text)">{wolStatus.adapterDescription || wolStatus.adapterName || t('common.unknown')}</span>
						</div>
						<div className="flex justify-between">
							<span className="text-(--text-muted)">MAC / LAN IP</span>
							<span className="font-mono text-(--text)">
								{wolStatus.macAddress || '-'} ({wolStatus.lanIp || '-'})
							</span>
						</div>
						<div className="flex justify-between">
							<span className="text-(--text-muted)">Wake on Magic Packet</span>
							<Badge variant={wolStatus.wakeOnMagicPacketEnabled ? 'green' : 'orange'}>
								{wolStatus.wakeOnMagicPacketEnabled === true ? t('common.enabled') : wolStatus.wakeOnMagicPacketEnabled === false ? t('common.disabled') : t('common.unknown')}
							</Badge>
						</div>
						<div className="flex justify-between">
							<span className="text-(--text-muted)">{t('wizard.fastStartupOff')}</span>
							<Badge variant={wolStatus.fastStartupDisabled ? 'green' : 'orange'}>
								{wolStatus.fastStartupDisabled === true ? t('wizard.yesGood') : wolStatus.fastStartupDisabled === false ? t('wizard.noBlocksWol') : t('common.unknown')}
							</Badge>
						</div>
					</div>

					{wolMessage && (
						<div className="flex items-center gap-2 rounded-2xl border border-(--accent)/30 bg-(--accent)/12 px-4 py-2.5 text-xs text-(--accent)">
							<CheckCircle2 className="h-4 w-4 shrink-0" />
							<span>{wolMessage}</span>
						</div>
					)}

					<div className="rounded-2xl border border-[var(--accent-orange)]/25 bg-[var(--accent-orange)]/10 p-3.5 text-[11px] text-(--text)">
						<div className="mb-1 font-bold text-[var(--accent-orange)]">{t('wizard.biosTitle')}</div>
						<ul className="list-disc space-y-0.5 pl-4 text-(--text-muted)">
							{wolStatus.biosChecklist.map((tip) => (
								<li key={tip}>{tip}</li>
							))}
						</ul>
					</div>

					<div className="flex items-center justify-between pt-2">
						<Button variant="secondary" onClick={() => setStep(3)}>
							{t('common.notNow')}
						</Button>
						<div className="flex gap-2">
							{wolStatus.supported && (
								<Button loading={wolBusy} onClick={handleConfigureWol}>
									{wolBusy ? t('wizard.configuring') : t('wizard.configureUac')}
								</Button>
							)}
							<Button variant="secondary" onClick={() => setStep(3)}>
								{t('common.next')}
							</Button>
						</div>
					</div>
				</div>
			)}

			{step === 3 && (
				<div className="space-y-4">
					<div className="flex items-center gap-3">
						<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<Radar className="h-5 w-5" />
						</div>
						<div>
							<h2 className="text-lg font-bold text-(--text)">{t('wizard.step3Title')}</h2>
							<p className="text-xs text-(--text-muted)">{t('wizard.step3Sub')}</p>
						</div>
					</div>

					<div className="rounded-2xl border border-(--border)/10 bg-(--background)/55 p-4 text-xs text-(--text-muted)">{t('wizard.step3Info')}</div>

					<div className="flex justify-between pt-2">
						<Button
							variant="secondary"
							onClick={() => {
								setWolBridge(false);
								setStep(4);
							}}
						>
							{t('common.notNow')}
						</Button>
						<Button
							onClick={() => {
								setWolBridge(true);
								setStep(4);
							}}
						>
							{t('wizard.enableBridge')}
						</Button>
					</div>
				</div>
			)}

			{step === 4 && (
				<div className="space-y-4">
					<div className="flex items-center gap-3">
						<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--accent-orange)]/30 bg-[var(--accent-orange)]/12 text-[var(--accent-orange)]">
							<Power className="h-5 w-5" />
						</div>
						<div>
							<h2 className="text-lg font-bold text-(--text)">{t('wizard.step4Title')}</h2>
							<p className="text-xs text-(--text-muted)">{t('wizard.step4Sub')}</p>
						</div>
					</div>

					{deviceType === 'server' && (
						<div className="rounded-2xl border border-[var(--accent-orange)]/30 bg-[var(--accent-orange)]/10 px-4 py-2.5 text-xs text-[var(--accent-orange)]">
							{t('wizard.serverSafetyNotice')}
						</div>
					)}

					<div className="space-y-2">
						<Toggle
							checked={powerPolicy.allowSleep}
							onCheckedChange={(v) => setPowerPolicy((prev) => ({ ...prev, allowSleep: v }))}
							label={t('wizard.sleepLabel')}
							description={t('wizard.sleepDesc')}
						/>
						<Toggle
							checked={powerPolicy.allowRestart}
							onCheckedChange={(v) => setPowerPolicy((prev) => ({ ...prev, allowRestart: v }))}
							label={t('wizard.restartLabel')}
							description={t('wizard.restartDesc')}
						/>
						<Toggle
							checked={powerPolicy.allowShutdown}
							onCheckedChange={(v) => setPowerPolicy((prev) => ({ ...prev, allowShutdown: v }))}
							label={t('wizard.shutdownLabel')}
							description={t('wizard.shutdownDesc')}
						/>
					</div>

					<div className="flex justify-between pt-2">
						<Button
							variant="secondary"
							onClick={() => {
								setRemotePower(false);
								setStep(5);
							}}
						>
							{t('wizard.blockAll')}
						</Button>
						<Button
							onClick={() => {
								setRemotePower(true);
								setStep(5);
							}}
						>
							{t('wizard.agreeNext')}
						</Button>
					</div>
				</div>
			)}

			{step === 5 && (
				<div className="space-y-4">
					<div className="flex items-center gap-3">
						<div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-(--accent)/30 bg-(--accent)/12 text-(--accent)">
							<Rocket className="h-5 w-5" />
						</div>
						<div>
							<h2 className="text-lg font-bold text-(--text)">{t('wizard.step5Title')}</h2>
							<p className="text-xs text-(--text-muted)">{t('wizard.step5Sub')}</p>
						</div>
					</div>

					<Toggle checked={startHidden} onCheckedChange={setStartHidden} label={t('machine.permSilentLaunchLabel')} description={t('machine.permSilentLaunchDesc')} />

					<div className="rounded-2xl border border-(--border)/10 bg-(--background)/55 p-4 text-xs text-(--text-muted)">
						{t('wizard.currentStatus')} <strong className="text-(--text)">{autostart ? t('common.enabled') : t('common.disabled')}</strong>. {t('wizard.changeLaterHint')}
					</div>

					<div className="flex justify-between pt-2">
						<Button variant="secondary" loading={saving} onClick={() => handleFinish(false)}>
							{t('wizard.finishNoAutostart')}
						</Button>
						<Button loading={saving} onClick={() => handleFinish(true)}>
							{t('wizard.finishEnable')}
						</Button>
					</div>
				</div>
			)}
		</Modal>
	);
}
