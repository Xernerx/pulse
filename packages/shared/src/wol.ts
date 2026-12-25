const MAC_HEX_REGEX = /^[0-9A-Fa-f]{12}$/;
const MAC_DELIMITED_REGEX = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/;
const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * Validates whether a MAC address string is valid (colon, dash, or bare 12 hex chars).
 */
export function isValidMacAddress(mac: string): boolean {
	const trimmed = mac.trim();
	return MAC_DELIMITED_REGEX.test(trimmed) || MAC_HEX_REGEX.test(trimmed);
}

/**
 * Normalizes a MAC address into uppercase colon-separated format: AA:BB:CC:DD:EE:FF.
 * Throws if invalid.
 */
export function normalizeMacAddress(mac: string): string {
	const trimmed = mac.trim();
	if (!isValidMacAddress(trimmed)) {
		throw new Error(`Invalid MAC address: "${mac}"`);
	}
	const hex = trimmed.replace(/[:-]/g, '').toUpperCase();
	const octets: string[] = [];
	for (let i = 0; i < 12; i += 2) {
		octets.push(hex.slice(i, i + 2));
	}
	return octets.join(':');
}

/**
 * Converts a MAC address into a 6-byte Uint8Array.
 */
export function macToBytes(mac: string): Uint8Array {
	const normalized = normalizeMacAddress(mac);
	const parts = normalized.split(':');
	const bytes = new Uint8Array(6);
	for (let i = 0; i < 6; i++) {
		bytes[i] = parseInt(parts[i]!, 16);
	}
	return bytes;
}

/**
 * Builds a standard 102-byte Wake-on-LAN Magic Packet:
 * 6 bytes of 0xFF followed by 16 repetitions of the 6-byte MAC address.
 */
export function buildMagicPacket(mac: string): Uint8Array {
	const macBytes = macToBytes(mac);
	const packet = new Uint8Array(102);

	for (let i = 0; i < 6; i++) {
		packet[i] = 0xff;
	}

	for (let rep = 0; rep < 16; rep++) {
		const offset = 6 + rep * 6;
		packet.set(macBytes, offset);
	}

	return packet;
}

/**
 * Computes the IPv4 broadcast address from an IP and optional subnet mask (defaults to 255.255.255.0).
 */
export function computeBroadcastIp(ip: string, netmask = '255.255.255.0'): string {
	const ipMatch = IPV4_REGEX.exec(ip.trim());
	const maskMatch = IPV4_REGEX.exec(netmask.trim());
	if (!ipMatch || !maskMatch) {
		return '255.255.255.255';
	}

	const out: number[] = [];
	for (let i = 1; i <= 4; i++) {
		const ipOctet = Number(ipMatch[i]);
		const maskOctet = Number(maskMatch[i]);
		if (ipOctet > 255 || maskOctet > 255) {
			return '255.255.255.255';
		}
		out.push((ipOctet | (~maskOctet & 0xff)) & 0xff);
	}

	return out.join('.');
}
