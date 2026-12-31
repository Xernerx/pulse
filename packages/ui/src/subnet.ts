/** @format */

export interface SubnetDeviceGroup<T> {
	subnet: string;
	devices: T[];
}

function ipv4ToUint(ip: string): number | null {
	const parts = ip.trim().split('.');
	if (parts.length !== 4) return null;
	let out = 0;
	for (const p of parts) {
		if (!/^\d{1,3}$/.test(p)) return null;
		const n = Number(p);
		if (!Number.isInteger(n) || n < 0 || n > 255) return null;
		out = out * 256 + n;
	}
	return out >>> 0;
}

export function extractIpv4Slash24(ip?: string | null): string | null {
	if (!ip) return null;
	const parts = ip.trim().split('.');
	if (parts.length !== 4) return null;
	const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
	if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
	return `${nums[0]}.${nums[1]}.${nums[2]}.0/24`;
}

export function groupDevicesBySubnet<
	T extends { lanIp?: string | null; telemetry?: { lanIp?: string; subnetCidr?: string } | null },
>(devices: T[], fallbackSubnet?: string | null): Array<SubnetDeviceGroup<T>> {
	if (devices.length === 0) return [];
	const buckets = new Map<string, T[]>();
	const fallback = fallbackSubnet?.trim() || null;

	for (const dev of devices) {
		const detected = extractIpv4Slash24(dev.lanIp) || extractIpv4Slash24(dev.telemetry?.lanIp) || dev.telemetry?.subnetCidr?.trim() || null;
		const key = detected || fallback || 'Other';
		const list = buckets.get(key) ?? [];
		list.push(dev);
		buckets.set(key, list);
	}

	const toSortKey = (cidr: string): number => {
		const base = cidr.split('/')[0] || '';
		const parsed = ipv4ToUint(base);
		return parsed === null ? Number.MAX_SAFE_INTEGER : parsed;
	};

	return Array.from(buckets.entries())
		.sort(([a], [b]) => toSortKey(a) - toSortKey(b) || a.localeCompare(b))
		.map(([subnet, list]) => ({ subnet, devices: list }));
}
