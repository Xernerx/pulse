/** @format */

import type { PanelServer } from '@xernerx/pulse-shared';
import type { LocalPanelServer } from '../../session';

export interface CombinedServerItem {
	id: string;
	kind: 'cloud' | 'local';
	name: string;
	subtitle: string;
	directUrl?: string;
	online: boolean;
	osVersion?: string;
	cpuPercent?: number;
	ramPercent?: number;
	diskPercent?: number;
	containersLabel?: string;
	cloudServer?: PanelServer;
	localServer?: LocalPanelServer;
}

export interface RemoteProject {
	id: string;
	name: string;
	slug: string;
	description?: string;
	servicesCount?: number;
	runningServicesCount?: number;
}

export interface RemoteService {
	id: string;
	projectId: string;
	name: string;
	slug: string;
	kind: string;
	containerName?: string;
	image?: string;
	repoUrl?: string;
	branch?: string;
	lastDeploymentStatus?: string;
	lastDeploymentId?: string;
	envCount?: number;
	ports?: Array<{ hostPort: number; containerPort: number; protocol?: 'tcp' | 'udp' }>;
}

export interface RemoteContainer {
	id: string;
	shortId: string;
	name: string;
	image: string;
	state: string;
	status: string;
}

export interface RemoteContainerStats {
	cpuPercent?: number;
	memoryUsageBytes?: number;
	memoryLimitBytes?: number;
	memoryPercent?: number;
	netRxBytes?: number;
	netTxBytes?: number;
}

export interface HostMetricsSnapshot {
	cores: number;
	loadAvg?: [number, number, number];
	current: {
		cpuPercent: number;
		memPercent: number;
		memUsedBytes: number;
		memTotalBytes: number;
		diskPercent: number;
		diskUsedBytes: number;
		diskTotalBytes: number;
		netRxBytesPerSec?: number;
		netTxBytesPerSec?: number;
	};
}

export interface ServerSystemInfo {
	version?: string;
	host?: {
		hostname?: string;
		platform?: string;
		arch?: string;
		release?: string;
		uptimeSeconds?: number;
		cpus?: number;
		loadAvg?: number[];
		memoryTotalBytes?: number;
		memoryUsedBytes?: number;
		memoryPercent?: number;
		panelPort?: number;
		headlessPort?: number;
	};
	docker?: {
		connected?: boolean;
		serverVersion?: string;
		containersRunning?: number;
		containersTotal?: number;
		imagesCount?: number;
	};
	pulse?: {
		linked?: boolean;
		connected?: boolean;
		apiBaseUrl?: string;
	};
	headless?: {
		state?: string;
		mode?: string;
		port?: number;
		lastError?: string;
	};
}

export interface PanelUpdateInfo {
	currentVersion: string;
	currentCommit?: string;
	latestCommit?: string;
	latestCommitMessage?: string;
	behindCount: number;
	updateAvailable: boolean;
	updating: boolean;
	branch?: string;
	canSelfUpdate: boolean;
	lastLog?: string;
	error?: string;
}

export interface CloudflareStatusSnapshot {
	configured: boolean;
	hasApiToken?: boolean;
	tunnelId?: string;
	tunnelName?: string;
	tunnelCnameTarget?: string;
	defaultZoneName?: string;
	exposePanelHost?: string;
	containerStatus?: string;
	activeDomainsCount?: number;
	directDnsEnabled?: boolean;
	effectivePublicIp?: string;
	lastSyncedAt?: string;
	lastError?: string;
}

export interface RemoteDomainEntry {
	id: string;
	serviceId: string;
	hostname: string;
	pathPrefix?: string;
	mode?: 'tunnel' | 'dns';
	protocol: string;
	containerPort: number;
	hostPort?: number;
	targetIp?: string;
	enabled: boolean;
	status?: string;
	srv?: { service: string; proto: string };
	projectName?: string;
	serviceName?: string;
}

export interface RemotePortEntry {
	kind: 'system' | 'service';
	hostPort: number;
	containerPort: number;
	protocol: 'tcp' | 'udp';
	label: string;
	projectName?: string;
	serviceName?: string;
	serviceId?: string;
	status?: string;
	conflict: boolean;
}

export interface RemotePanelHostEntry {
	hostname: string;
	port: number;
	mode?: 'tunnel' | 'external';
}

export interface RemoteEnvVar {
	id: string;
	key: string;
	value: string;
	masked: boolean;
	secret: boolean;
	scope: 'runtime' | 'build' | 'both';
	updatedAt?: string;
}

export interface RemoteDeployment {
	id: string;
	serviceId: string;
	status: string;
	trigger?: string;
	commitSha?: string;
	commitMessage?: string;
	createdAt: string;
	finishedAt?: string;
	durationMs?: number;
}

export interface RemoteDockerImage {
	id: string;
	repoTags?: string[];
	size?: number;
}

export interface RemoteDockerVolume {
	name: string;
	driver?: string;
}

export type PanelApiCaller = <T>(srv: CombinedServerItem, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', apiPath: string, body?: unknown) => Promise<T>;

export function formatBytesCompact(bytes?: number): string {
	if (!bytes || bytes <= 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let idx = 0;
	let val = bytes;
	while (val >= 1024 && idx < units.length - 1) {
		val /= 1024;
		idx += 1;
	}
	return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function formatCompactGb(bytes?: number): string {
	if (!bytes || bytes <= 0) return '0G';
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}G`;
}

export function formatRateCompact(bytesPerSec?: number): string {
	if (!bytesPerSec || bytesPerSec <= 0) return '0 B/s';
	if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
	if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
	return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatUptime(seconds?: number): string {
	if (!seconds || seconds <= 0) return '—';
	const d = Math.floor(seconds / 86400);
	const h = Math.floor((seconds % 86400) / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	if (d > 0) return `${d}d ${h}h`;
	if (h > 0) return `${h}h ${m}m`;
	return `${m}m`;
}

export function formatRelativeTime(iso?: string): string {
	if (!iso) return '—';
	const ts = Date.parse(iso);
	if (Number.isNaN(ts)) return iso;
	const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
	if (diffSec < 60) return `${diffSec}s geleden`;
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) return `${diffMin}m geleden`;
	const diffHr = Math.floor(diffMin / 60);
	if (diffHr < 24) return `${diffHr}u geleden`;
	return `${Math.floor(diffHr / 24)}d geleden`;
}
