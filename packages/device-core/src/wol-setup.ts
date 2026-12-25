import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { getPrimaryNetworkInfo } from './telemetry.js';

const execFileAsync = promisify(execFile);

export interface WindowsWolStatus {
	supported: boolean;
	adapterName?: string;
	adapterDescription?: string;
	macAddress?: string;
	lanIp?: string;
	broadcastIp?: string;
	wakeOnMagicPacketEnabled: boolean | null;
	fastStartupDisabled: boolean | null;
	biosChecklist: string[];
	details?: string;
}

const BIOS_CHECKLIST = [
	'Open UEFI/BIOS during boot (Del / F2)',
	'Enable "Wake on PCI-E" / "Power On By PCI-E" / "Wake on LAN"',
	'Disable "ErP Ready" (S4+S5) so the Ethernet NIC stays powered while off',
];

/**
 * Reads the current Windows Ethernet NIC Wake-on-LAN & Fast Startup configuration.
 */
export async function getWindowsWolStatus(): Promise<WindowsWolStatus> {
	const netInfo = getPrimaryNetworkInfo();

	if (os.platform() !== 'win32') {
		return {
			supported: false,
			adapterName: netInfo?.interfaceName,
			macAddress: netInfo?.macAddress,
			lanIp: netInfo?.lanIp,
			broadcastIp: netInfo?.broadcastIp,
			wakeOnMagicPacketEnabled: null,
			fastStartupDisabled: null,
			biosChecklist: BIOS_CHECKLIST,
			details: 'Automatic WOL OS configuration is only available on Windows.',
		};
	}

	const psScript = `
$adapter = Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' } | Sort-Object -Property LinkSpeed -Descending | Select-Object -First 1
$wolProp = $null
if ($adapter) {
  $wolProp = Get-NetAdapterAdvancedProperty -Name $adapter.Name -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'Wake on Magic Packet' -or $_.RegistryKeyword -match 'WakeOnMagicPacket' } | Select-Object -First 1
}
$hiber = $null
try {
  $hiber = (Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power' -Name 'HiberbootEnabled' -ErrorAction Stop).HiberbootEnabled
} catch {}
[PSCustomObject]@{
  AdapterName = if ($adapter) { $adapter.Name } else { $null }
  AdapterDescription = if ($adapter) { $adapter.InterfaceDescription } else { $null }
  WolDisplayValue = if ($wolProp) { $wolProp.DisplayValue } else { $null }
  WolRegistryValue = if ($wolProp) { ($wolProp.RegistryValue -join ',') } else { $null }
  HiberbootEnabled = $hiber
} | ConvertTo-Json -Compress
`;

	try {
		const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 8000 });
		const parsed = JSON.parse(stdout.trim() || '{}') as {
			AdapterName?: string | null;
			AdapterDescription?: string | null;
			WolDisplayValue?: string | null;
			WolRegistryValue?: string | null;
			HiberbootEnabled?: number | null;
		};

		const wolVal = String(parsed.WolDisplayValue ?? '').toLowerCase();
		const wolEnabled = parsed.WolDisplayValue != null ? wolVal.includes('enable') || parsed.WolRegistryValue === '1' : null;

		const fastStartupDisabled = typeof parsed.HiberbootEnabled === 'number' ? parsed.HiberbootEnabled === 0 : null;

		return {
			supported: true,
			adapterName: parsed.AdapterName ?? netInfo?.interfaceName,
			adapterDescription: parsed.AdapterDescription ?? undefined,
			macAddress: netInfo?.macAddress,
			lanIp: netInfo?.lanIp,
			broadcastIp: netInfo?.broadcastIp,
			wakeOnMagicPacketEnabled: wolEnabled,
			fastStartupDisabled,
			biosChecklist: BIOS_CHECKLIST,
		};
	} catch (err) {
		return {
			supported: true,
			adapterName: netInfo?.interfaceName,
			macAddress: netInfo?.macAddress,
			lanIp: netInfo?.lanIp,
			broadcastIp: netInfo?.broadcastIp,
			wakeOnMagicPacketEnabled: null,
			fastStartupDisabled: null,
			biosChecklist: BIOS_CHECKLIST,
			details: err instanceof Error ? err.message : 'Unable to query Windows NIC properties',
		};
	}
}

/**
 * Triggers a single elevated UAC prompt on Windows to enable Wake on Magic Packet
 * on active physical adapters and disable Windows Fast Startup (HiberbootEnabled = 0).
 */
export async function configureWindowsWol(): Promise<{
	ok: boolean;
	status: WindowsWolStatus;
	error?: string;
}> {
	if (os.platform() !== 'win32') {
		const status = await getWindowsWolStatus();
		return { ok: false, status, error: 'Only supported on Windows' };
	}

	const elevatedInner = [
		"$adapters = Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' }",
		'foreach ($a in $adapters) {',
		"  $props = Get-NetAdapterAdvancedProperty -Name $a.Name -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'Wake on Magic Packet' -or $_.RegistryKeyword -match 'WakeOnMagicPacket' }",
		'  foreach ($p in $props) { Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $p.RegistryKeyword -RegistryValue 1 -ErrorAction SilentlyContinue }',
		'  Enable-NetAdapterPowerManagement -Name $a.Name -WakeOnMagicPacket -ErrorAction SilentlyContinue',
		'}',
		"Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power' -Name 'HiberbootEnabled' -Value 0 -Type DWord -ErrorAction SilentlyContinue",
	].join('; ');

	const encoded = Buffer.from(elevatedInner, 'utf16le').toString('base64');
	const launcher = `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'`;

	try {
		await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', launcher], { timeout: 60_000 });
		const status = await getWindowsWolStatus();
		return {
			ok: Boolean(status.wakeOnMagicPacketEnabled !== false && status.fastStartupDisabled !== false),
			status,
		};
	} catch (err) {
		const status = await getWindowsWolStatus();
		return {
			ok: false,
			status,
			error: err instanceof Error ? err.message : 'UAC elevation cancelled or failed',
		};
	}
}

const DEFAULT_RUN_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const DEFAULT_APP_NAME = 'XernerxPulse';

export interface WindowsAutostartConfig {
	enabled: boolean;
	startHidden: boolean;
}

export async function getWindowsAutostartConfig(appName = DEFAULT_APP_NAME): Promise<WindowsAutostartConfig> {
	if (os.platform() !== 'win32') return { enabled: false, startHidden: true };
	try {
		const { stdout } = await execFileAsync(
			'powershell.exe',
			['-NoProfile', '-NonInteractive', '-Command', `(Get-ItemProperty -Path '${DEFAULT_RUN_KEY}' -Name '${appName}' -ErrorAction SilentlyContinue).'${appName}'`],
			{ timeout: 5000 }
		);
		const val = stdout.trim();
		if (!val) return { enabled: false, startHidden: true };
		return {
			enabled: true,
			startHidden: val.includes('--hidden'),
		};
	} catch {
		return { enabled: false, startHidden: true };
	}
}

export async function getWindowsAutostartStatus(appName = DEFAULT_APP_NAME): Promise<boolean> {
	const cfg = await getWindowsAutostartConfig(appName);
	return cfg.enabled;
}

export async function setWindowsAutostart(
	enabled: boolean,
	executablePath: string,
	options?: { startHidden?: boolean; appName?: string } | string
): Promise<{ ok: boolean; enabled: boolean; startHidden: boolean; error?: string }> {
	const appName = typeof options === 'string' ? options : (options?.appName ?? DEFAULT_APP_NAME);
	const startHidden = typeof options === 'string' ? true : (options?.startHidden ?? true);

	if (os.platform() !== 'win32') {
		return { ok: false, enabled: false, startHidden, error: 'Autostart registry helper is Windows-only' };
	}

	const escapedPath = executablePath.replace(/'/g, "''");
	const launchValue = startHidden ? `"${escapedPath}" --hidden` : `"${escapedPath}"`;
	const cmd = enabled
		? `Set-ItemProperty -Path '${DEFAULT_RUN_KEY}' -Name '${appName}' -Value '${launchValue}'`
		: `Remove-ItemProperty -Path '${DEFAULT_RUN_KEY}' -Name '${appName}' -ErrorAction SilentlyContinue`;

	try {
		await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
			timeout: 5000,
		});
		const active = await getWindowsAutostartConfig(appName);
		return { ok: true, enabled: active.enabled, startHidden: enabled ? active.startHidden : startHidden };
	} catch (err) {
		return {
			ok: false,
			enabled: false,
			startHidden,
			error: err instanceof Error ? err.message : 'Failed to update Windows autostart',
		};
	}
}
