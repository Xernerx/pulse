/** @format */

'use client';

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Device, DeviceOs, DeviceType, NetworkSite, PulseLocale, PulseTranslator } from '@xernerx/pulse-shared';
import { Badge, Button, Card, Input, Selector } from '@xernerx/react-ui';

export type DeviceStatusFilter = 'all' | 'online' | 'offline';
export type DeviceSortOption = 'default' | 'online' | 'name' | 'ip';

export interface DeviceFiltersState {
	siteIds: string[];
	status: DeviceStatusFilter;
	types: DeviceType[];
	oses: DeviceOs[];
	sort: DeviceSortOption;
}

export const DEFAULT_DEVICE_FILTERS: DeviceFiltersState = {
	siteIds: [],
	status: 'all',
	types: [],
	oses: [],
	sort: 'default',
};

const STORAGE_KEY = 'xernerx_pulse_device_filters_v1';

const VALID_STATUSES = new Set<string>(['all', 'online', 'offline']);
const VALID_SORTS = new Set<string>(['default', 'online', 'name', 'ip']);

function normalizeStringArray<T extends string>(val: unknown, legacySingle?: unknown): T[] {
	if (Array.isArray(val)) {
		return Array.from(new Set(val.filter((x): x is T => typeof x === 'string' && x.trim().length > 0 && x !== 'all')));
	}
	if (typeof legacySingle === 'string' && legacySingle.trim().length > 0 && legacySingle !== 'all') {
		return [legacySingle as T];
	}
	return [];
}

export function loadSavedDeviceFilters(storageKey = STORAGE_KEY): DeviceFiltersState {
	if (typeof window === 'undefined') return { ...DEFAULT_DEVICE_FILTERS };
	try {
		const raw = window.localStorage.getItem(storageKey);
		if (!raw) return { ...DEFAULT_DEVICE_FILTERS };
		const parsed = JSON.parse(raw) as Partial<DeviceFiltersState> & { siteId?: string; type?: string; os?: string };
		return {
			siteIds: normalizeStringArray<string>(parsed.siteIds, parsed.siteId),
			status: typeof parsed.status === 'string' && VALID_STATUSES.has(parsed.status) ? (parsed.status as DeviceStatusFilter) : 'all',
			types: normalizeStringArray<DeviceType>(parsed.types, parsed.type),
			oses: normalizeStringArray<DeviceOs>(parsed.oses, parsed.os),
			sort: typeof parsed.sort === 'string' && VALID_SORTS.has(parsed.sort) ? (parsed.sort as DeviceSortOption) : 'default',
		};
	} catch {
		return { ...DEFAULT_DEVICE_FILTERS };
	}
}

export function saveDeviceFilters(filters: DeviceFiltersState, storageKey = STORAGE_KEY): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(storageKey, JSON.stringify(filters));
	} catch {
		// ignore quota / privacy-mode storage errors
	}
}

export function hasActiveDeviceFilters(filters: DeviceFiltersState, searchQuery = ''): boolean {
	return (
		Boolean(searchQuery.trim()) ||
		filters.siteIds.length > 0 ||
		filters.status !== 'all' ||
		filters.types.length > 0 ||
		filters.oses.length > 0 ||
		filters.sort !== 'default'
	);
}

function ipToSortNum(ip?: string | null): number {
	if (!ip) return Number.MAX_SAFE_INTEGER;
	const parts = ip.trim().split('.').map((p) => Number.parseInt(p, 10));
	if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return Number.MAX_SAFE_INTEGER;
	return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

export function applyDeviceFilters(
	devices: Device[],
	filters: DeviceFiltersState,
	searchQuery: string,
	siteById: Map<string, NetworkSite>
): Device[] {
	const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const validSiteIds = siteById.size > 0 ? filters.siteIds.filter((id) => siteById.has(id)) : filters.siteIds;
	const siteSet = validSiteIds.length > 0 ? new Set(validSiteIds) : null;
	const typeSet = filters.types.length > 0 ? new Set(filters.types) : null;
	const osSet = filters.oses.length > 0 ? new Set(filters.oses) : null;

	const filtered = devices.filter((d) => {
		if (siteSet && !siteSet.has(d.siteId)) return false;
		if (filters.status === 'online' && !d.online) return false;
		if (filters.status === 'offline' && d.online) return false;
		if (typeSet && !typeSet.has(d.deviceType)) return false;
		if (osSet && !osSet.has(d.os)) return false;

		if (tokens.length === 0) return true;
		const siteName = (siteById.get(d.siteId)?.name || '').toLowerCase();
		return tokens.every((tok) => {
			if (tok.startsWith('site:')) return siteName.includes(tok.slice(5));
			if (tok.startsWith('type:')) return d.deviceType.toLowerCase().includes(tok.slice(5));
			if (tok.startsWith('os:')) return `${d.os} ${d.osVersion || ''}`.toLowerCase().includes(tok.slice(3));
			const hay = `${d.name} ${d.hostname || ''} ${d.macAddress} ${d.lanIp || ''} ${d.tailscaleIp || ''} ${d.os} ${d.osVersion || ''} ${d.deviceType} ${siteName}`.toLowerCase();
			return hay.includes(tok);
		});
	});

	if (filters.sort === 'name') {
		return [...filtered].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
	}
	if (filters.sort === 'ip') {
		return [...filtered].sort((a, b) => ipToSortNum(a.lanIp || a.tailscaleIp) - ipToSortNum(b.lanIp || b.tailscaleIp) || a.name.localeCompare(b.name));
	}
	if (filters.sort === 'online') {
		return [...filtered].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
	}
	return filtered;
}

export interface DeviceFilterBarProps {
	devices: Device[];
	visibleCount: number;
	sites: NetworkSite[];
	filters: DeviceFiltersState;
	searchQuery: string;
	onFiltersChange: (next: DeviceFiltersState) => void;
	onSearchChange: (next: string) => void;
	onReset: () => void;
	deviceTypeLabels: Record<DeviceType, string>;
	osLabels: Record<DeviceOs, string>;
	locale: PulseLocale;
	t: PulseTranslator;
}

export function DeviceFilterBar({
	devices,
	visibleCount,
	sites,
	filters,
	searchQuery,
	onFiltersChange,
	onSearchChange,
	onReset,
	deviceTypeLabels,
	osLabels,
	locale,
	t,
}: DeviceFilterBarProps) {
	const isNl = locale === 'nl';
	const active = hasActiveDeviceFilters(filters, searchQuery);

	const { siteOptions, statusOptions, typeOptions, osOptions, sortOptions } = useMemo(() => {
		const onlineCount = devices.filter((d) => d.online).length;
		const offlineCount = devices.length - onlineCount;

		const siteCounts = new Map<string, number>();
		const typeCounts = new Map<DeviceType, number>();
		const osCounts = new Map<DeviceOs, number>();

		for (const d of devices) {
			siteCounts.set(d.siteId, (siteCounts.get(d.siteId) ?? 0) + 1);
			typeCounts.set(d.deviceType, (typeCounts.get(d.deviceType) ?? 0) + 1);
			osCounts.set(d.os, (osCounts.get(d.os) ?? 0) + 1);
		}

		const sOpts = sites.map((s) => ({
			value: s.id,
			label: `${s.name} (${siteCounts.get(s.id) ?? 0})`,
		}));

		const stOpts: Array<{ value: DeviceStatusFilter; label: string }> = [
			{ value: 'all', label: isNl ? 'Alle statussen' : 'All statuses' },
			{ value: 'online', label: `${t('common.online')} (${onlineCount})` },
			{ value: 'offline', label: `${t('common.offline')} (${offlineCount})` },
		];

		const presentTypes = Array.from(typeCounts.keys()).sort((a, b) => (deviceTypeLabels[a] || a).localeCompare(deviceTypeLabels[b] || b));
		const tOpts = presentTypes.map((tp) => ({
			value: tp,
			label: `${deviceTypeLabels[tp] || tp} (${typeCounts.get(tp) ?? 0})`,
		}));

		const presentOs = Array.from(osCounts.keys()).sort((a, b) => (osLabels[a] || a).localeCompare(osLabels[b] || b));
		const oOpts = presentOs.map((o) => ({
			value: o,
			label: `${osLabels[o] || o} (${osCounts.get(o) ?? 0})`,
		}));

		const soOpts: Array<{ value: DeviceSortOption; label: string }> = [
			{ value: 'default', label: isNl ? 'Standaard' : 'Default' },
			{ value: 'online', label: isNl ? 'Online eerst' : 'Online first' },
			{ value: 'name', label: isNl ? 'Naam (A–Z)' : 'Name (A–Z)' },
			{ value: 'ip', label: isNl ? 'IP-adres' : 'IP address' },
		];

		return {
			siteOptions: sOpts,
			statusOptions: stOpts,
			typeOptions: tOpts,
			osOptions: oOpts,
			sortOptions: soOpts,
		};
	}, [devices, sites, deviceTypeLabels, osLabels, isNl, t]);

	const validSiteIds = useMemo(() => {
		const ids = new Set(sites.map((s) => s.id));
		return filters.siteIds.filter((id) => ids.has(id));
	}, [filters.siteIds, sites]);

	const validTypes = useMemo(() => {
		const set = new Set(typeOptions.map((o) => o.value));
		return filters.types.filter((tp) => set.has(tp));
	}, [filters.types, typeOptions]);

	const validOses = useMemo(() => {
		const set = new Set(osOptions.map((o) => o.value));
		return filters.oses.filter((o) => set.has(o));
	}, [filters.oses, osOptions]);

	return (
		<Card size="sm" className="flex flex-wrap items-center justify-between gap-2.5">
			<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
				<div className="min-w-[200px] flex-1 sm:max-w-[300px]">
					<Input
						size="sm"
						variant="search"
						clearable
						value={searchQuery}
						onChange={(e) => onSearchChange(e.target.value)}
						placeholder={t('modal.searchCloudPlaceholder')}
						aria-label={t('common.search')}
					/>
				</div>

				{sites.length > 1 && (
					<div className="min-w-[165px] max-w-[240px] shrink-0">
						<Selector
							variant="multi"
							size="sm"
							clearable
							placeholder={isNl ? 'Alle netwerken' : 'All networks'}
							value={validSiteIds}
							options={siteOptions}
							onChange={(vals) => onFiltersChange({ ...filters, siteIds: vals })}
						/>
					</div>
				)}

				<div className="w-[140px] shrink-0">
					<Selector
						size="sm"
						value={filters.status}
						options={statusOptions}
						onChange={(val) => onFiltersChange({ ...filters, status: val as DeviceStatusFilter })}
					/>
				</div>

				{typeOptions.length > 1 && (
					<div className="min-w-[165px] max-w-[240px] shrink-0">
						<Selector
							variant="multi"
							size="sm"
							clearable
							placeholder={isNl ? 'Alle types' : 'All types'}
							value={validTypes}
							options={typeOptions}
							onChange={(vals) => onFiltersChange({ ...filters, types: vals as DeviceType[] })}
						/>
					</div>
				)}

				{osOptions.length > 1 && (
					<div className="min-w-[145px] max-w-[220px] shrink-0">
						<Selector
							variant="multi"
							size="sm"
							clearable
							placeholder={isNl ? 'Alle OS' : 'All OS'}
							value={validOses}
							options={osOptions}
							onChange={(vals) => onFiltersChange({ ...filters, oses: vals as DeviceOs[] })}
						/>
					</div>
				)}

				<div className="w-[135px] shrink-0">
					<Selector
						size="sm"
						value={filters.sort}
						options={sortOptions}
						onChange={(val) => onFiltersChange({ ...filters, sort: val as DeviceSortOption })}
					/>
				</div>
			</div>

			<div className="flex shrink-0 items-center gap-2">
				<Badge size="sm" variant={active ? 'accent' : 'muted'} className="font-mono">
					{active ? `${visibleCount} / ${devices.length}` : `${devices.length}`}
				</Badge>
				{active && (
					<Button size="sm" variant="secondary" ghost onClick={onReset} title={isNl ? 'Filters wissen' : 'Reset filters'}>
						<RotateCcw className="h-3.5 w-3.5" />
						<span>{isNl ? 'Reset' : 'Reset'}</span>
					</Button>
				)}
			</div>
		</Card>
	);
}
