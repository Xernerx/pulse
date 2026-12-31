import { contextBridge, ipcRenderer } from 'electron';

const pulseDesktopApi = {
	windowMinimize: () => ipcRenderer.invoke('pulse:windowMinimize'),
	windowMaximize: () => ipcRenderer.invoke('pulse:windowMaximize'),
	windowIsMaximized: () => ipcRenderer.invoke('pulse:windowIsMaximized'),
	windowClose: () => ipcRenderer.invoke('pulse:windowClose'),
	onWindowMaximized: (listener: (maximized: boolean) => void) => {
		const wrapped = (_event: unknown, maximized: boolean) => listener(Boolean(maximized));
		ipcRenderer.on('pulse:windowMaximized', wrapped);
		return () => ipcRenderer.removeListener('pulse:windowMaximized', wrapped);
	},
	loadState: () => ipcRenderer.invoke('pulse:loadState'),
	saveState: (partial: Record<string, unknown>) => ipcRenderer.invoke('pulse:saveState', partial),
	clearAuth: () => ipcRenderer.invoke('pulse:clearAuth'),
	getSystemInfo: (opts?: { includeWol?: boolean }) => ipcRenderer.invoke('pulse:getSystemInfo', opts),
	getWallpaper: () => ipcRenderer.invoke('pulse:getWallpaper'),
	showNotification: (payload: { title: string; body?: string }) => ipcRenderer.invoke('pulse:showNotification', payload),
	getNetworkFingerprint: (forceRefresh?: boolean) => ipcRenderer.invoke('pulse:getNetworkFingerprint', forceRefresh),
	configureWindowsWol: () => ipcRenderer.invoke('pulse:configureWindowsWol'),
	setAutostart: (enabled: boolean, startHidden?: boolean) => ipcRenderer.invoke('pulse:setAutostart', enabled, startHidden),
	setBootService: (enabled: boolean) => ipcRenderer.invoke('pulse:setBootService', enabled),
	getAgentStatus: () => ipcRenderer.invoke('pulse:getAgentStatus'),
	restartAgent: () => ipcRenderer.invoke('pulse:restartAgent'),
	sendLocalWol: (macAddress: string, broadcastIp?: string) => ipcRenderer.invoke('pulse:sendLocalWol', macAddress, broadcastIp),
	scanLocalLan: (options?: { subnet?: string }) => ipcRenderer.invoke('pulse:scanLocalLan', options),
	pingDevices: (targets: Array<{ deviceId: string; ip?: string; macAddress?: string; ports?: number[]; forceSweep?: boolean }>) => ipcRenderer.invoke('pulse:pingDevices', targets),
	pollConsoles: (targets: Array<{ deviceId: string; ip: string; consolePlatform: string }>) => ipcRenderer.invoke('pulse:pollConsoles', targets),
	wakeConsole: (params: { ip: string; consolePlatform: string; psnCredential?: string }) => ipcRenderer.invoke('pulse:wakeConsole', params),
	powerConsole: (params: { ip: string; consolePlatform: string; action: string }) => ipcRenderer.invoke('pulse:powerConsole', params),
	openExternalUrl: (url: string) => ipcRenderer.invoke('pulse:openExternalUrl', url),
	probePanelHost: (ip: string, port?: number) => ipcRenderer.invoke('pulse:probePanelHost', ip, port),
	toggleLocalServer: (enabled: boolean, config?: Record<string, unknown>) => ipcRenderer.invoke('pulse:toggleLocalServer', enabled, config),
	getLocalServerStatus: () => ipcRenderer.invoke('pulse:getLocalServerStatus'),
	launchSsh: (target: { host: string; user?: string; port?: number }) => ipcRenderer.invoke('pulse:launchSsh', target),
	launchVscode: (target: { host: string; user?: string }) => ipcRenderer.invoke('pulse:launchVscode', target),
	launchRdp: (target: { host: string; port?: number; mode?: 'lan' | 'direct' | 'cloudflare' }) => ipcRenderer.invoke('pulse:launchRdp', target),
	openExplorer: (target: { host?: string; mount?: string; isLocal?: boolean }) => ipcRenderer.invoke('pulse:openExplorer', target),
	getCloudflareStatus: () => ipcRenderer.invoke('pulse:getCloudflareStatus'),
	configureCloudflareTunnel: (config: { enabled: boolean; token?: string; hostname?: string; clearToken?: boolean }) => ipcRenderer.invoke('pulse:configureCloudflareTunnel', config),
	updateCloudflareBinary: () => ipcRenderer.invoke('pulse:updateCloudflareBinary'),
	onCloudflareStatus: (listener: (status: unknown) => void) => {
		const wrapped = (_event: unknown, status: unknown) => listener(status);
		ipcRenderer.on('pulse:cloudflareStatus', wrapped);
		return () => ipcRenderer.removeListener('pulse:cloudflareStatus', wrapped);
	},
	onAgentStatus: (listener: (status: unknown) => void) => {
		const wrapped = (_event: unknown, status: unknown) => listener(status);
		ipcRenderer.on('pulse:agentStatus', wrapped);
		return () => ipcRenderer.removeListener('pulse:agentStatus', wrapped);
	},
	getUpdateStatus: () => ipcRenderer.invoke('pulse:getUpdateStatus'),
	checkForUpdate: () => ipcRenderer.invoke('pulse:checkForUpdate'),
	installUpdate: (targetInfo?: Record<string, unknown>) => ipcRenderer.invoke('pulse:installUpdate', targetInfo),
	restartApp: () => ipcRenderer.invoke('pulse:restartApp'),
	onUpdateProgress: (listener: (payload: unknown) => void) => {
		const wrapped = (_event: unknown, payload: unknown) => listener(payload);
		ipcRenderer.on('pulse:updateProgress', wrapped);
		return () => ipcRenderer.removeListener('pulse:updateProgress', wrapped);
	},
	onStartupStatus: (listener: (message: string) => void) => {
		const wrapped = (_event: unknown, message: string) => listener(message);
		ipcRenderer.on('pulse:startupStatus', wrapped);
		return () => ipcRenderer.removeListener('pulse:startupStatus', wrapped);
	},
	onStartupError: (listener: (message: string) => void) => {
		const wrapped = (_event: unknown, message: string) => listener(message);
		ipcRenderer.on('pulse:startupError', wrapped);
		return () => ipcRenderer.removeListener('pulse:startupError', wrapped);
	},
};

contextBridge.exposeInMainWorld('pulseDesktop', pulseDesktopApi);

// Standard Xernerx Desktop Electron bridge consumed by @xernerx/react-components (HeaderWindowControls & ThemeScript)
contextBridge.exposeInMainWorld('electron', {
	isXernerxDesktop: true,
	metadata: { windowControls: 'minimal' },
	getMetadata: async () => ({ windowControls: 'minimal' }),
	minimize: () => ipcRenderer.invoke('pulse:windowMinimize'),
	maximize: () => ipcRenderer.invoke('pulse:windowMaximize'),
	isMaximized: () => ipcRenderer.invoke('pulse:windowIsMaximized'),
	close: () => ipcRenderer.invoke('pulse:windowClose'),
	checkForUpdate: () => ipcRenderer.invoke('pulse:checkForUpdate'),
	installUpdate: (targetInfo?: Record<string, unknown>) => ipcRenderer.invoke('pulse:installUpdate', targetInfo),
	onUpdateProgress: (listener: (payload: unknown) => void) => {
		const wrapped = (_event: unknown, payload: unknown) => listener(payload);
		ipcRenderer.on('pulse:updateProgress', wrapped);
		return () => ipcRenderer.removeListener('pulse:updateProgress', wrapped);
	},
	restart: () => ipcRenderer.invoke('pulse:restartApp'),
});
