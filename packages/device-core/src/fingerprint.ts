import dgram from 'node:dgram';
import { execFile } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { promisify } from 'node:util';
import type { DeviceOs, DeviceType, DiscoveredService } from '@xernerx/pulse-shared';
import { checkTcpPort } from './telemetry.js';

const execFileAsync = promisify(execFile);

export type VendorCategory = 'apple' | 'samsung' | 'google' | 'hue' | 'router' | 'nas' | 'pc' | 'iot' | 'console' | 'printer' | 'mobile' | 'tv' | 'camera' | 'audio';

export interface VendorLookupResult {
	vendor?: string;
	category?: VendorCategory;
	isPrivateMac: boolean;
}

/**
 * Curated offline OUI prefix table (first 3 octets `XX:XX:XX`) for instant,
 * zero-external-API LAN vendor identification.
 */
const OUI_TABLE: Record<string, { vendor: string; category: VendorCategory }> = {
	// Apple
	'00:1C:B3': { vendor: 'Apple', category: 'apple' },
	'04:0C:CE': { vendor: 'Apple', category: 'apple' },
	'14:7D:DA': { vendor: 'Apple', category: 'apple' },
	'18:AF:61': { vendor: 'Apple', category: 'apple' },
	'28:CF:DA': { vendor: 'Apple', category: 'apple' },
	'3C:06:30': { vendor: 'Apple', category: 'apple' },
	'3C:22:FB': { vendor: 'Apple', category: 'apple' },
	'40:98:AD': { vendor: 'Apple', category: 'apple' },
	'54:26:96': { vendor: 'Apple', category: 'apple' },
	'60:03:08': { vendor: 'Apple', category: 'apple' },
	'64:A2:F9': { vendor: 'Apple', category: 'apple' },
	'6C:40:08': { vendor: 'Apple', category: 'apple' },
	'70:56:81': { vendor: 'Apple', category: 'apple' },
	'78:4F:43': { vendor: 'Apple', category: 'apple' },
	'80:E6:50': { vendor: 'Apple', category: 'apple' },
	'88:66:5A': { vendor: 'Apple', category: 'apple' },
	'8C:85:90': { vendor: 'Apple', category: 'apple' },
	'90:8D:6C': { vendor: 'Apple', category: 'apple' },
	'98:01:A7': { vendor: 'Apple', category: 'apple' },
	'A4:83:E7': { vendor: 'Apple', category: 'apple' },
	'A8:20:66': { vendor: 'Apple', category: 'apple' },
	'AC:87:A3': { vendor: 'Apple', category: 'apple' },
	'AC:BC:32': { vendor: 'Apple', category: 'apple' },
	'B8:E8:56': { vendor: 'Apple', category: 'apple' },
	'BC:52:B7': { vendor: 'Apple', category: 'apple' },
	'BC:D0:74': { vendor: 'Apple', category: 'apple' },
	'C8:2A:14': { vendor: 'Apple', category: 'apple' },
	'D0:81:7A': { vendor: 'Apple', category: 'apple' },
	'DC:2B:2A': { vendor: 'Apple', category: 'apple' },
	'E0:AC:CB': { vendor: 'Apple', category: 'apple' },
	'F0:18:98': { vendor: 'Apple', category: 'apple' },
	'F0:D1:A9': { vendor: 'Apple', category: 'apple' },
	'F4:5C:89': { vendor: 'Apple', category: 'apple' },
	'F8:FF:C2': { vendor: 'Apple', category: 'apple' },

	// Samsung (TVs, Phones, Appliances)
	'00:12:47': { vendor: 'Samsung', category: 'samsung' },
	'00:16:32': { vendor: 'Samsung', category: 'samsung' },
	'24:4B:81': { vendor: 'Samsung', category: 'samsung' },
	'34:14:5F': { vendor: 'Samsung', category: 'samsung' },
	'50:85:69': { vendor: 'Samsung', category: 'samsung' },
	'64:1C:AE': { vendor: 'Samsung', category: 'samsung' },
	'78:BD:BC': { vendor: 'Samsung', category: 'samsung' },
	'84:25:DB': { vendor: 'Samsung', category: 'samsung' },
	'8C:71:F8': { vendor: 'Samsung', category: 'samsung' },
	'94:35:0A': { vendor: 'Samsung', category: 'samsung' },
	'A0:82:1F': { vendor: 'Samsung', category: 'samsung' },
	'B4:79:A7': { vendor: 'Samsung', category: 'samsung' },
	'B8:BC:5B': { vendor: 'Samsung', category: 'samsung' },
	'BC:14:85': { vendor: 'Samsung', category: 'samsung' },
	'C0:BD:D1': { vendor: 'Samsung', category: 'samsung' },
	'CC:07:AB': { vendor: 'Samsung', category: 'samsung' },
	'D0:22:BE': { vendor: 'Samsung', category: 'samsung' },
	'E4:7C:F9': { vendor: 'Samsung', category: 'samsung' },
	'F4:7B:5E': { vendor: 'Samsung', category: 'samsung' },

	// Mobile / Android Vendors (OnePlus, Xiaomi, Google Pixel, Motorola, Nothing)
	'28:E3:1F': { vendor: 'Xiaomi', category: 'mobile' },
	'34:CE:00': { vendor: 'Xiaomi', category: 'mobile' },
	'50:EC:50': { vendor: 'Xiaomi', category: 'mobile' },
	'64:B4:73': { vendor: 'Xiaomi', category: 'mobile' },
	'78:11:DC': { vendor: 'Xiaomi', category: 'mobile' },
	'9C:99:A0': { vendor: 'Xiaomi', category: 'mobile' },
	'C0:EE:FB': { vendor: 'OnePlus', category: 'mobile' },
	'94:65:2D': { vendor: 'OnePlus', category: 'mobile' },
	'A0:32:99': { vendor: 'OnePlus', category: 'mobile' },
	'3C:5A:B4': { vendor: 'Google Pixel', category: 'mobile' },
	'2C:33:58': { vendor: 'Nothing', category: 'mobile' },

	// Philips Hue / Signify
	'00:17:88': { vendor: 'Philips Hue', category: 'hue' },
	'EC:B5:FA': { vendor: 'Philips Hue', category: 'hue' },

	// Google / Nest / Chromecast / Fuchsia
	'18:B4:30': { vendor: 'Google Nest', category: 'google' },
	'20:DF:B9': { vendor: 'Google', category: 'google' },
	'30:FD:38': { vendor: 'Google', category: 'google' },
	'44:07:0B': { vendor: 'Google', category: 'google' },
	'48:D6:D5': { vendor: 'Google', category: 'google' },
	'54:60:09': { vendor: 'Google Cast', category: 'google' },
	'6C:AD:F8': { vendor: 'Google', category: 'google' },
	'7C:D9:5C': { vendor: 'Google', category: 'google' },
	'94:EB:2C': { vendor: 'Google', category: 'google' },
	'A4:77:33': { vendor: 'Google', category: 'google' },
	'D8:6C:63': { vendor: 'Google', category: 'google' },
	'DC:E5:5B': { vendor: 'Google Nest', category: 'google' },
	'E4:F0:42': { vendor: 'Google', category: 'google' },
	'F4:F5:D8': { vendor: 'Google', category: 'google' },
	'F4:F5:E8': { vendor: 'Google', category: 'google' },

	// PC / Motherboards / Mini-PCs / Laptops / NICs
	'04:D4:C4': { vendor: 'ASUS', category: 'pc' },
	'04:D9:F5': { vendor: 'ASUS', category: 'pc' },
	'10:7B:44': { vendor: 'ASUS', category: 'pc' },
	'18:31:BF': { vendor: 'ASUS', category: 'pc' },
	'1C:87:2C': { vendor: 'ASUS', category: 'pc' },
	'2C:56:DC': { vendor: 'ASUS', category: 'pc' },
	'38:D5:47': { vendor: 'ASUS', category: 'pc' },
	'3C:7C:3F': { vendor: 'ASUS', category: 'pc' },
	'40:B0:76': { vendor: 'ASUS', category: 'pc' },
	'50:46:5D': { vendor: 'ASUS', category: 'pc' },
	'60:DD:8E': { vendor: 'ASUS', category: 'pc' },
	'70:8B:CD': { vendor: 'ASUS', category: 'pc' },
	'B0:6E:BF': { vendor: 'ASUS', category: 'pc' },
	'C8:7F:54': { vendor: 'ASUS', category: 'pc' },
	'D8:50:E6': { vendor: 'ASUS', category: 'pc' },
	'F0:2F:74': { vendor: 'ASUS', category: 'pc' },
	'1C:69:7A': { vendor: 'ECS / Mini-PC', category: 'pc' },
	'00:1B:21': { vendor: 'Intel', category: 'pc' },
	'A4:4C:C8': { vendor: 'Dell', category: 'pc' },
	'B8:CA:3A': { vendor: 'Dell', category: 'pc' },
	'D4:BE:D9': { vendor: 'Dell', category: 'pc' },
	'F8:B1:56': { vendor: 'Dell', category: 'pc' },
	'3C:97:0E': { vendor: 'Lenovo', category: 'pc' },
	'54:EE:75': { vendor: 'Lenovo', category: 'pc' },
	'98:FA:9B': { vendor: 'Lenovo', category: 'pc' },
	'4C:CC:6A': { vendor: 'MSI', category: 'pc' },
	'D8:BB:C1': { vendor: 'MSI', category: 'pc' },
	'00:D8:61': { vendor: 'MSI', category: 'pc' },
	'B4:2E:99': { vendor: 'Gigabyte', category: 'pc' },
	'74:D4:35': { vendor: 'Gigabyte', category: 'pc' },
	'18:C0:4D': { vendor: 'Gigabyte', category: 'pc' },
	'70:85:C2': { vendor: 'ASRock', category: 'pc' },
	'A8:A1:59': { vendor: 'ASRock', category: 'pc' },
	'00:E0:4C': { vendor: 'Realtek', category: 'pc' },
	'B0:82:E2': { vendor: 'PC / NIC', category: 'pc' },
	'3C:52:82': { vendor: 'HP', category: 'pc' },
	'D4:C9:EF': { vendor: 'HP', category: 'pc' },
	'28:18:78': { vendor: 'Microsoft Surface', category: 'pc' },
	'C0:33:5E': { vendor: 'Microsoft Surface', category: 'pc' },

	// Routers / Modems / Switches / APs
	'30:93:BC': { vendor: 'Modem / Router', category: 'router' },
	'18:E8:29': { vendor: 'Ubiquiti', category: 'router' },
	'24:5A:4C': { vendor: 'Ubiquiti', category: 'router' },
	'68:D7:9A': { vendor: 'Ubiquiti', category: 'router' },
	'74:83:C2': { vendor: 'Ubiquiti', category: 'router' },
	'78:8A:20': { vendor: 'Ubiquiti', category: 'router' },
	'80:2A:A8': { vendor: 'Ubiquiti', category: 'router' },
	'B4:FB:E4': { vendor: 'Ubiquiti', category: 'router' },
	'DC:9F:DB': { vendor: 'Ubiquiti', category: 'router' },
	'E4:38:83': { vendor: 'Ubiquiti', category: 'router' },
	'F0:9F:C2': { vendor: 'Ubiquiti', category: 'router' },
	'00:04:0E': { vendor: 'AVM FRITZ!Box', category: 'router' },
	'38:10:D5': { vendor: 'AVM FRITZ!Box', category: 'router' },
	'44:4E:6D': { vendor: 'AVM FRITZ!Box', category: 'router' },
	'C8:0E:14': { vendor: 'AVM FRITZ!Box', category: 'router' },
	'DC:39:6F': { vendor: 'AVM FRITZ!Box', category: 'router' },
	'50:C7:BF': { vendor: 'TP-Link', category: 'router' },
	'60:32:B1': { vendor: 'TP-Link', category: 'router' },
	'98:DA:C4': { vendor: 'TP-Link', category: 'router' },
	'B0:95:75': { vendor: 'TP-Link', category: 'router' },
	'C0:06:C3': { vendor: 'TP-Link', category: 'router' },
	'E8:48:B8': { vendor: 'TP-Link', category: 'router' },
	'00:14:6C': { vendor: 'Netgear', category: 'router' },
	'28:C6:8E': { vendor: 'Netgear', category: 'router' },
	'A0:40:A0': { vendor: 'Netgear', category: 'router' },
	'4C:5E:0C': { vendor: 'MikroTik', category: 'router' },
	'64:D1:54': { vendor: 'MikroTik', category: 'router' },
	'CC:2D:E0': { vendor: 'MikroTik', category: 'router' },
	'D4:01:C3': { vendor: 'MikroTik', category: 'router' },
	'00:1D:AA': { vendor: 'DrayTek', category: 'router' },
	'44:38:39': { vendor: 'Cumulus / Network', category: 'router' },
	'C0:56:27': { vendor: 'Linksys', category: 'router' },
	'14:91:82': { vendor: 'Linksys', category: 'router' },
	'E8:CC:18': { vendor: 'Sagemcom', category: 'router' },
	'A4:2B:B0': { vendor: 'Technicolor', category: 'router' },
	'90:5C:44': { vendor: 'Compal / Modem', category: 'router' },

	// NAS & Single-Board Servers
	'00:11:32': { vendor: 'Synology', category: 'nas' },
	'90:09:D0': { vendor: 'Synology', category: 'nas' },
	'00:08:9B': { vendor: 'QNAP', category: 'nas' },
	'24:5E:BE': { vendor: 'QNAP', category: 'nas' },
	'00:90:A9': { vendor: 'WD MyCloud', category: 'nas' },
	'10:BF:48': { vendor: 'Asustor NAS', category: 'nas' },
	'B8:27:EB': { vendor: 'Raspberry Pi', category: 'pc' },
	'DC:A6:32': { vendor: 'Raspberry Pi', category: 'pc' },
	'E4:5F:01': { vendor: 'Raspberry Pi', category: 'pc' },
	'2C:CF:67': { vendor: 'Raspberry Pi', category: 'pc' },
	'D8:3A:DD': { vendor: 'Raspberry Pi', category: 'pc' },

	// Consoles
	'00:04:1F': { vendor: 'Sony PlayStation', category: 'console' },
	'00:13:15': { vendor: 'Sony PlayStation', category: 'console' },
	'00:19:C5': { vendor: 'Sony PlayStation', category: 'console' },
	'00:1D:0D': { vendor: 'Sony PlayStation', category: 'console' },
	'00:24:8D': { vendor: 'Sony PlayStation', category: 'console' },
	'28:0D:FC': { vendor: 'Sony PlayStation', category: 'console' },
	'70:9E:29': { vendor: 'Sony PlayStation', category: 'console' },
	'A8:E3:EE': { vendor: 'Sony PlayStation', category: 'console' },
	'BC:60:A7': { vendor: 'Sony PlayStation', category: 'console' },
	'C8:63:F1': { vendor: 'Sony PlayStation', category: 'console' },
	'F8:46:1C': { vendor: 'Sony PlayStation', category: 'console' },
	'00:50:F2': { vendor: 'Microsoft Xbox', category: 'console' },
	'7C:ED:8D': { vendor: 'Microsoft Xbox', category: 'console' },
	'98:5F:D3': { vendor: 'Microsoft Xbox', category: 'console' },
	'7C:BB:8A': { vendor: 'Nintendo', category: 'console' },
	'98:B6:E9': { vendor: 'Nintendo', category: 'console' },
	'E8:4E:CE': { vendor: 'Nintendo', category: 'console' },
	'00:1F:32': { vendor: 'Nintendo', category: 'console' },
	'E4:70:B8': { vendor: 'Valve Steam Deck', category: 'console' },

	// Smart TVs & Media Streamers
	'00:E0:91': { vendor: 'LG Smart TV', category: 'tv' },
	'14:C9:13': { vendor: 'LG Smart TV', category: 'tv' },
	'3C:BD:D8': { vendor: 'LG Smart TV', category: 'tv' },
	'A8:23:FE': { vendor: 'LG Smart TV', category: 'tv' },
	'64:BC:0C': { vendor: 'LG Smart TV', category: 'tv' },
	'00:04:4B': { vendor: 'Nvidia Shield', category: 'tv' },
	'48:B0:2D': { vendor: 'Nvidia Shield', category: 'tv' },
	'D8:31:34': { vendor: 'Roku', category: 'tv' },
	'B0:A7:37': { vendor: 'Roku', category: 'tv' },
	'FC:65:DE': { vendor: 'Amazon Fire TV', category: 'tv' },
	'68:54:FD': { vendor: 'Amazon Fire TV', category: 'tv' },

	// Smart Home / IoT
	'24:2F:D0': { vendor: 'Espressif / IoT', category: 'iot' },
	'24:0A:C4': { vendor: 'Espressif (ESP32)', category: 'iot' },
	'30:AE:A4': { vendor: 'Espressif (ESP32)', category: 'iot' },
	'7C:9E:BD': { vendor: 'Espressif (ESP32)', category: 'iot' },
	'A4:CF:12': { vendor: 'Espressif (ESP)', category: 'iot' },
	'B4:E6:2D': { vendor: 'Espressif (ESP)', category: 'iot' },
	'C4:4F:33': { vendor: 'Espressif (ESP)', category: 'iot' },
	'CC:50:E3': { vendor: 'Espressif (ESP)', category: 'iot' },
	'EC:FA:BC': { vendor: 'Espressif (ESP)', category: 'iot' },
	'3C:61:05': { vendor: 'Espressif (ESP32)', category: 'iot' },
	'84:CC:A8': { vendor: 'Espressif (ESP)', category: 'iot' },
	'E8:DB:84': { vendor: 'Shelly Smart Home', category: 'iot' },
	'98:CD:AC': { vendor: 'Shelly Smart Home', category: 'iot' },
	'48:55:19': { vendor: 'Shelly Smart Home', category: 'iot' },
	'54:48:E6': { vendor: 'Aqara Smart Home', category: 'iot' },
	'D0:73:D5': { vendor: 'LIFX', category: 'iot' },
	'00:55:DA': { vendor: 'Nanoleaf', category: 'iot' },
	'A4:C1:38': { vendor: 'Tuya / Smart Life', category: 'iot' },
	'D4:A6:51': { vendor: 'Tuya / Smart Life', category: 'iot' },
	'B0:41:1D': { vendor: 'IKEA Smart Home', category: 'iot' },

	// Cameras / NVR / Security
	'EC:71:DB': { vendor: 'Reolink Camera', category: 'camera' },
	'C4:2F:90': { vendor: 'Hikvision Camera', category: 'camera' },
	'4C:BD:8F': { vendor: 'Hikvision Camera', category: 'camera' },
	'BC:AD:28': { vendor: 'Hikvision Camera', category: 'camera' },
	'3C:EF:8C': { vendor: 'Dahua Camera', category: 'camera' },
	'A0:BD:1D': { vendor: 'Dahua Camera', category: 'camera' },
	'00:40:8C': { vendor: 'Axis Camera', category: 'camera' },
	'AC:CC:8E': { vendor: 'Axis Camera', category: 'camera' },
	'8C:85:80': { vendor: 'Eufy Security', category: 'camera' },
	'2C:AA:8E': { vendor: 'Wyze Camera', category: 'camera' },
	'50:14:79': { vendor: 'Ring', category: 'camera' },

	// Audio / Speakers
	'00:0E:58': { vendor: 'Sonos', category: 'audio' },
	'34:7E:5C': { vendor: 'Sonos', category: 'audio' },
	'48:A6:B8': { vendor: 'Sonos', category: 'audio' },
	'5C:AA:FD': { vendor: 'Sonos', category: 'audio' },
	'78:28:CA': { vendor: 'Sonos', category: 'audio' },
	'94:9F:3E': { vendor: 'Sonos', category: 'audio' },
	'B8:E9:37': { vendor: 'Sonos', category: 'audio' },
	'08:DF:1F': { vendor: 'Bose', category: 'audio' },
	'2C:41:A1': { vendor: 'Bose', category: 'audio' },
	'00:05:CD': { vendor: 'Denon / Marantz', category: 'audio' },

	// Printers & 3D Printers
	'00:1B:A9': { vendor: 'Brother Printer', category: 'printer' },
	'30:05:5C': { vendor: 'Brother Printer', category: 'printer' },
	'00:26:AB': { vendor: 'Epson Printer', category: 'printer' },
	'00:1E:8F': { vendor: 'Canon Printer', category: 'printer' },
	'00:17:C8': { vendor: 'Kyocera Printer', category: 'printer' },
	'00:00:AA': { vendor: 'Xerox Printer', category: 'printer' },
	'10:B1:DF': { vendor: 'Bambu Lab 3D Printer', category: 'printer' },
};

export function lookupMacVendor(mac: string): VendorLookupResult {
	const upper = mac.trim().toUpperCase();
	const prefix = upper.slice(0, 8);
	const firstByte = Number.parseInt(upper.slice(0, 2), 16);
	// IEEE 802 locally administered bit (bit 1 of first octet) => randomized / private Wi-Fi MAC
	const isPrivateMac = Number.isFinite(firstByte) && (firstByte & 0x02) !== 0;

	const exact = OUI_TABLE[prefix];
	if (exact) {
		return { vendor: exact.vendor, category: exact.category, isPrivateMac: false };
	}
	return { isPrivateMac };
}

export interface SsdpDeviceInfo {
	ip: string;
	server?: string;
	location?: string;
	friendlyName?: string;
	manufacturer?: string;
	modelName?: string;
	st?: string;
}

function extractXmlTag(xml: string, tag: string): string | undefined {
	const match = new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i').exec(xml);
	return match?.[1]?.trim() || undefined;
}

async function fetchSsdpDescription(location: string): Promise<{ friendlyName?: string; manufacturer?: string; modelName?: string }> {
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 550);
		const res = await fetch(location, { signal: controller.signal });
		clearTimeout(timer);
		if (!res.ok) return {};
		const xml = (await res.text()).slice(0, 12_000);
		return {
			friendlyName: extractXmlTag(xml, 'friendlyName'),
			manufacturer: extractXmlTag(xml, 'manufacturer'),
			modelName: extractXmlTag(xml, 'modelName'),
		};
	} catch {
		return {};
	}
}

/**
 * Sends a single SSDP M-SEARCH multicast probe (239.255.255.250:1900) to discover
 * Smart TVs (Samsung Tizen, LG), Philips Hue, Sonos, Google Cast, routers, NAS, etc.
 */
export async function discoverSsdpDevices(timeoutMs = 1000): Promise<Map<string, SsdpDeviceInfo>> {
	const found = new Map<string, SsdpDeviceInfo>();

	await new Promise<void>((resolve) => {
		const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			try {
				socket.close();
			} catch {}
			resolve();
		};
		const timer = setTimeout(finish, timeoutMs);
		socket.on('error', () => {
			clearTimeout(timer);
			finish();
		});
		socket.on('message', (msg, rinfo) => {
			const text = msg.toString('utf8');
			const server = /^SERVER:\s*(.+)$/im.exec(text)?.[1]?.trim();
			const location = /^LOCATION:\s*(https?:\/\/\S+)$/im.exec(text)?.[1]?.trim();
			const st = /^ST:\s*(.+)$/im.exec(text)?.[1]?.trim();

			const existing = found.get(rinfo.address);
			found.set(rinfo.address, {
				ip: rinfo.address,
				server: existing?.server || server,
				location: existing?.location || location,
				st: existing?.st || st,
			});
		});

		socket.bind(0, () => {
			try {
				const probe = Buffer.from(['M-SEARCH * HTTP/1.1', 'HOST: 239.255.255.250:1900', 'MAN: "ssdp:discover"', 'MX: 1', 'ST: ssdp:all', '', ''].join('\r\n'));
				socket.send(probe, 1900, '239.255.255.250');
			} catch {
				clearTimeout(timer);
				finish();
			}
		});
	});

	// Enrich up to 14 unique UPnP description URLs in parallel (fast 550ms cap)
	const toFetch = Array.from(found.values())
		.filter((item) => Boolean(item.location))
		.slice(0, 14);
	await Promise.all(
		toFetch.map(async (item) => {
			if (!item.location) return;
			const desc = await fetchSsdpDescription(item.location);
			if (desc.friendlyName) item.friendlyName = desc.friendlyName;
			if (desc.manufacturer) item.manufacturer = desc.manufacturer;
			if (desc.modelName) item.modelName = desc.modelName;
		})
	);

	return found;
}

/**
 * Queries a host over UDP 137 (NetBIOS Name Service NBSTAT) to retrieve the Windows/Samba
 * machine name even when local routers do not provide reverse DNS PTR records.
 */
export async function queryNetBiosName(ip: string, timeoutMs = 350): Promise<string | undefined> {
	return new Promise((resolve) => {
		const socket = dgram.createSocket('udp4');
		let settled = false;
		const finish = (name?: string) => {
			if (settled) return;
			settled = true;
			try {
				socket.close();
			} catch {}
			resolve(name);
		};

		const timer = setTimeout(() => finish(undefined), timeoutMs);
		socket.on('error', () => {
			clearTimeout(timer);
			finish(undefined);
		});

		socket.on('message', (buf) => {
			clearTimeout(timer);
			if (buf.length < 57) {
				finish(undefined);
				return;
			}
			const numNames = buf[56]!;
			let offset = 57;
			for (let i = 0; i < numNames && offset + 18 <= buf.length; i += 1) {
				const rawName = buf
					.subarray(offset, offset + 15)
					.toString('ascii')
					.trim();
				const suffix = buf[offset + 15]!;
				const flags = buf.readUInt16BE(offset + 16);
				const isGroup = (flags & 0x8000) !== 0;
				offset += 18;
				if (!isGroup && (suffix === 0x00 || suffix === 0x20) && rawName && !/^__MSBROWSE__/i.test(rawName)) {
					finish(rawName);
					return;
				}
			}
			finish(undefined);
		});

		const query = Buffer.from([
			0xab, 0xcd, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x20, 0x43, 0x4b, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41,
			0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x41, 0x00, 0x00, 0x21, 0x00, 0x01,
		]);

		try {
			socket.send(query, 137, ip);
		} catch {
			clearTimeout(timer);
			finish(undefined);
		}
	});
}

export interface MdnsDeviceInfo {
	ip: string;
	hostname?: string;
	services: Set<string>;
}

function encodeMdnsQuestion(name: string, qtype = 12): Buffer {
	const labels = name.split('.').filter(Boolean);
	const parts: Buffer[] = [];
	for (const label of labels) {
		const b = Buffer.from(label, 'utf8');
		parts.push(Buffer.from([b.length]), b);
	}
	parts.push(Buffer.from([0x00]));
	const tail = Buffer.alloc(4);
	tail.writeUInt16BE(qtype, 0);
	tail.writeUInt16BE(0x0001, 2);
	parts.push(tail);
	return Buffer.concat(parts);
}

function readDnsName(buf: Buffer, startOffset: number): { name: string; nextOffset: number } | null {
	const labels: string[] = [];
	let offset = startOffset;
	let jumped = false;
	let returnOffset = startOffset;
	let guard = 0;

	while (offset < buf.length && guard < 40) {
		guard += 1;
		const len = buf[offset]!;
		if (len === 0) {
			if (!jumped) returnOffset = offset + 1;
			break;
		}
		if ((len & 0xc0) === 0xc0) {
			if (offset + 1 >= buf.length) return null;
			const ptr = ((len & 0x3f) << 8) | buf[offset + 1]!;
			if (!jumped) {
				returnOffset = offset + 2;
				jumped = true;
			}
			offset = ptr;
			continue;
		}
		offset += 1;
		if (offset + len > buf.length) return null;
		labels.push(buf.subarray(offset, offset + len).toString('utf8'));
		offset += len;
	}
	return { name: labels.join('.'), nextOffset: returnOffset };
}

/**
 * Lightweight zero-dependency mDNS multicast browse (224.0.0.251:5353) to capture
 * `.local` hostnames and Bonjour services (AirPlay, Companion-Link, GoogleCast, Hue, SMB, SSH, IPP, HomeKit).
 */
export async function discoverMdnsDevices(timeoutMs = 950): Promise<Map<string, MdnsDeviceInfo>> {
	const found = new Map<string, MdnsDeviceInfo>();
	const serviceTypes = [
		'_companion-link._tcp.local',
		'_airplay._tcp.local',
		'_googlecast._tcp.local',
		'_hue._tcp.local',
		'_hap._tcp.local',
		'_ipp._tcp.local',
		'_smb._tcp.local',
		'_workstation._tcp.local',
		'_ssh._tcp.local',
		'_http._tcp.local',
	];

	await new Promise<void>((resolve) => {
		const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			try {
				socket.close();
			} catch {}
			resolve();
		};
		const timer = setTimeout(finish, timeoutMs);

		socket.on('error', () => {
			clearTimeout(timer);
			finish();
		});

		socket.on('message', (buf, rinfo) => {
			if (buf.length < 12) return;
			const qdCount = buf.readUInt16BE(4);
			const anCount = buf.readUInt16BE(6);
			const nsCount = buf.readUInt16BE(8);
			const arCount = buf.readUInt16BE(10);
			let offset = 12;

			for (let q = 0; q < qdCount; q += 1) {
				const parsed = readDnsName(buf, offset);
				if (!parsed || parsed.nextOffset + 4 > buf.length) return;
				offset = parsed.nextOffset + 4;
			}

			const totalRecords = anCount + nsCount + arCount;
			let entry = found.get(rinfo.address);
			if (!entry) {
				entry = { ip: rinfo.address, services: new Set<string>() };
				found.set(rinfo.address, entry);
			}

			for (let r = 0; r < totalRecords && offset < buf.length; r += 1) {
				const parsed = readDnsName(buf, offset);
				if (!parsed || parsed.nextOffset + 10 > buf.length) break;
				const recName = parsed.name;
				const recType = buf.readUInt16BE(parsed.nextOffset);
				const rdLen = buf.readUInt16BE(parsed.nextOffset + 8);
				const rdStart = parsed.nextOffset + 10;
				offset = rdStart + rdLen;
				if (offset > buf.length) break;

				if (recType === 1 && rdLen === 4) {
					const recIp = `${buf[rdStart]}.${buf[rdStart + 1]}.${buf[rdStart + 2]}.${buf[rdStart + 3]}`;
					const cleanName = recName.replace(/\.local\.?$/i, '');
					if (cleanName && !cleanName.startsWith('_')) {
						let target = found.get(recIp);
						if (!target) {
							target = { ip: recIp, services: new Set<string>() };
							found.set(recIp, target);
						}
						target.hostname = cleanName;
					}
				}

				if (recType === 12) {
					const svcMatch = /(_[a-z0-9-]+\._(?:tcp|udp))/i.exec(recName);
					if (svcMatch?.[1]) {
						entry.services.add(svcMatch[1].toLowerCase());
					}
					const ptrTarget = readDnsName(buf, rdStart);
					if (ptrTarget?.name && !entry.hostname) {
						const instanceLabel = ptrTarget.name.split('._')[0]?.trim();
						if (instanceLabel && !instanceLabel.startsWith('_') && instanceLabel.length <= 48) {
							entry.hostname = instanceLabel;
						}
					}
				}
			}
		});

		socket.bind(0, () => {
			try {
				const header = Buffer.alloc(12);
				header.writeUInt16BE(serviceTypes.length, 4);
				const packet = Buffer.concat([header, ...serviceTypes.map((svc) => encodeMdnsQuestion(svc, 12))]);
				socket.send(packet, 5353, '224.0.0.251');
			} catch {
				clearTimeout(timer);
				finish();
			}
		});
	});

	return found;
}

export interface HttpProbeInfo {
	title?: string;
	server?: string;
	statusCode?: number;
}

function cleanHtmlTitle(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const decoded = raw
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
		.replace(/&nbsp;/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!decoded || decoded.length < 2) return undefined;
	if (
		/^(400|401|403|404|405|500|502|503)\b|\b(not found|bad request|forbidden|unauthorized|access denied|internal server error|moved permanently|service unavailable)\b|^(index of|welcome to nginx|apache2|document|untitled|error|loading\.{0,3}|opening\.{0,3}|redirecting\.{0,3}|please wait\.{0,3})$/i.test(
			decoded
		)
	) {
		return undefined;
	}
	return decoded.slice(0, 72);
}

/**
 * Fetches the HTTP/HTTPS Server header and HTML `<title>` from a LAN service
 * (tolerating self-signed local HTTPS certificates, capped at 550ms).
 */
export async function probeHttpService(ip: string, port: number, useHttps: boolean, timeoutMs = 550): Promise<HttpProbeInfo> {
	return new Promise((resolve) => {
		let settled = false;
		const finish = (info: HttpProbeInfo) => {
			if (settled) return;
			settled = true;
			resolve(info);
		};

		const mod = useHttps ? https : http;
		const req = mod.request(
			{
				hostname: ip,
				port,
				path: '/',
				method: 'GET',
				timeout: timeoutMs,
				rejectUnauthorized: false,
				headers: {
					'User-Agent': 'XernerxPulse/1.0',
					Accept: 'text/html,*/*;q=0.5',
				},
			},
			(res) => {
				const serverHeader = typeof res.headers.server === 'string' ? res.headers.server.trim().slice(0, 64) : undefined;
				const statusCode = res.statusCode;
				let body = '';
				res.setEncoding('utf8');
				res.on('data', (chunk: string) => {
					body += chunk;
					if (body.length >= 6144) {
						res.destroy();
					}
				});
				res.on('end', () => {
					const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body);
					finish({
						title: cleanHtmlTitle(titleMatch?.[1]),
						server: serverHeader,
						statusCode,
					});
				});
				res.on('close', () => {
					const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body);
					finish({
						title: cleanHtmlTitle(titleMatch?.[1]),
						server: serverHeader,
						statusCode,
					});
				});
			}
		);

		req.on('timeout', () => {
			req.destroy();
			finish({});
		});
		req.on('error', () => {
			finish({});
		});
		req.end();
	});
}

interface WebPortSpec {
	port: number;
	https: boolean;
	defaultLabel: string;
}

const WEB_PORT_SPECS: WebPortSpec[] = [
	{ port: 80, https: false, defaultLabel: 'HTTP' },
	{ port: 443, https: true, defaultLabel: 'HTTPS' },
	{ port: 8080, https: false, defaultLabel: 'Web :8080' },
	{ port: 8443, https: true, defaultLabel: 'Web :8443' },
	{ port: 8123, https: false, defaultLabel: 'Home Assistant' },
	{ port: 8006, https: true, defaultLabel: 'Proxmox' },
	{ port: 5000, https: false, defaultLabel: 'Web :5000' },
	{ port: 5001, https: true, defaultLabel: 'Web :5001' },
	{ port: 4050, https: false, defaultLabel: 'Pulse UI' },
	{ port: 3000, https: false, defaultLabel: 'Web :3000' },
	{ port: 8096, https: false, defaultLabel: 'Jellyfin' },
	{ port: 32400, https: false, defaultLabel: 'Plex' },
	{ port: 9000, https: false, defaultLabel: 'Web :9000' },
	{ port: 631, https: false, defaultLabel: 'Printer UI' },
];

function buildWebUrl(ip: string, port: number, useHttps: boolean): string {
	const scheme = useHttps ? 'https' : 'http';
	if ((!useHttps && port === 80) || (useHttps && port === 443)) {
		return `${scheme}://${ip}`;
	}
	return `${scheme}://${ip}:${port}`;
}

function refineWebLabel(spec: WebPortSpec, title?: string, server?: string): string {
	const hay = `${title || ''} ${server || ''}`.toLowerCase();
	if (/proxmox/.test(hay)) return 'Proxmox';
	if (/home assistant/.test(hay)) return 'Home Assistant';
	if (/xernerx pulse|pulse headless/.test(hay)) return 'Pulse UI';
	if (/easypanel/.test(hay)) return 'EasyPanel';
	if (/synology|diskstation/.test(hay)) return 'Synology';
	if (/qnap/.test(hay)) return 'QNAP';
	if (/truenas/.test(hay)) return 'TrueNAS';
	if (/unraid/.test(hay)) return 'Unraid';
	if (/portainer/.test(hay)) return 'Portainer';
	if (/jellyfin/.test(hay)) return 'Jellyfin';
	if (/plex/.test(hay)) return 'Plex';
	if (/adguard/.test(hay)) return 'AdGuard';
	if (/pi-?hole/.test(hay)) return 'Pi-hole';
	if (/grafana/.test(hay)) return 'Grafana';
	if (/esphome/.test(hay)) return 'ESPHome';
	if (/tasmota/.test(hay)) return 'Tasmota';
	if (/\bwled\b/.test(hay)) return 'WLED';
	if (/shelly/.test(hay)) return 'Shelly';
	if (/octoprint/.test(hay)) return 'OctoPrint';
	if (/fritz!?box/.test(hay)) return 'FRITZ!Box';
	if (/openwrt|luci/.test(hay)) return 'OpenWrt';
	if (/pfsense/.test(hay)) return 'pfSense';
	if (/opnsense/.test(hay)) return 'OPNsense';
	if (/unifi/.test(hay)) return 'UniFi';
	if (/webman/.test(hay)) return 'webMAN';
	if (/cups/.test(hay)) return 'CUPS';
	return spec.defaultLabel;
}

/**
 * Probes common web & network ports on a single LAN host (fast parallel checks)
 * and enriches open web ports with HTML titles / Server headers.
 */
export async function probeDeviceServices(ip: string): Promise<{
	services: DiscoveredService[];
	httpMeta: Array<{ port: number; title?: string; server?: string }>;
}> {
	const webOpen = await Promise.all(
		WEB_PORT_SPECS.map(async (spec) => ({
			spec,
			open: await checkTcpPort(ip, spec.port, 210),
		}))
	);
	const [ssh, rdp, smb, rtsp, ftp, vnc] = await Promise.all([
		checkTcpPort(ip, 22, 210),
		checkTcpPort(ip, 3389, 210),
		checkTcpPort(ip, 445, 210),
		checkTcpPort(ip, 554, 200),
		checkTcpPort(ip, 21, 200),
		checkTcpPort(ip, 5900, 200),
	]);

	const openWebSpecs = webOpen.filter((w) => w.open).map((w) => w.spec);
	const httpMeta: Array<{ port: number; title?: string; server?: string }> = [];

	// Sniff HTTP title/Server header on up to 3 open web ports per host
	const probedWeb = await Promise.all(
		openWebSpecs.slice(0, 4).map(async (spec) => {
			const meta = await probeHttpService(ip, spec.port, spec.https, 500);
			if (meta.title || meta.server) {
				httpMeta.push({ port: spec.port, title: meta.title, server: meta.server });
			}
			const svc: DiscoveredService = {
				protocol: spec.port === 631 ? 'ipp' : spec.https ? 'https' : 'http',
				port: spec.port,
				label: refineWebLabel(spec, meta.title, meta.server),
				url: buildWebUrl(ip, spec.port, spec.https),
				title: meta.title,
			};
			return svc;
		})
	);

	const services: DiscoveredService[] = [...probedWeb];
	if (ssh) services.push({ protocol: 'ssh', port: 22, label: 'SSH' });
	if (rdp) services.push({ protocol: 'rdp', port: 3389, label: 'RDP' });
	if (smb) services.push({ protocol: 'smb', port: 445, label: 'SMB' });
	if (rtsp) services.push({ protocol: 'rtsp', port: 554, label: 'RTSP' });
	if (vnc) services.push({ protocol: 'vnc', port: 5900, label: 'VNC' });
	if (ftp) services.push({ protocol: 'ftp', port: 21, label: 'FTP' });

	return { services: services.slice(0, 12), httpMeta };
}

async function probeIcmpTtl(ip: string): Promise<number | null> {
	const isWin = os.platform() === 'win32';
	const args = isWin ? ['-n', '1', '-w', '450', ip] : ['-c', '1', '-W', '1', ip];
	try {
		const { stdout } = await execFileAsync('ping', args, { timeout: 900, windowsHide: true });
		const match = /ttl=(\d+)/i.exec(String(stdout || ''));
		return match ? Number(match[1]) : null;
	} catch {
		return null;
	}
}

export interface FingerprintResult {
	hostname?: string;
	osHint: DeviceOs;
	osVersionHint?: string;
	vendorHint?: string;
	deviceTypeHint: DeviceType;
	services: DiscoveredService[];
}

export async function fingerprintLanDevice(params: {
	ip: string;
	macAddress: string;
	dnsHostname?: string;
	gatewayIp?: string;
	ssdp?: SsdpDeviceInfo;
	mdns?: MdnsDeviceInfo;
}): Promise<FingerprintResult> {
	const { ip, macAddress, dnsHostname, gatewayIp, ssdp, mdns } = params;
	const vendorInfo = lookupMacVendor(macAddress);

	const [svcProbe, msrpc, afp, iosLockdown, tizenPort, castPort, printerPort, netbiosName] = await Promise.all([
		probeDeviceServices(ip),
		checkTcpPort(ip, 135, 220),
		checkTcpPort(ip, 548, 210),
		checkTcpPort(ip, 62078, 220),
		checkTcpPort(ip, 8001, 210),
		checkTcpPort(ip, 8008, 210),
		checkTcpPort(ip, 9100, 210),
		queryNetBiosName(ip, 320),
	]);

	const { services, httpMeta } = svcProbe;
	const hasPort = (p: number) => services.some((s) => s.port === p);
	const rdp = hasPort(3389);
	const smb = hasPort(445);
	const ssh = hasPort(22);
	const vnc = hasPort(5900);
	const rtsp = hasPort(554);
	const synology = hasPort(5000) || hasPort(5001);
	const proxmox = hasPort(8006);
	const homeAssistant = hasPort(8123);
	const cups = hasPort(631);

	const primaryHttpTitle = httpMeta.find((m) => m.title)?.title;
	const httpServersText = httpMeta.map((m) => `${m.title || ''} ${m.server || ''}`).join(' ');

	const cleanDns =
		dnsHostname
			?.replace(/\.local\.?$/i, '')
			.replace(/\.lan\.?$/i, '')
			.trim() || undefined;
	const rawBestName = ssdp?.friendlyName || netbiosName || mdns?.hostname || cleanDns || undefined;
	const bestName = rawBestName || primaryHttpTitle || undefined;

	const combinedText = [bestName, ssdp?.server, ssdp?.manufacturer, ssdp?.modelName, vendorInfo.vendor, httpServersText].filter(Boolean).join(' ').toLowerCase();

	const withMeta = (res: Omit<FingerprintResult, 'services' | 'vendorHint'>): FingerprintResult => ({
		...res,
		vendorHint: vendorInfo.vendor,
		services,
	});

	// 1. Router / Gateway / Modem / AP (runs BEFORE SMB so routers running Samba stay 'router')
	const isGateway =
		Boolean(gatewayIp && ip === gatewayIp) ||
		vendorInfo.category === 'router' ||
		/\b(mymodem|fritz!?box|gateway|router|openwrt|unifi|edgerouter|mikrotik|routeros|sagemcom|technicolor|bbox|telenet|proximus|ziggo|pfsense|opnsense|asuswrt|draytek)\b/i.test(combinedText);
	if (isGateway) {
		const routerLabel =
			primaryHttpTitle && !/^mymodem$/i.test(primaryHttpTitle)
				? primaryHttpTitle
				: vendorInfo.vendor && !/router|modem/i.test(vendorInfo.vendor)
					? `${vendorInfo.vendor} (Router)`
					: 'Router / Modem';
		return withMeta({
			hostname: rawBestName || primaryHttpTitle || vendorInfo.vendor || 'Router / Gateway',
			osHint: 'linux',
			osVersionHint: routerLabel,
			deviceTypeHint: 'router',
		});
	}

	// 2. Philips Hue Bridge (often has opaque hex DNS name like `ecb5faa7a83b`)
	if (vendorInfo.category === 'hue' || mdns?.services.has('_hue._tcp') || /philips\s*hue|hue\s*bridge|signify/i.test(combinedText)) {
		const isHexId = rawBestName ? /^[0-9a-f]{12}$/i.test(rawBestName) : false;
		return withMeta({
			hostname: !rawBestName || isHexId ? 'Philips Hue Bridge' : rawBestName,
			osHint: 'linux',
			osVersionHint: 'Philips Hue Bridge',
			deviceTypeHint: 'iot',
		});
	}

	// 3. Google Nest Hub / Fuchsia OS smart display (`fuchsia-*`)
	if (rawBestName && /^fuchsia-/i.test(rawBestName)) {
		return withMeta({
			hostname: ssdp?.friendlyName || `Google Nest Hub (${ip})`,
			osHint: 'linux',
			osVersionHint: 'Google Fuchsia (Nest Hub)',
			deviceTypeHint: 'iot',
		});
	}

	// 4. Smart TVs & Media Streamers (Samsung Tizen, LG webOS, Google Cast / Android TV, Roku, Fire TV, Nvidia Shield)
	if (tizenPort || /\btizen\b/i.test(combinedText) || (vendorInfo.category === 'samsung' && /\b(tv|qled|oled|frame|crystal|smart|upnp|tizen)\b/i.test(combinedText))) {
		return withMeta({
			hostname: bestName || 'Samsung Smart TV',
			osHint: 'linux',
			osVersionHint: 'Samsung Tizen TV',
			deviceTypeHint: 'tv',
		});
	}
	if (/webos|lg\s*tv/i.test(combinedText) || vendorInfo.category === 'tv') {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : `Smart TV (${ip})`),
			osHint: 'linux',
			osVersionHint: vendorInfo.vendor || 'Smart TV / Media',
			deviceTypeHint: 'tv',
		});
	}
	if (castPort || mdns?.services.has('_googlecast._tcp') || vendorInfo.category === 'google') {
		const isNestSpeakerOrHub = /nest|home\s*mini|hub|speaker/i.test(combinedText);
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : `Google Cast (${ip})`),
			osHint: 'linux',
			osVersionHint: castPort || mdns?.services.has('_googlecast._tcp') ? 'Google Cast / Android TV' : 'Google / Nest',
			deviceTypeHint: isNestSpeakerOrHub ? 'iot' : 'tv',
		});
	}

	// 5. Cameras / NVR (RTSP :554 or camera vendors/titles)
	if (rtsp || vendorInfo.category === 'camera' || /\b(reolink|hikvision|dahua|axis|frigate|ip\s*camera|network\s*camera|nvr|eufy|wyze|unifi\s*protect)\b/i.test(combinedText)) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : `IP Camera (${ip})`),
			osHint: 'linux',
			osVersionHint: vendorInfo.vendor || (rtsp ? 'IP Camera (RTSP)' : 'Camera / NVR'),
			deviceTypeHint: 'camera',
		});
	}

	// 6. Apple iOS / iPadOS (lockdownd :62078 is definitive even with Private Wi-Fi MAC!)
	if (iosLockdown) {
		const isIpad = /ipad/i.test(combinedText);
		return withMeta({
			hostname: bestName || (isIpad ? `iPad (${ip})` : `iPhone (${ip})`),
			osHint: 'macos',
			osVersionHint: isIpad ? 'iPadOS (Apple)' : 'iOS / iPadOS (Apple)',
			deviceTypeHint: isIpad ? 'tablet' : 'phone',
		});
	}

	// 7. Apple macOS / Apple TV / HomePod
	if (
		vendorInfo.category === 'apple' ||
		afp ||
		mdns?.services.has('_companion-link._tcp') ||
		mdns?.services.has('_airplay._tcp') ||
		/\b(macbook|imac|mac-?mini|mac-?studio|mac-?pro|apple-?tv|homepod)\b/i.test(combinedText)
	) {
		if (rdp) {
			return withMeta({
				hostname: bestName || `Windows on Mac (${ip})`,
				osHint: 'windows',
				osVersionHint: 'Windows (Apple / Boot Camp)',
				deviceTypeHint: 'workstation',
			});
		}
		if (/homepod/i.test(combinedText)) {
			return withMeta({
				hostname: bestName || `HomePod (${ip})`,
				osHint: 'macos',
				osVersionHint: 'audioOS (HomePod)',
				deviceTypeHint: 'audio',
			});
		}
		const isAppleTv = /apple-?tv/i.test(combinedText) || (mdns?.services.has('_airplay._tcp') && !smb && !ssh && !afp);
		const isLaptop = /macbook/i.test(combinedText);
		return withMeta({
			hostname: bestName || (isAppleTv ? `Apple TV (${ip})` : `Apple Mac (${ip})`),
			osHint: 'macos',
			osVersionHint: isAppleTv ? 'tvOS (Apple TV)' : 'macOS (Apple)',
			deviceTypeHint: isAppleTv ? 'tv' : isLaptop ? 'laptop' : 'desktop',
		});
	}

	// 8. Proxmox VE / Home Assistant / NAS / Homelab servers
	if (proxmox || /proxmox/i.test(httpServersText)) {
		return withMeta({
			hostname: bestName || `Proxmox (${ip})`,
			osHint: 'linux',
			osVersionHint: 'Proxmox VE (Linux)',
			deviceTypeHint: 'server',
		});
	}
	if (homeAssistant || /home assistant/i.test(httpServersText)) {
		return withMeta({
			hostname: bestName || `Home Assistant (${ip})`,
			osHint: 'linux',
			osVersionHint: 'Home Assistant',
			deviceTypeHint: 'iot',
		});
	}
	if (synology || vendorInfo.category === 'nas' || /\b(synology|diskstation|qnap|truenas|unraid|openmediavault|mycloud|asustor)\b/i.test(combinedText)) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} NAS` : `NAS (${ip})`),
			osHint: 'linux',
			osVersionHint: vendorInfo.vendor ? `${vendorInfo.vendor} NAS` : 'NAS (Linux)',
			deviceTypeHint: 'nas',
		});
	}

	// 9. Printers & 3D Printers
	if (
		printerPort ||
		cups ||
		mdns?.services.has('_ipp._tcp') ||
		vendorInfo.category === 'printer' ||
		/\b(printer|laserjet|officejet|deskjet|brother|epson|canon|kyocera|xerox|bambu|prusa|octoprint|mainsail|fluidd)\b/i.test(combinedText)
	) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor}` : `Printer (${ip})`),
			osHint: 'linux',
			osVersionHint: primaryHttpTitle || vendorInfo.vendor || 'Network Printer',
			deviceTypeHint: 'printer',
		});
	}

	// 10. Sonos & Network Audio
	if (vendorInfo.category === 'audio' || /\b(sonos|bose|denon|marantz|heos)\b/i.test(combinedText)) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : `Speaker (${ip})`),
			osHint: 'linux',
			osVersionHint: vendorInfo.vendor ? `${vendorInfo.vendor} Audio` : 'Network Audio',
			deviceTypeHint: 'audio',
		});
	}

	// 11. Smart Home / IoT web panels & Espressif / Shelly / Tasmota / WLED / Aqara / Tuya
	if (
		vendorInfo.category === 'iot' ||
		mdns?.services.has('_hap._tcp') ||
		/\b(esphome|tasmota|wled|shelly|espressif|zigbee2mqtt|tuya|aqara|sonoff|lifx|nanoleaf|govee|switchbot|homekit)\b/i.test(combinedText)
	) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : `IoT Device (${ip})`),
			osHint: 'linux',
			osVersionHint: primaryHttpTitle || vendorInfo.vendor || 'Smart Home / IoT',
			deviceTypeHint: 'iot',
		});
	}

	// 12. Windows PC (RDP :3389, MSRPC :135, or SMB :445 with NetBIOS/non-Apple)
	if (rdp || msrpc || (smb && (netbiosName || !ssh))) {
		const isLaptop = /\b(laptop|notebook|thinkpad|xps|surface|zenbook|vivobook|spectre|blade)\b/i.test(combinedText);
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} PC (${ip})` : undefined),
			osHint: 'windows',
			osVersionHint: rdp ? (vendorInfo.vendor ? `Windows RDP (${vendorInfo.vendor})` : 'Windows (RDP)') : vendorInfo.vendor ? `Windows (${vendorInfo.vendor})` : 'Windows',
			deviceTypeHint: isLaptop ? 'laptop' : rdp ? 'workstation' : 'desktop',
		});
	}

	// 13. Linux Server / SBC (SSH :22, Raspberry Pi, EasyPanel, Portainer, Jellyfin, Plex, Pulse Headless)
	if (ssh || vendorInfo.vendor === 'Raspberry Pi' || vnc || hasPort(4050) || hasPort(9000) || hasPort(8096) || hasPort(32400)) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : undefined),
			osHint: 'linux',
			osVersionHint: primaryHttpTitle || (vendorInfo.vendor === 'Raspberry Pi' ? 'Raspberry Pi (Linux)' : 'Linux Server'),
			deviceTypeHint: 'server',
		});
	}

	// 14. Consoles via OUI (Nintendo / Xbox / PlayStation / Steam Deck)
	if (vendorInfo.category === 'console') {
		return withMeta({
			hostname: bestName || `${vendorInfo.vendor} (${ip})`,
			osHint: vendorInfo.vendor?.includes('PlayStation') ? 'playstation' : vendorInfo.vendor?.includes('Steam') ? 'linux' : 'unknown',
			osVersionHint: vendorInfo.vendor,
			deviceTypeHint: 'console',
		});
	}

	// 15. Mobile vendors (Samsung phones, Xiaomi, OnePlus, Pixel, Nothing)
	if (vendorInfo.category === 'mobile' || vendorInfo.category === 'samsung') {
		const isTablet = /\b(tab|tablet|pad)\b/i.test(combinedText);
		return withMeta({
			hostname: bestName || `${vendorInfo.vendor} (${ip})`,
			osHint: 'linux',
			osVersionHint: vendorInfo.category === 'samsung' ? 'Samsung (Android / Device)' : `${vendorInfo.vendor} (Android)`,
			deviceTypeHint: isTablet ? 'tablet' : 'phone',
		});
	}

	// 16. Fallback: ICMP TTL + OUI vendor + Private Wi-Fi MAC hint
	const ttl = await probeIcmpTtl(ip);
	if (ttl !== null && ttl > 64 && ttl <= 128) {
		return withMeta({
			hostname: bestName || (vendorInfo.vendor ? `${vendorInfo.vendor} (${ip})` : undefined),
			osHint: 'windows',
			osVersionHint: vendorInfo.vendor ? `Windows (${vendorInfo.vendor})` : 'Windows',
			deviceTypeHint: 'desktop',
		});
	}

	if (vendorInfo.vendor) {
		const isPcVendor = vendorInfo.category === 'pc';
		return withMeta({
			hostname: bestName || `${vendorInfo.vendor} (${ip})`,
			osHint: ttl !== null && ttl <= 64 ? 'linux' : 'unknown',
			osVersionHint: primaryHttpTitle || (ssdp?.modelName ? `${vendorInfo.vendor} ${ssdp.modelName}` : vendorInfo.vendor),
			deviceTypeHint: isPcVendor ? 'desktop' : 'other',
		});
	}

	if (vendorInfo.isPrivateMac) {
		return withMeta({
			hostname: bestName || `Mobile (${ip})`,
			osHint: 'unknown',
			osVersionHint: 'Mobile / Private Wi-Fi',
			deviceTypeHint: 'phone',
		});
	}

	if (ssdp?.modelName || ssdp?.manufacturer) {
		const label = [ssdp.manufacturer, ssdp.modelName].filter(Boolean).join(' ');
		return withMeta({
			hostname: bestName || `${label} (${ip})`,
			osHint: ttl !== null && ttl <= 64 ? 'linux' : 'unknown',
			osVersionHint: label,
			deviceTypeHint: 'other',
		});
	}

	return withMeta({
		hostname: bestName,
		osHint: ttl !== null && ttl <= 64 ? 'linux' : 'unknown',
		osVersionHint: primaryHttpTitle || (ttl !== null && ttl <= 64 ? 'Linux / Embedded' : undefined),
		deviceTypeHint: services.some((s) => s.protocol === 'http' || s.protocol === 'https') ? 'iot' : 'other',
	});
}
