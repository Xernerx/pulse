import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import {
	createWolClient,
	getDefaultPowerPolicy,
	normalizeMacAddress,
	type ConsolePlatform,
	type Device,
	type DeviceOs,
	type DeviceType,
	type NetworkSite,
	type PulseClient,
	type UserProfile,
} from '@xernerx/pulse-shared';

const KEY_TOKEN = 'xernerx_pulse_token';
const KEY_API_URL = 'xernerx_pulse_api_url';
const KEY_RELAY_URL = 'xernerx_pulse_relay_url';

function getLocalStoreFile(): File | null {
	try {
		return new File(Paths.document, 'xernerx_pulse_local_v1.json');
	} catch {
		return null;
	}
}

export const DEFAULT_CLOUD_API_URL = process.env.EXPO_PUBLIC_CLOUD_API_URL || 'https://pulse.xernerx.com';
export const DEFAULT_CLOUD_RELAY_URL = process.env.EXPO_PUBLIC_RELAY_WS_URL || 'wss://relay.pulse.xernerx.com';

interface LocalStoreSnapshot {
	sites: NetworkSite[];
	devices: Device[];
}

function defaultLocalSnapshot(): LocalStoreSnapshot {
	const now = new Date().toISOString();
	return {
		sites: [
			{
				id: 'local_site_home',
				userId: 'local',
				name: 'Lokaal Netwerk',
				slug: 'lokaal-netwerk',
				createdAt: now,
				updatedAt: now,
			},
		],
		devices: [],
	};
}

async function readLocalStore(): Promise<LocalStoreSnapshot> {
	const file = getLocalStoreFile();
	if (!file) return defaultLocalSnapshot();
	try {
		if (!file.exists) {
			const def = defaultLocalSnapshot();
			file.write(JSON.stringify(def));
			return def;
		}
		const raw = await file.text();
		const parsed = JSON.parse(raw) as Partial<LocalStoreSnapshot>;
		const sites = Array.isArray(parsed.sites) && parsed.sites.length > 0 ? parsed.sites : defaultLocalSnapshot().sites;
		const devices = Array.isArray(parsed.devices) ? parsed.devices : [];
		return { sites, devices };
	} catch {
		return defaultLocalSnapshot();
	}
}

async function writeLocalStore(snapshot: LocalStoreSnapshot): Promise<void> {
	const file = getLocalStoreFile();
	if (!file) return;
	try {
		file.write(JSON.stringify(snapshot));
	} catch {
		// non-fatal
	}
}

interface PulseSessionContextValue {
	ready: boolean;
	user: UserProfile | null;
	apiBaseUrl: string;
	relayWsUrl: string;
	relayConnected: boolean;
	sites: NetworkSite[];
	devices: Device[];
	loading: boolean;
	client: PulseClient;
	addSite: (name: string) => Promise<NetworkSite>;
	renameSite: (siteId: string, name: string) => Promise<NetworkSite>;
	addDevice: (input: {
		siteId: string;
		name: string;
		macAddress: string;
		lanIp?: string;
		deviceType: DeviceType;
		os: DeviceOs;
		consolePlatform?: ConsolePlatform;
		psnCredential?: string;
		kind?: 'managed' | 'generic';
	}) => Promise<Device>;
	patchDeviceState: (deviceId: string, patch: Partial<Device>) => void;
	toggleDeviceNotify: (deviceId: string, enabled: boolean) => Promise<void>;
	deleteDevice: (deviceId: string) => Promise<void>;
	login: (params: { apiBaseUrl?: string; relayWsUrl?: string; username: string; password: string; mode: 'login' | 'register' }) => Promise<void>;
	logout: () => Promise<void>;
	refresh: () => Promise<void>;
}

const PulseSessionContext = createContext<PulseSessionContextValue | null>(null);

export function PulseSessionProvider({ children }: { children: React.ReactNode }) {
	const [ready, setReady] = useState(false);
	const [user, setUser] = useState<UserProfile | null>(null);
	const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_CLOUD_API_URL);
	const [relayWsUrl, setRelayWsUrl] = useState(DEFAULT_CLOUD_RELAY_URL);
	const [relayConnected, setRelayConnected] = useState(false);
	const [sites, setSites] = useState<NetworkSite[]>([]);
	const [devices, setDevices] = useState<Device[]>([]);
	const [loading, setLoading] = useState(false);

	const clientRef = useRef<PulseClient>(
		createWolClient({
			apiBaseUrl: DEFAULT_CLOUD_API_URL,
			relayWsUrl: DEFAULT_CLOUD_RELAY_URL,
		})
	);

	const refresh = useCallback(async () => {
		if (!clientRef.current.getToken()) {
			const local = await readLocalStore();
			setSites(local.sites);
			setDevices(local.devices);
			return;
		}
		setLoading(true);
		try {
			const [sitesRes, devicesRes] = await Promise.all([clientRef.current.listSites(), clientRef.current.listDevices()]);
			setSites(sitesRes.sites);
			setDevices(devicesRes.devices);
			await writeLocalStore({ sites: sitesRes.sites, devices: devicesRes.devices });
		} finally {
			setLoading(false);
		}
	}, []);

	const mergeLocalIntoCloud = useCallback(async () => {
		const local = await readLocalStore();
		const { sites: remoteSites } = await clientRef.current.listSites();
		let defaultSite = remoteSites[0];

		const idMap = new Map<string, string>();
		for (const ls of local.sites) {
			const match = remoteSites.find((rs) => rs.name.toLowerCase() === ls.name.toLowerCase());
			if (match) {
				idMap.set(ls.id, match.id);
			} else if (ls.id.startsWith('local_')) {
				const { site } = await clientRef.current.createSite({ name: ls.name });
				idMap.set(ls.id, site.id);
				if (!defaultSite) defaultSite = site;
			}
		}

		if (!defaultSite) {
			const { site } = await clientRef.current.createSite({ name: 'Home LAN' });
			defaultSite = site;
		}

		const { devices: remoteDevices } = await clientRef.current.listDevices();
		const remoteMacs = new Set(remoteDevices.map((d) => d.macAddress.toUpperCase()));

		for (const ld of local.devices) {
			if (!ld.id.startsWith('local_')) continue;
			if (remoteMacs.has(ld.macAddress.toUpperCase())) continue;
			try {
				await clientRef.current.createDevice({
					siteId: idMap.get(ld.siteId) || defaultSite.id,
					name: ld.name,
					kind: ld.kind,
					deviceType: ld.deviceType,
					os: ld.os,
					consolePlatform: ld.consolePlatform,
					psnCredential: ld.psnCredential,
					macAddress: ld.macAddress,
					lanIp: ld.lanIp,
					sshPort: ld.sshPort,
					rdpPort: ld.rdpPort,
				});
			} catch {
				// skip duplicates
			}
		}
	}, []);

	useEffect(() => {
		async function hydrate() {
			const local = await readLocalStore();
			setSites(local.sites);
			setDevices(local.devices);

			try {
				const [savedToken, savedApi, savedRelay] = await Promise.all([SecureStore.getItemAsync(KEY_TOKEN), SecureStore.getItemAsync(KEY_API_URL), SecureStore.getItemAsync(KEY_RELAY_URL)]);

				const isStaleDevApi = !savedToken && (savedApi === 'http://192.168.1.58:4000' || savedApi === 'http://localhost:4000');
				const isStaleDevRelay = !savedToken && (savedRelay === 'ws://192.168.1.58:5000' || savedRelay === 'ws://localhost:5000');
				const api = !savedApi || isStaleDevApi ? DEFAULT_CLOUD_API_URL : savedApi;
				const relay = !savedRelay || isStaleDevRelay ? DEFAULT_CLOUD_RELAY_URL : savedRelay;
				setApiBaseUrl(api);
				setRelayWsUrl(relay);
				clientRef.current.setBaseUrls({ apiBaseUrl: api, relayWsUrl: relay });

				if (savedToken) {
					clientRef.current.setToken(savedToken);
					const me = await clientRef.current.me();
					setUser(me.user);
					if (me.relayUrl && !savedRelay) {
						setRelayWsUrl(me.relayUrl);
						clientRef.current.setBaseUrls({ relayWsUrl: me.relayUrl });
					}
					await refresh();
				}
			} catch {
				// Offline or unreachable cloud: keep working smoothly in local mode!
			} finally {
				setReady(true);
			}
		}
		void hydrate();
	}, [refresh]);

	useEffect(() => {
		if (!user || !relayWsUrl) return;
		return clientRef.current.connectRealtime(
			(msg) => {
				if (msg.type === 'presence:snapshot') {
					const map = new Map(msg.devices.map((p) => [p.deviceId, p]));
					setDevices((prev) =>
						prev.map((d) => {
							const p = map.get(d.id);
							if (!p) return d.kind === 'managed' ? { ...d, online: false } : d;
							return {
								...d,
								online: p.online,
								appVersion: p.appVersion ?? d.appVersion,
								lastSeenAt: p.lastSeenAt,
								telemetry: p.telemetry ?? d.telemetry,
								lanIp: p.telemetry?.lanIp ?? d.lanIp,
								tailscaleIp: p.telemetry?.tailscaleIp ?? d.tailscaleIp,
								broadcastIp: p.telemetry?.broadcastIp ?? d.broadcastIp,
							};
						})
					);
				} else if (msg.type === 'presence:update') {
					const p = msg.device;
					setDevices((prev) =>
						prev.map((d) =>
							d.id === p.deviceId
								? {
										...d,
										online: p.online,
										lastSeenAt: p.lastSeenAt,
										telemetry: p.telemetry ?? d.telemetry,
										lanIp: p.telemetry?.lanIp ?? d.lanIp,
										tailscaleIp: p.telemetry?.tailscaleIp ?? d.tailscaleIp,
										broadcastIp: p.telemetry?.broadcastIp ?? d.broadcastIp,
									}
								: d
						)
					);
				}
			},
			(connected) => setRelayConnected(connected),
			relayWsUrl
		);
	}, [user, relayWsUrl]);

	const addSite: PulseSessionContextValue['addSite'] = async (name) => {
		const cleanName = name.trim();
		if (!cleanName) throw new Error('Vul een naam in voor de site.');
		if (user) {
			const { site } = await clientRef.current.createSite({ name: cleanName });
			const next = [...sites, site];
			setSites(next);
			await writeLocalStore({ sites: next, devices });
			return site;
		}
		const now = new Date().toISOString();
		const slug =
			cleanName
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-|-$/g, '') || 'site';
		const localSite: NetworkSite = {
			id: `local_site_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
			userId: 'local',
			name: cleanName,
			slug,
			createdAt: now,
			updatedAt: now,
		};
		const next = [...sites, localSite];
		setSites(next);
		await writeLocalStore({ sites: next, devices });
		return localSite;
	};

	const renameSite: PulseSessionContextValue['renameSite'] = async (siteId, name) => {
		const cleanName = name.trim();
		if (!cleanName) throw new Error('Vul een naam in voor de site.');
		if (user && !siteId.startsWith('local_')) {
			const { site } = await clientRef.current.updateSite(siteId, { name: cleanName });
			const next = sites.map((s) => (s.id === siteId ? site : s));
			setSites(next);
			await writeLocalStore({ sites: next, devices });
			return site;
		}
		const now = new Date().toISOString();
		let updated: NetworkSite | null = null;
		const next = sites.map((s) => {
			if (s.id !== siteId) return s;
			updated = { ...s, name: cleanName, updatedAt: now };
			return updated;
		});
		if (!updated) throw new Error('Netwerk niet gevonden.');
		setSites(next);
		await writeLocalStore({ sites: next, devices });
		return updated;
	};

	const addDevice: PulseSessionContextValue['addDevice'] = async (input) => {
		const mac = normalizeMacAddress(input.macAddress);
		if (user) {
			const { device } = await clientRef.current.createDevice({
				siteId: input.siteId,
				name: input.name,
				kind: input.kind || 'generic',
				deviceType: input.deviceType,
				os: input.os,
				consolePlatform: input.consolePlatform,
				psnCredential: input.psnCredential,
				macAddress: mac,
				lanIp: input.lanIp,
				sshPort: 22,
				rdpPort: 3389,
			});
			const next = [...devices, device];
			setDevices(next);
			await writeLocalStore({ sites, devices: next });
			return device;
		}

		const now = new Date().toISOString();
		const localDev: Device = {
			id: `local_dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
			userId: 'local',
			siteId: input.siteId || sites[0]?.id || 'local_site_home',
			name: input.name,
			kind: input.kind || 'generic',
			deviceType: input.deviceType,
			os: input.os,
			consolePlatform: input.consolePlatform,
			psnCredential: input.psnCredential,
			macAddress: mac,
			lanIp: input.lanIp,
			sshPort: 22,
			rdpPort: 3389,
			capabilities: {
				wolBridge: false,
				lanScanner: false,
				remotePower: false,
				autostart: false,
				wolConfigured: false,
			},
			powerPolicy: getDefaultPowerPolicy(input.deviceType),
			online: false,
			lastSeenAt: null,
			telemetry: null,
			createdAt: now,
			updatedAt: now,
		};
		const next = [...devices, localDev];
		setDevices(next);
		await writeLocalStore({ sites, devices: next });
		return localDev;
	};

	const patchDeviceState = useCallback((deviceId: string, patch: Partial<Device>) => {
		setDevices((prev) => prev.map((d) => (d.id === deviceId ? { ...d, ...patch } : d)));
	}, []);

	const toggleDeviceNotify = async (deviceId: string, enabled: boolean) => {
		const next = devices.map((d) => (d.id === deviceId ? { ...d, notifyOnStatusChange: enabled } : d));
		setDevices(next);
		await writeLocalStore({ sites, devices: next });
		if (user && !deviceId.startsWith('local_')) {
			try {
				await clientRef.current.updateDevice(deviceId, { notifyOnStatusChange: enabled });
			} catch (err) {
				const rollback = devices.map((d) => (d.id === deviceId ? { ...d, notifyOnStatusChange: !enabled } : d));
				setDevices(rollback);
				await writeLocalStore({ sites, devices: rollback });
				throw err;
			}
		}
	};

	const deleteDevice = async (deviceId: string) => {
		if (user && !deviceId.startsWith('local_')) {
			await clientRef.current.deleteDevice(deviceId);
		}
		const next = devices.filter((d) => d.id !== deviceId);
		setDevices(next);
		await writeLocalStore({ sites, devices: next });
	};

	const login: PulseSessionContextValue['login'] = async ({ apiBaseUrl: customApi, relayWsUrl: customRelay, username, password, mode }) => {
		const nextApi = (customApi || DEFAULT_CLOUD_API_URL).trim();
		const nextRelay = (customRelay || DEFAULT_CLOUD_RELAY_URL).trim();

		clientRef.current.setBaseUrls({ apiBaseUrl: nextApi, relayWsUrl: nextRelay });
		const res = mode === 'login' ? await clientRef.current.login({ username, password }) : await clientRef.current.register({ username, password, displayName: username });

		await Promise.all([SecureStore.setItemAsync(KEY_TOKEN, res.token), SecureStore.setItemAsync(KEY_API_URL, nextApi), SecureStore.setItemAsync(KEY_RELAY_URL, nextRelay)]);

		setApiBaseUrl(nextApi);
		setRelayWsUrl(nextRelay);
		setUser(res.user);
		await mergeLocalIntoCloud();
		await refresh();
	};

	const logout = async () => {
		await SecureStore.deleteItemAsync(KEY_TOKEN).catch(() => {});
		clientRef.current.setToken(null);
		setUser(null);
		setRelayConnected(false);
	};

	return (
		<PulseSessionContext.Provider
			value={{
				ready,
				user,
				apiBaseUrl,
				relayWsUrl,
				relayConnected,
				sites,
				devices,
				loading,
				client: clientRef.current,
				addSite,
				renameSite,
				addDevice,
				patchDeviceState,
				toggleDeviceNotify,
				deleteDevice,
				login,
				logout,
				refresh,
			}}
		>
			{children}
		</PulseSessionContext.Provider>
	);
}

export function usePulseSession(): PulseSessionContextValue {
	const ctx = useContext(PulseSessionContext);
	if (!ctx) throw new Error('usePulseSession must be used inside PulseSessionProvider');
	return ctx;
}
