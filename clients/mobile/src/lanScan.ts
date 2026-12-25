/** @format */

import type { DeviceOs, DeviceType } from '@xernerx/pulse-shared';

export interface LocalWifiHost {
	ip: string;
	port: number;
	ports: number[];
	label: string;
	latencyMs: number;
	confirmedHttp: boolean;
	osHint?: DeviceOs;
	deviceTypeHint?: DeviceType;
}

export interface LocalWifiScanOptions {
	subnetPrefix: string; // e.g. "192.168.1"
	signal?: AbortSignal;
	timeoutMs?: number;
	concurrency?: number;
	onProgress?: (scanned: number, total: number) => void;
	onFound?: (host: LocalWifiHost) => void;
}

interface ProbeSpec {
	port: number;
	path: string;
	label: string;
}

// Safe HTTP-speaking LAN ports probed in parallel per IP:
// - 5357: Windows WSDAPI (Microsoft-HTTPAPI/2.0) — open by default on Windows 10/11 PCs even when port 80 is firewalled
// - 80:   Routers, NAS, web servers, Linux/IoT devices (and fast TCP RST on many non-firewalled Linux/macOS hosts)
// - 4000: Xernerx Pulse Cloud / Hub
const PARALLEL_PROBES: ProbeSpec[] = [
	{ port: 5357, path: '/', label: 'Windows PC' },
	{ port: 80, path: '/', label: 'Web / Netwerk' },
	{ port: 4000, path: '/api/health', label: 'Xernerx Pulse' },
];

const EXTRA_PROBES: ProbeSpec[] = [
	{ port: 8080, path: '/', label: 'Web (:8080)' },
	{ port: 5000, path: '/', label: 'Pulse Relay (:5000)' },
];

export function normalizeSubnetPrefix(input: string): string | null {
	const cleaned = input.trim().replace(/\.$/, '');
	const parts = cleaned.split('.').map((p) => Number(p));
	if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
		return `${parts[0]}.${parts[1]}.${parts[2]}`;
	}
	if (parts.length === 3 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
		return `${parts[0]}.${parts[1]}.${parts[2]}`;
	}
	return null;
}

export function inferDefaultSubnet(ips: Array<string | undefined | null>): string {
	for (const raw of ips) {
		if (!raw) continue;
		const match = raw.match(/(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}/);
		if (match) {
			const prefix = normalizeSubnetPrefix(match[1]);
			if (prefix && !prefix.startsWith('127.') && !prefix.startsWith('100.')) {
				return prefix;
			}
		}
	}
	return '192.168.1';
}

interface ProbeOutcome {
	port: number;
	kind: 'http' | 'refused' | 'timeout';
	latencyMs: number;
	status?: number;
	serverHeader?: string | null;
}

async function probeHttpEndpoint(ip: string, port: number, path: string, timeoutMs: number, parentSignal?: AbortSignal): Promise<ProbeOutcome> {
	const controller = new AbortController();
	const onParentAbort = () => controller.abort();
	if (parentSignal) {
		if (parentSignal.aborted) return { port, kind: 'timeout', latencyMs: 0 };
		parentSignal.addEventListener('abort', onParentAbort, { once: true });
	}

	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, timeoutMs);

	const startedAt = Date.now();
	try {
		const res = await fetch(`http://${ip}:${port}${path}`, {
			method: 'GET',
			signal: controller.signal,
		});
		return {
			port,
			kind: 'http',
			latencyMs: Math.max(1, Date.now() - startedAt),
			status: res.status,
			serverHeader: res.headers?.get?.('server') ?? null,
		};
	} catch {
		const elapsed = Math.max(1, Date.now() - startedAt);
		if (timedOut || parentSignal?.aborted) {
			return { port, kind: 'timeout', latencyMs: elapsed };
		}
		return { port, kind: 'refused', latencyMs: elapsed };
	} finally {
		clearTimeout(timer);
		parentSignal?.removeEventListener('abort', onParentAbort);
	}
}

async function probeHost(ip: string, timeoutMs: number, signal?: AbortSignal): Promise<{ host: LocalWifiHost | null; allRefusedFast: boolean }> {
	const results = await Promise.all(PARALLEL_PROBES.map((spec) => probeHttpEndpoint(ip, spec.port, spec.path, timeoutMs, signal)));
	if (signal?.aborted) return { host: null, allRefusedFast: false };

	const httpHits = results.filter((r) => r.kind === 'http');
	const refusedHits = results.filter((r) => r.kind === 'refused');

	if (httpHits.length > 0) {
		const ports = httpHits.map((h) => h.port);
		const minLatency = Math.min(...httpHits.map((h) => h.latencyMs));
		const isWindows = ports.includes(5357) || httpHits.some((h) => (h.serverHeader || '').toLowerCase().includes('microsoft-httpapi'));
		const hasPulse = ports.includes(4000);
		const hasWeb = ports.includes(80);

		const labels: string[] = [];
		if (isWindows) labels.push('Windows PC');
		if (hasPulse) labels.push('Pulse (:4000)');
		if (hasWeb && !isWindows) labels.push('Web / Router (:80)');
		else if (hasWeb && isWindows) labels.push('HTTP (:80)');

		return {
			host: {
				ip,
				port: ports[0],
				ports,
				label: labels.join(' • ') || `Actief (:${ports[0]})`,
				latencyMs: minLatency,
				confirmedHttp: true,
				osHint: isWindows ? 'windows' : undefined,
				deviceTypeHint: isWindows ? 'workstation' : undefined,
			},
			allRefusedFast: false,
		};
	}

	if (refusedHits.length > 0) {
		// Host actively sent TCP RST (typical for Linux/macOS/non-firewalled LAN hosts without port 80)
		// Check secondary HTTP ports briefly before labeling as generic active host
		const extraResults = await Promise.all(EXTRA_PROBES.map((spec) => probeHttpEndpoint(ip, spec.port, spec.path, Math.min(timeoutMs, 320), signal)));
		if (signal?.aborted) return { host: null, allRefusedFast: false };

		const extraHttp = extraResults.filter((r) => r.kind === 'http');
		if (extraHttp.length > 0) {
			const ports = extraHttp.map((h) => h.port);
			return {
				host: {
					ip,
					port: ports[0],
					ports,
					label: ports.includes(5000) ? 'Pulse Relay (:5000)' : `Web (:${ports[0]})`,
					latencyMs: Math.min(...extraHttp.map((h) => h.latencyMs)),
					confirmedHttp: true,
				},
				allRefusedFast: false,
			};
		}

		const minRefusedMs = Math.min(...refusedHits.map((r) => r.latencyMs));
		const allFast = results.every((r) => r.kind === 'refused' && r.latencyMs < 20);
		return {
			host: {
				ip,
				port: refusedHits[0].port,
				ports: [],
				label: 'Actieve host op LAN',
				latencyMs: minRefusedMs,
				confirmedHttp: false,
			},
			allRefusedFast: allFast,
		};
	}

	return { host: null, allRefusedFast: false };
}

export async function scanLocalWifiSubnet(options: LocalWifiScanOptions): Promise<LocalWifiHost[]> {
	const prefix = normalizeSubnetPrefix(options.subnetPrefix);
	if (!prefix) {
		throw new Error('Ongeldig subnet (gebruik bijv. 192.168.1)');
	}

	const timeoutMs = options.timeoutMs ?? 550;
	const concurrency = options.concurrency ?? 16;
	const total = 254;
	const found: LocalWifiHost[] = [];
	let scanned = 0;
	let refuseDisabled = false;

	const ips = Array.from({ length: total }, (_, idx) => `${prefix}.${idx + 1}`);

	for (let offset = 0; offset < ips.length; offset += concurrency) {
		if (options.signal?.aborted) break;
		const batch = ips.slice(offset, offset + concurrency);
		const outcomes = await Promise.all(batch.map((ip) => probeHost(ip, timeoutMs, options.signal)));
		if (options.signal?.aborted) break;

		// Guard against offline / cleartext-blocked networks where every single IP rejects instantly
		const instantRejectCount = outcomes.filter((o) => o.allRefusedFast).length;
		if (offset === 0 && instantRejectCount >= Math.floor(batch.length * 0.85)) {
			refuseDisabled = true;
		}

		for (const item of outcomes) {
			if (!item.host) continue;
			if (!item.host.confirmedHttp && refuseDisabled) continue;
			found.push(item.host);
			options.onFound?.(item.host);
		}

		scanned = Math.min(total, offset + batch.length);
		options.onProgress?.(scanned, total);
	}

	return found;
}
