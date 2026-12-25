/** @format */

import { describe, expect, it } from 'vitest';
import { inferDefaultSubnet, normalizeSubnetPrefix } from '../lanScan';

describe('lanScan helpers', () => {
	it('normalizes 3-octet and 4-octet subnet inputs', () => {
		expect(normalizeSubnetPrefix('192.168.1')).toBe('192.168.1');
		expect(normalizeSubnetPrefix('192.168.1.')).toBe('192.168.1');
		expect(normalizeSubnetPrefix('192.168.0.58')).toBe('192.168.0');
		expect(normalizeSubnetPrefix('10.0.42.12')).toBe('10.0.42');
		expect(normalizeSubnetPrefix('999.168.1')).toBeNull();
		expect(normalizeSubnetPrefix('not-an-ip')).toBeNull();
	});

	it('infers a LAN subnet from device IPs or API URLs and skips loopback/Tailscale', () => {
		expect(inferDefaultSubnet(['http://127.0.0.1:4000', '100.64.1.2', 'http://192.168.1.58:4000'])).toBe('192.168.1');
		expect(inferDefaultSubnet([undefined, '10.0.2.15'])).toBe('10.0.2');
		expect(inferDefaultSubnet([])).toBe('192.168.1');
	});
});
