import {
	type CreateDeviceInput,
	type CreateSiteInput,
	type Device,
	type DiscoveredLanDevice,
	type EnrollDeviceInput,
	type EnrollPanelServerInput,
	type LoginInput,
	type NetworkSite,
	type PanelServer,
	type PowerAction,
	type RegisterInput,
	type RelayServerToClientMessage,
	type SyncPanelServerSharesInput,
	type UpdateDeviceInput,
	type UpdatePanelServerInput,
	type UpdateSiteInput,
	type UserProfile,
	RelayServerToClientMessageSchema,
} from './schemas.js';

export interface AuthResponse {
	token: string;
	user: UserProfile;
}

export interface EnrollDeviceResponse {
	device: Device;
	deviceToken: string;
	relayUrl?: string;
}

export interface WakeResult {
	ok: boolean;
	route: 'local' | 'relay';
	bridgeDeviceId?: string;
	bridgeNames?: string[];
	message?: string;
}

export interface PowerResult {
	ok: boolean;
	action: PowerAction;
	message?: string;
}

export interface SiteScanResult {
	ok: boolean;
	siteId: string;
	bridgeDeviceId?: string;
	devices: DiscoveredLanDevice[];
}

export interface SitePingEntry {
	deviceId: string;
	ip?: string;
	resolvedIp?: string;
	online: boolean;
	latencyMs?: number;
}

export interface SitePingResult {
	ok: boolean;
	siteId: string;
	bridgeDeviceId?: string;
	results: SitePingEntry[];
}

export interface PulseClientOptions {
	apiBaseUrl: string;
	relayWsUrl?: string;
	token?: string | null;
	fetchImpl?: typeof fetch;
	localWolSender?: (macAddress: string, broadcastIp?: string) => Promise<void>;
}

export class PulseApiError extends Error {
	status: number;
	details?: unknown;

	constructor(message: string, status: number, details?: unknown) {
		super(message);
		this.name = 'PulseApiError';
		this.status = status;
		this.details = details;
	}
}

export function createWolClient(options: PulseClientOptions) {
	let authToken: string | null = options.token ?? null;
	let apiBase = options.apiBaseUrl.replace(/\/+$/, '');
	let relayWsBase = options.relayWsUrl?.replace(/\/+$/, '') ?? '';
	const fetchFn = options.fetchImpl ?? globalThis.fetch;

	async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
		const headers = new Headers(init.headers);
		if (!headers.has('Content-Type') && init.body) {
			headers.set('Content-Type', 'application/json');
		}
		if (authToken) {
			headers.set('Authorization', `Bearer ${authToken}`);
		}

		const res = await fetchFn(`${apiBase}${path}`, {
			...init,
			headers,
		});

		const text = await res.text();
		let json: unknown = undefined;
		if (text) {
			try {
				json = JSON.parse(text);
			} catch {
				json = { error: text };
			}
		}

		if (!res.ok) {
			const msg = typeof json === 'object' && json !== null && 'error' in json ? String((json as { error: unknown }).error) : `Request failed with status ${res.status}`;
			throw new PulseApiError(msg, res.status, json);
		}

		return json as T;
	}

	return {
		setToken(token: string | null) {
			authToken = token;
		},
		getToken() {
			return authToken;
		},
		setBaseUrls(urls: { apiBaseUrl?: string; relayWsUrl?: string }) {
			if (urls.apiBaseUrl !== undefined) {
				apiBase = urls.apiBaseUrl.replace(/\/+$/, '');
			}
			if (urls.relayWsUrl !== undefined) {
				relayWsBase = urls.relayWsUrl.replace(/\/+$/, '');
			}
		},

		// Auth
		async register(input: RegisterInput): Promise<AuthResponse> {
			const res = await request<AuthResponse>('/api/auth/register', {
				method: 'POST',
				body: JSON.stringify(input),
			});
			authToken = res.token;
			return res;
		},

		async login(input: LoginInput): Promise<AuthResponse> {
			const res = await request<AuthResponse>('/api/auth/login', {
				method: 'POST',
				body: JSON.stringify(input),
			});
			authToken = res.token;
			return res;
		},

		async me(): Promise<{ user: UserProfile; relayUrl?: string }> {
			return request('/api/auth/me');
		},

		// Sites
		async listSites(): Promise<{ sites: NetworkSite[] }> {
			return request('/api/sites');
		},

		async createSite(input: CreateSiteInput): Promise<{ site: NetworkSite }> {
			return request('/api/sites', {
				method: 'POST',
				body: JSON.stringify(input),
			});
		},

		async updateSite(siteId: string, input: UpdateSiteInput): Promise<{ site: NetworkSite }> {
			return request(`/api/sites/${encodeURIComponent(siteId)}`, {
				method: 'PATCH',
				body: JSON.stringify(input),
			});
		},

		async deleteSite(siteId: string): Promise<{ ok: boolean }> {
			return request(`/api/sites/${encodeURIComponent(siteId)}`, {
				method: 'DELETE',
			});
		},

		async scanSite(siteId: string, subnet?: string): Promise<SiteScanResult> {
			const trimmed = subnet?.trim();
			return request(`/api/sites/${encodeURIComponent(siteId)}/scan`, {
				method: 'POST',
				...(trimmed ? { body: JSON.stringify({ subnet: trimmed }) } : {}),
			});
		},

		async pingSite(siteId: string, deviceIds?: string[]): Promise<SitePingResult> {
			return request(`/api/sites/${encodeURIComponent(siteId)}/ping`, {
				method: 'POST',
				body: JSON.stringify(deviceIds && deviceIds.length > 0 ? { deviceIds } : {}),
			});
		},

		// Devices
		async listDevices(siteId?: string): Promise<{ devices: Device[] }> {
			const query = siteId ? `?siteId=${encodeURIComponent(siteId)}` : '';
			return request(`/api/devices${query}`);
		},

		async createDevice(input: CreateDeviceInput): Promise<{ device: Device }> {
			return request('/api/devices', {
				method: 'POST',
				body: JSON.stringify(input),
			});
		},

		async updateDevice(deviceId: string, input: UpdateDeviceInput): Promise<{ device: Device }> {
			return request(`/api/devices/${encodeURIComponent(deviceId)}`, {
				method: 'PATCH',
				body: JSON.stringify(input),
			});
		},

		async deleteDevice(deviceId: string): Promise<{ ok: boolean }> {
			return request(`/api/devices/${encodeURIComponent(deviceId)}`, {
				method: 'DELETE',
			});
		},

		async enrollDevice(input: EnrollDeviceInput): Promise<EnrollDeviceResponse> {
			return request('/api/devices/enroll', {
				method: 'POST',
				body: JSON.stringify(input),
			});
		},

		/**
		 * Hybrid Wake: tries local UDP WOL if preferLocal=true and localWolSender is available,
		 * otherwise dispatches through Cloud Panel + Relay to a site WOL-Bridge.
		 */
		async wakeDevice(device: Pick<Device, 'id' | 'macAddress' | 'broadcastIp'>, opts?: { preferLocal?: boolean }): Promise<WakeResult> {
			if (opts?.preferLocal && options.localWolSender) {
				try {
					await options.localWolSender(device.macAddress, device.broadcastIp);
					return {
						ok: true,
						route: 'local',
						message: 'Magic Packet sent directly over local LAN',
					};
				} catch {
					// Fall back to cloud relay automatically
				}
			}

			const res = await request<{ ok: boolean; bridgeDeviceId?: string; bridgeNames?: string[]; message?: string }>(`/api/devices/${encodeURIComponent(device.id)}/wake`, { method: 'POST' });
			return {
				ok: res.ok,
				route: 'relay',
				bridgeDeviceId: res.bridgeDeviceId,
				bridgeNames: res.bridgeNames,
				message: res.message,
			};
		},

		async sendPowerAction(deviceId: string, action: PowerAction): Promise<PowerResult> {
			return request(`/api/devices/${encodeURIComponent(deviceId)}/power`, {
				method: 'POST',
				body: JSON.stringify({ action }),
			});
		},

		async triggerDeviceUpdate(deviceId: string): Promise<{ ok: boolean; updated?: boolean; message: string; fromCommit?: string; toCommit?: string }> {
			return request(`/api/devices/${encodeURIComponent(deviceId)}/update`, {
				method: 'POST',
			});
		},

		async pollConsole(deviceId: string): Promise<{
			ok: boolean;
			online: boolean;
			consoleState: 'awake' | 'standby' | 'off';
			telemetry?: Device['telemetry'];
		}> {
			return request(`/api/devices/${encodeURIComponent(deviceId)}/console-poll`, {
				method: 'POST',
			});
		},

		// Xernerx Panel Servers (Master/Slave)
		async listServers(): Promise<{ servers: PanelServer[] }> {
			return request('/api/servers');
		},

		async enrollServer(input: EnrollPanelServerInput): Promise<{ server: PanelServer; serverToken: string; relayUrl?: string }> {
			return request('/api/servers/enroll', {
				method: 'POST',
				body: JSON.stringify(input),
			});
		},

		async updateServer(serverId: string, input: UpdatePanelServerInput): Promise<{ server: PanelServer }> {
			return request(`/api/servers/${encodeURIComponent(serverId)}`, {
				method: 'PATCH',
				body: JSON.stringify(input),
			});
		},

		async deleteServer(serverId: string): Promise<{ ok: boolean }> {
			return request(`/api/servers/${encodeURIComponent(serverId)}`, {
				method: 'DELETE',
			});
		},

		async syncServerShares(input: SyncPanelServerSharesInput): Promise<{ server: PanelServer }> {
			return request('/api/servers/sync-shares', {
				method: 'POST',
				body: JSON.stringify(input),
			});
		},

		async panelRpc<T = unknown>(serverId: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', panelPath: string, opts?: { query?: Record<string, string>; body?: unknown }): Promise<T> {
			const cleanPath = panelPath.replace(/^\/+/, '').replace(/^api\/v1\//, '');
			const qs = opts?.query ? `?${new URLSearchParams(opts.query).toString()}` : '';
			return request<T>(`/api/servers/${encodeURIComponent(serverId)}/panel/${cleanPath}${qs}`, {
				method,
				...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
			});
		},

		/**
		 * Connects to the WebSocket relay client stream for live presence and telemetry updates.
		 */
		connectRealtime(onMessage: (msg: RelayServerToClientMessage) => void, onStatus?: (connected: boolean) => void, overrideRelayUrl?: string): () => void {
			const wsBase = (overrideRelayUrl ?? relayWsBase).replace(/\/+$/, '');
			if (!wsBase || !authToken || typeof WebSocket === 'undefined') {
				onStatus?.(false);
				return () => {};
			}

			let closed = false;
			let ws: WebSocket | null = null;
			let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
			let attempt = 0;

			const connect = () => {
				if (closed || !authToken) return;
				const url = `${wsBase}/ws/client?token=${encodeURIComponent(authToken)}`;
				const currentWs = new WebSocket(url);
				ws = currentWs;

				currentWs.onopen = () => {
					if (ws !== currentWs || closed) return;
					attempt = 0;
					onStatus?.(true);
				};
				currentWs.onclose = () => {
					if (ws !== currentWs) return;
					ws = null;
					onStatus?.(false);
					if (!closed) {
						const delayMs = Math.min(15_000, 2000 * Math.pow(1.5, attempt));
						attempt += 1;
						reconnectTimer = setTimeout(connect, delayMs);
					}
				};
				currentWs.onerror = () => {
					// onclose will handle status update & reconnect cleanly
				};
				currentWs.onmessage = (event) => {
					if (ws !== currentWs) return;
					try {
						const raw = JSON.parse(String(event.data));
						const parsed = RelayServerToClientMessageSchema.safeParse(raw);
						if (parsed.success) {
							onMessage(parsed.data);
						}
					} catch {
						// Ignore malformed messages
					}
				};
			};

			connect();

			return () => {
				closed = true;
				if (reconnectTimer) clearTimeout(reconnectTimer);
				if (ws) {
					const toClose = ws;
					ws = null;
					toClose.close();
				}
			};
		},
	};
}

export type PulseClient = ReturnType<typeof createWolClient>;
