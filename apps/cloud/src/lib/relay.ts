import type { RelayDevicePresence, RelayDispatchRequest, RelayDispatchResponse, RelayPanelServerPresence } from '@xernerx/pulse-shared';

function getRelayConfig() {
	return {
		internalUrl: (process.env.RELAY_INTERNAL_URL || 'http://127.0.0.1:5000').replace(/\/+$/, ''),
		internalSecret: process.env.RELAY_INTERNAL_SECRET || 'xernerx-pulse-dev-internal-secret',
		publicWsUrl: process.env.NEXT_PUBLIC_RELAY_WS_URL || 'ws://127.0.0.1:5000',
	};
}

export function getPublicRelayWsUrl(): string {
	return getRelayConfig().publicWsUrl;
}

export async function fetchRelayPresence(userId: string): Promise<Map<string, RelayDevicePresence>> {
	const { internalUrl, internalSecret } = getRelayConfig();
	const map = new Map<string, RelayDevicePresence>();

	try {
		const res = await fetch(`${internalUrl}/internal/presence?userId=${encodeURIComponent(userId)}`, {
			headers: { 'x-relay-secret': internalSecret },
			signal: AbortSignal.timeout(2000),
		});
		if (!res.ok) return map;
		const json = (await res.json()) as { ok?: boolean; devices?: RelayDevicePresence[] };
		for (const dev of json.devices ?? []) {
			map.set(dev.deviceId, dev);
		}
	} catch {
		// Relay offline or unreachable: return empty presence map gracefully
	}

	return map;
}

export async function fetchRelayServerPresence(userId: string): Promise<Map<string, RelayPanelServerPresence>> {
	const { internalUrl, internalSecret } = getRelayConfig();
	const map = new Map<string, RelayPanelServerPresence>();

	try {
		const res = await fetch(`${internalUrl}/internal/presence?userId=${encodeURIComponent(userId)}`, {
			headers: { 'x-relay-secret': internalSecret },
			signal: AbortSignal.timeout(2000),
		});
		if (!res.ok) return map;
		const json = (await res.json()) as { ok?: boolean; servers?: RelayPanelServerPresence[] };
		for (const srv of json.servers ?? []) {
			map.set(srv.serverId, srv);
		}
	} catch {
		// Relay offline or unreachable: return empty presence map gracefully
	}

	return map;
}

export async function dispatchToRelay(payload: RelayDispatchRequest): Promise<{ status: number; body: RelayDispatchResponse }> {
	const { internalUrl, internalSecret } = getRelayConfig();
	const timeoutMs =
		payload.command === 'panel-rpc'
			? (payload.timeoutMs ?? 20_000) + 2_000
			: payload.command === 'scan' && payload.subnet
				? (payload.timeoutMs ?? 22_000) + 6_000
				: 12_000;

	try {
		const res = await fetch(`${internalUrl}/internal/dispatch`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-relay-secret': internalSecret,
			},
			body: JSON.stringify(payload),
			signal: AbortSignal.timeout(timeoutMs),
		});

		const body = (await res.json()) as RelayDispatchResponse;
		return { status: res.status, body };
	} catch (err) {
		return {
			status: 503,
			body: {
				ok: false,
				statusCode: 503,
				error: err instanceof Error ? `Relay service unreachable: ${err.message}` : 'Relay service unreachable',
			},
		};
	}
}
