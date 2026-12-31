/** @format */

'use client';

import React, { useEffect, useState } from 'react';
import {
	normalizeMacAddress,
	type ConsolePlatform,
	type Device,
	type DeviceOs,
	type DeviceType,
	type NetworkSite,
	type PulseLocale,
	type PulseTranslator,
	type UpdateDeviceInput,
} from '@xernerx/pulse-shared';
import { Alert } from '@xernerx/react-components';
import { Button, Card, Input, Selector } from '@xernerx/react-ui';
import { Modal } from './Modal';

export interface EditDeviceModalProps {
	device: Device | null;
	sites: NetworkSite[];
	deviceTypeOptions: Array<{ value: DeviceType; label: string }>;
	osOptions: Array<{ value: DeviceOs; label: string }>;
	onClose: () => void;
	onSave: (device: Device, patch: UpdateDeviceInput) => Promise<void>;
	locale: PulseLocale;
	t: PulseTranslator;
}

export function EditDeviceModal({ device, sites, deviceTypeOptions, osOptions, onClose, onSave, locale, t }: EditDeviceModalProps) {
	const isNl = locale === 'nl';
	const [siteId, setSiteId] = useState('');
	const [name, setName] = useState('');
	const [macAddress, setMacAddress] = useState('');
	const [lanIp, setLanIp] = useState('');
	const [deviceType, setDeviceType] = useState<DeviceType>('workstation');
	const [os, setOs] = useState<DeviceOs>('unknown');
	const [consolePlatform, setConsolePlatform] = useState<ConsolePlatform>('ps4');
	const [psnCredential, setPsnCredential] = useState('');
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!device) return;
		setSiteId(device.siteId);
		setName(device.name);
		setMacAddress(device.macAddress);
		setLanIp(device.lanIp || '');
		setDeviceType(device.deviceType);
		setOs(device.os);
		setConsolePlatform(device.consolePlatform || 'ps4');
		setPsnCredential(device.psnCredential || '');
		setError(null);
		setSaving(false);
	}, [device]);

	if (!device) return null;

	const isConsole = deviceType === 'console' || os === 'playstation';

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setError(null);
		const cleanName = name.trim();
		const cleanMac = macAddress.trim();
		if (!cleanName) {
			setError(isNl ? 'Vul een naam in.' : 'Enter a device name.');
			return;
		}
		let normalizedMac = cleanMac;
		try {
			normalizedMac = normalizeMacAddress(cleanMac);
		} catch {
			setError(t('toast.checkMac'));
			return;
		}

		const patch: UpdateDeviceInput = {
			siteId: siteId || device.siteId,
			name: cleanName,
			macAddress: normalizedMac,
			lanIp: lanIp.trim() || undefined,
			deviceType: isConsole ? 'console' : deviceType,
			os: isConsole ? 'playstation' : os,
			...(isConsole ? { consolePlatform } : {}),
			...(isConsole && consolePlatform !== 'ps3' && psnCredential.trim() ? { psnCredential: psnCredential.trim() } : {}),
			...(siteId && siteId !== device.siteId ? { roaming: false } : {}),
		};

		setSaving(true);
		try {
			await onSave(device, patch);
			onClose();
		} catch (err) {
			setError(err instanceof Error ? err.message : isNl ? 'Opslaan mislukt' : 'Save failed');
		} finally {
			setSaving(false);
		}
	};

	return (
		<Modal
			open={Boolean(device)}
			onClose={onClose}
			title={isNl ? 'Apparaat bewerken' : 'Edit Device'}
			subtitle={device.hostname && device.hostname !== device.name ? `${device.name} (${device.hostname})` : device.name}
			maxWidth="max-w-md"
		>
			<form onSubmit={handleSubmit} className="space-y-3.5">
				{sites.length > 0 && (
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('common.site')}</label>
						<Selector value={siteId} options={sites.map((s) => ({ value: s.id, label: s.name }))} onChange={setSiteId} />
					</div>
				)}

				<div>
					<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.nameLabel')}</label>
					<Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Workstation" />
				</div>

				<div className="grid grid-cols-2 gap-3">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.macLabel')}</label>
						<Input required value={macAddress} onChange={(e) => setMacAddress(e.target.value)} placeholder="AA:BB:CC:DD:EE:FF" className="font-mono" />
					</div>
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.lanIpLabel')}</label>
						<Input value={lanIp} onChange={(e) => setLanIp(e.target.value)} placeholder="192.168.1.50" className="font-mono" />
					</div>
				</div>

				<div className="grid grid-cols-2 gap-3">
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.typeLabel')}</label>
						<Selector
							value={deviceType}
							options={deviceTypeOptions}
							onChange={(val) => {
								setDeviceType(val);
								if (val === 'console') setOs('playstation');
								else if (os === 'playstation') setOs('unknown');
							}}
						/>
					</div>
					<div>
						<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">{t('modal.osLabel')}</label>
						<Selector
							value={os}
							options={osOptions}
							onChange={(val) => {
								setOs(val);
								if (val === 'playstation') setDeviceType('console');
							}}
						/>
					</div>
				</div>

				{isConsole && (
					<Card variant="recessed" size="sm" className="space-y-3 border-blue-500/25 bg-blue-500/8">
						<div>
							<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">PlayStation Model</label>
							<Selector
								value={consolePlatform}
								options={[
									{ value: 'ps3', label: 'PlayStation 3 (HEN + webMAN MOD)' },
									{ value: 'ps4', label: 'PlayStation 4 (Sony DDP)' },
									{ value: 'ps5', label: 'PlayStation 5 (Sony DDP)' },
								]}
								onChange={(val) => setConsolePlatform(val as ConsolePlatform)}
							/>
						</div>
						{consolePlatform !== 'ps3' && (
							<div>
								<label className="mb-1.5 block text-xs font-semibold text-(--text-muted)">
									{isNl ? 'PSN Wake Credential (optioneel)' : 'PSN Wake Credential (optional)'}
								</label>
								<Input
									value={psnCredential}
									onChange={(e) => setPsnCredential(e.target.value)}
									placeholder={isNl ? '64-hex Second Screen token (optioneel)' : '64-hex Second Screen token (optional)'}
									className="font-mono text-xs"
								/>
							</div>
						)}
					</Card>
				)}

				{error && <Alert variant="danger">{error}</Alert>}

				<div className="flex justify-end gap-2 pt-2">
					<Button type="button" variant="secondary" onClick={onClose}>
						{t('common.cancel')}
					</Button>
					<Button type="submit" loading={saving}>
						{t('common.save')}
					</Button>
				</div>
			</form>
		</Modal>
	);
}
