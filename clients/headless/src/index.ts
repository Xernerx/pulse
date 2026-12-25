import { createDeviceAgent, detectOsInfo } from '@xernerx/pulse-device-core';
import { getDefaultPowerPolicy, type DeviceType } from '@xernerx/pulse-shared';

const relayWsUrl = process.env.PULSE_RELAY_WS_URL || 'wss://relay.pulse.xernerx.com';
const userId = process.env.PULSE_USER_ID;
const deviceId = process.env.PULSE_DEVICE_ID;
const siteId = process.env.PULSE_SITE_ID;
const deviceToken = process.env.PULSE_DEVICE_TOKEN;

if (!userId || !deviceId || !siteId) {
	console.error('[xernerx-pulse-headless] Missing required env vars: PULSE_USER_ID, PULSE_DEVICE_ID, PULSE_SITE_ID');
	process.exit(1);
}

const osInfo = detectOsInfo();
const deviceType = (process.env.PULSE_DEVICE_TYPE as DeviceType | undefined) || osInfo.suggestedDeviceType;
const defaultPolicy = getDefaultPowerPolicy(deviceType);

const agent = createDeviceAgent({
	relayWsUrl,
	userId,
	deviceId,
	siteId,
	name: process.env.PULSE_DEVICE_NAME || osInfo.hostname,
	deviceType,
	deviceToken,
	capabilities: {
		wolBridge: process.env.PULSE_WOL_BRIDGE !== 'false',
		lanScanner: process.env.PULSE_LAN_SCANNER !== 'false',
		remotePower: process.env.PULSE_REMOTE_POWER === 'true',
		autostart: true,
		wolConfigured: true,
	},
	powerPolicy: {
		allowSleep: process.env.PULSE_ALLOW_SLEEP !== undefined ? process.env.PULSE_ALLOW_SLEEP === 'true' : defaultPolicy.allowSleep,
		allowRestart: process.env.PULSE_ALLOW_RESTART !== undefined ? process.env.PULSE_ALLOW_RESTART === 'true' : defaultPolicy.allowRestart,
		allowShutdown: process.env.PULSE_ALLOW_SHUTDOWN !== undefined ? process.env.PULSE_ALLOW_SHUTDOWN === 'true' : defaultPolicy.allowShutdown,
	},
	onLog: (msg) => console.log(msg),
	onStatusChange: (status) => {
		console.log(`[xernerx-pulse-headless] connected=${status.connected} relay=${status.relayWsUrl}`);
	},
});

agent.start();

const shutdown = () => {
	agent.stop();
	process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
