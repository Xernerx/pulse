/** @format */

'use client';

import React, { useMemo } from 'react';
import { Copy, FileCode2, FileSpreadsheet, FileText } from 'lucide-react';
import { isSyntheticRoutedMac, type DiscoveredLanDevice, type PulseTranslator } from '@xernerx/pulse-shared';
import { Selector, type SelectorOption } from '@xernerx/react-ui';

export interface ScanExportScannerContext {
	ip?: string;
	gatewayIp?: string;
	dhcpServerIp?: string;
	ssid?: string;
	connectionType?: 'ethernet' | 'wifi' | 'unknown';
	ipAssignment?: 'dhcp' | 'static' | 'unknown';
}

export interface ScanExportButtonProps {
	results: DiscoveredLanDevice[];
	siteName?: string;
	subnet?: string;
	scannerHost?: ScanExportScannerContext;
	onFeedback?: (type: 'ok' | 'err', message: string) => void;
	t: PulseTranslator;
}

function ipToNumber(ip: string): number {
	const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
	if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return Number.MAX_SAFE_INTEGER;
	return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

function isLocallyAdministeredMac(mac: string): boolean {
	const firstOctet = Number.parseInt(mac.slice(0, 2), 16);
	if (Number.isNaN(firstOctet)) return false;
	return (firstOctet & 0x02) !== 0;
}

function getOuiPrefix(mac: string): string {
	return mac.toUpperCase().slice(0, 8);
}

function sortByIp(results: DiscoveredLanDevice[]): DiscoveredLanDevice[] {
	return [...results].sort((a, b) => ipToNumber(a.ip) - ipToNumber(b.ip));
}

export function buildAiScanExportPayload(results: DiscoveredLanDevice[], meta?: { siteName?: string; subnet?: string; scannerHost?: ScanExportScannerContext }) {
	const sorted = sortByIp(results);
	const devices = sorted.map((item) => {
		const services = (item.services || []).map((s) => ({
			port: s.port,
			protocol: s.protocol,
			label: s.label,
			...(s.url ? { url: s.url } : {}),
			...(s.title ? { title: s.title } : {}),
		}));
		const httpTitles = services.map((s) => s.title).filter((v): v is string => Boolean(v));
		const openPorts = Array.from(new Set(services.map((s) => s.port))).sort((a, b) => a - b);
		const isRoutedNoMac = isSyntheticRoutedMac(item.macAddress);
		const isPrivateMac = !isRoutedNoMac && isLocallyAdministeredMac(item.macAddress);
		const connectionType = item.connectionType ?? (isPrivateMac ? 'wifi' : 'unknown');
		const connectionConfidence = item.connectionConfidence ?? (isPrivateMac ? 'inferred' : null);
		const ipAssignment = item.ipAssignment ?? 'unknown';
		const ipAssignmentConfidence = item.ipAssignmentConfidence ?? null;

		return {
			ip: item.ip || null,
			macAddress: isRoutedNoMac ? null : item.macAddress.toUpperCase(),
			ouiPrefix: isRoutedNoMac ? null : getOuiPrefix(item.macAddress),
			routedL3: isRoutedNoMac,
			isPrivateMac,
			online: item.online !== false,
			hostname: item.hostname || null,
			vendorHint: item.vendorHint || null,
			deviceTypeHint: item.deviceTypeHint || null,
			osHint: item.osHint || null,
			osVersionHint: item.osVersionHint || null,
			consolePlatformHint: item.consolePlatformHint || null,
			nowPlayingHint: item.nowPlayingHint || null,
			connectionType,
			connectionConfidence,
			ssid: item.ssid || null,
			ipAssignment,
			ipAssignmentConfidence,
			dhcpServerIp: item.dhcpServerIp || null,
			kind: item.kind,
			source: item.source,
			latencyMs: item.latencyMs ?? null,
			alreadySaved: Boolean(item.alreadySaved),
			openPorts,
			httpTitles,
			services,
		};
	});

	return {
		schema: 'xernerx-pulse-network-scan/v1',
		exportedAt: new Date().toISOString(),
		site: meta?.siteName || null,
		subnet: meta?.subnet || null,
		scannerHost: meta?.scannerHost
			? {
					ip: meta.scannerHost.ip || null,
					gatewayIp: meta.scannerHost.gatewayIp || null,
					dhcpServerIp: meta.scannerHost.dhcpServerIp || null,
					connectionType: meta.scannerHost.connectionType || 'unknown',
					ssid: meta.scannerHost.ssid || null,
					ipAssignment: meta.scannerHost.ipAssignment || 'unknown',
				}
			: null,
		purpose:
			'Identify each LAN device (brand, model, role, OS, connection medium, DHCP vs static likelihood, and recommended Pulse deviceType) using IP, MAC OUI prefix, randomized-MAC flag, hostname, connection/DHCP signals, open ports, and HTTP titles. Note: connectionType/ipAssignment with confidence "verified" comes directly from the remote OS (Pulse Beacon); "inferred" comes from hardware/gateway/private-MAC heuristics; "unknown" means it cannot be observed directly over L2/L3 without router DHCP lease table access. Entries with online=false (source="saved-offline") are previously known devices on this site that did not respond during the scan.',
		summary: {
			total: devices.length,
			online: devices.filter((d) => d.online).length,
			offlineKnown: devices.filter((d) => !d.online).length,
			saved: devices.filter((d) => d.alreadySaved).length,
			unsaved: devices.filter((d) => !d.alreadySaved).length,
			managedPulseApps: devices.filter((d) => d.kind === 'managed').length,
			privateRandomizedMacs: devices.filter((d) => d.isPrivateMac).length,
			ethernetDevices: devices.filter((d) => d.connectionType === 'ethernet').length,
			wifiDevices: devices.filter((d) => d.connectionType === 'wifi').length,
			dhcpVerified: devices.filter((d) => d.ipAssignment === 'dhcp').length,
			staticDetected: devices.filter((d) => d.ipAssignment === 'static').length,
		},
		devices,
	};
}

function formatLinkLabel(value: string, confidence: string | null): string {
	if (!value || value === 'unknown') return 'Unknown';
	const nice = value === 'wifi' ? 'Wi-Fi' : value === 'ethernet' ? 'Ethernet' : value === 'dhcp' ? 'DHCP' : value === 'static' ? 'Static' : value;
	return confidence ? `${nice} (${confidence})` : nice;
}

export function buildAiScanExportMarkdown(results: DiscoveredLanDevice[], meta?: { siteName?: string; subnet?: string; scannerHost?: ScanExportScannerContext }): string {
	const payload = buildAiScanExportPayload(results, meta);
	const esc = (val: string | null | undefined) => (val ? val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ') : '-');
	const scannerLine = payload.scannerHost
		? `Scanner Host: \`${payload.scannerHost.ip || '?'}\` (${formatLinkLabel(payload.scannerHost.connectionType, 'verified')}, ${formatLinkLabel(payload.scannerHost.ipAssignment, 'verified')})${payload.scannerHost.gatewayIp ? ` | Gateway: \`${payload.scannerHost.gatewayIp}\`` : ''}${payload.scannerHost.dhcpServerIp ? ` | DHCP Server: \`${payload.scannerHost.dhcpServerIp}\`` : ''}`
		: null;
	const lines: string[] = [
		`# Xernerx Pulse Network Scan${payload.site ? ` — ${payload.site}` : ''}`,
		`Exported: ${payload.exportedAt}${payload.subnet ? ` | Subnet: \`${payload.subnet}\`` : ''} | Devices: ${payload.summary.total} (${payload.summary.unsaved} unsaved)`,
		...(scannerLine ? [scannerLine] : []),
		'',
		'> Use IP, MAC OUI prefix, private-MAC flag, connection type, DHCP/static status, hostname, open ports, and HTTP titles below to identify each device (brand, likely model, role, OS, and suggested Pulse deviceType).',
		'',
		'| Status | IP | MAC (OUI) | Private MAC | Connection | IP / DHCP | Hostname | Vendor Hint | Type Hint | OS Hint | Open Ports & Services | HTTP Title | Saved |',
		'| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
	];

	for (const d of payload.devices) {
		const svcText = d.services.length > 0 ? d.services.map((s) => `${s.label}:${s.port}`).join(', ') : '-';
		const osText = [d.osHint, d.osVersionHint].filter(Boolean).join(' / ') || '-';
		const connText = formatLinkLabel(d.connectionType, d.connectionConfidence) + (d.ssid ? ` [${d.ssid}]` : '');
		const dhcpText = formatLinkLabel(d.ipAssignment, d.ipAssignmentConfidence);
		const macCell = d.macAddress ? `\`${esc(d.macAddress)}\` (\`${d.ouiPrefix}\`)` : 'Routed (L3)';
		lines.push(
			`| ${d.online ? 'Online' : 'Offline'} | ${esc(d.ip)} | ${macCell} | ${d.isPrivateMac ? 'Yes' : 'No'} | ${esc(connText)} | ${esc(dhcpText)} | ${esc(d.hostname)} | ${esc(d.vendorHint)} | ${esc(d.deviceTypeHint)} | ${esc(osText)} | ${esc(svcText)} | ${esc(d.httpTitles.join(' ; '))} | ${d.alreadySaved ? 'Yes' : 'No'} |`
		);
	}

	return lines.join('\n') + '\n';
}

export function buildScanExportCsv(results: DiscoveredLanDevice[], meta?: { siteName?: string; subnet?: string; scannerHost?: ScanExportScannerContext }): string {
	const payload = buildAiScanExportPayload(results, meta);
	const csvCell = (val: unknown) => {
		const s = val === null || val === undefined ? '' : String(val);
		return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	const header = [
		'online',
		'ip',
		'macAddress',
		'ouiPrefix',
		'isPrivateMac',
		'connectionType',
		'connectionConfidence',
		'ssid',
		'ipAssignment',
		'ipAssignmentConfidence',
		'dhcpServerIp',
		'hostname',
		'vendorHint',
		'deviceTypeHint',
		'osHint',
		'osVersionHint',
		'kind',
		'source',
		'latencyMs',
		'openPorts',
		'httpTitles',
		'services',
		'alreadySaved',
	];
	const rows = [header.join(',')];
	for (const d of payload.devices) {
		rows.push(
			[
				d.online,
				d.ip ?? '',
				d.macAddress ?? '',
				d.ouiPrefix ?? '',
				d.isPrivateMac,
				d.connectionType,
				d.connectionConfidence ?? '',
				d.ssid ?? '',
				d.ipAssignment,
				d.ipAssignmentConfidence ?? '',
				d.dhcpServerIp ?? '',
				d.hostname ?? '',
				d.vendorHint ?? '',
				d.deviceTypeHint ?? '',
				d.osHint ?? '',
				d.osVersionHint ?? '',
				d.kind,
				d.source,
				d.latencyMs ?? '',
				d.openPorts.join(';'),
				d.httpTitles.join(' | '),
				d.services.map((s) => `${s.label}:${s.port}`).join(';'),
				d.alreadySaved,
			]
				.map(csvCell)
				.join(',')
		);
	}
	return rows.join('\n') + '\n';
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
	const blob = new Blob([content], { type: mimeType });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		try {
			const area = document.createElement('textarea');
			area.value = text;
			area.style.position = 'fixed';
			area.style.opacity = '0';
			document.body.appendChild(area);
			area.select();
			const ok = document.execCommand('copy');
			document.body.removeChild(area);
			return ok;
		} catch {
			return false;
		}
	}
}

export function ScanExportButton({ results, siteName, subnet, scannerHost, onFeedback, t }: ScanExportButtonProps) {
	const safeSlug = useMemo(() => {
		const slug = (siteName || 'network')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
		const date = new Date().toISOString().slice(0, 10);
		return `pulse-scan-${slug || 'network'}-${date}`;
	}, [siteName]);

	const options = useMemo<SelectorOption<string>[]>(
		() => [
			{
				value: 'copy-json',
				label: t('scanner.exportCopyJson'),
				hint: '.json',
				icon: <Copy className="h-3.5 w-3.5" />,
				onSelect: () => {
					const json = JSON.stringify(buildAiScanExportPayload(results, { siteName, subnet, scannerHost }), null, 2);
					void copyText(json).then((ok) => {
						onFeedback?.(ok ? 'ok' : 'err', ok ? t('scanner.exportCopied', { count: results.length, format: 'JSON' }) : t('scanner.exportCopyFailed'));
					});
				},
			},
			{
				value: 'copy-md',
				label: t('scanner.exportCopyMarkdown'),
				hint: '.md',
				icon: <FileText className="h-3.5 w-3.5" />,
				onSelect: () => {
					const md = buildAiScanExportMarkdown(results, { siteName, subnet, scannerHost });
					void copyText(md).then((ok) => {
						onFeedback?.(ok ? 'ok' : 'err', ok ? t('scanner.exportCopied', { count: results.length, format: 'Markdown' }) : t('scanner.exportCopyFailed'));
					});
				},
			},
			{
				value: 'download-json',
				label: t('scanner.exportDownloadJson'),
				hint: '.json',
				divider: true,
				icon: <FileCode2 className="h-3.5 w-3.5" />,
				onSelect: () => {
					const json = JSON.stringify(buildAiScanExportPayload(results, { siteName, subnet, scannerHost }), null, 2);
					triggerFileDownload(json, `${safeSlug}.json`, 'application/json;charset=utf-8');
					onFeedback?.('ok', t('scanner.exportDownloaded', { filename: `${safeSlug}.json` }));
				},
			},
			{
				value: 'download-csv',
				label: t('scanner.exportDownloadCsv'),
				hint: '.csv',
				icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
				onSelect: () => {
					const csv = buildScanExportCsv(results, { siteName, subnet, scannerHost });
					triggerFileDownload(csv, `${safeSlug}.csv`, 'text/csv;charset=utf-8');
					onFeedback?.('ok', t('scanner.exportDownloaded', { filename: `${safeSlug}.csv` }));
				},
			},
		],
		[onFeedback, results, safeSlug, scannerHost, siteName, subnet, t]
	);

	if (results.length === 0) return null;

	return (
		<Selector
			variant="menu"
			size="sm"
			inline
			placeholder={t('scanner.exportBtn')}
			menuTitle={t('scanner.exportMenuTitle', { count: results.length })}
			options={options}
		/>
	);
}
