import { describe, expect, it } from 'vitest';
import { buildMagicPacket, computeBroadcastIp, isValidMacAddress, normalizeMacAddress } from '../wol.js';
import { CreateDeviceInputSchema, DeviceSchema, getDefaultPowerPolicy } from '../schemas.js';

describe('Wake-on-LAN Magic Packet builder', () => {
	it('builds a valid 102-byte Magic Packet (6x 0xFF + 16x MAC)', () => {
		const packet = buildMagicPacket('C8-7F-54-CE-8B-4F');
		expect(packet.length).toBe(102);

		for (let i = 0; i < 6; i++) {
			expect(packet[i]).toBe(0xff);
		}

		const expectedMac = [0xc8, 0x7f, 0x54, 0xce, 0x8b, 0x4f];
		for (let rep = 0; rep < 16; rep++) {
			const offset = 6 + rep * 6;
			expect(Array.from(packet.slice(offset, offset + 6))).toEqual(expectedMac);
		}
	});

	it('normalizes dash, colon, and bare hex MAC addresses', () => {
		expect(normalizeMacAddress('c8-7f-54-ce-8b-4f')).toBe('C8:7F:54:CE:8B:4F');
		expect(normalizeMacAddress('c8:7f:54:ce-8b-4f')).toBe('C8:7F:54:CE:8B:4F');
		expect(normalizeMacAddress('c87f54ce8b4f')).toBe('C8:7F:54:CE:8B:4F');
	});

	it('rejects invalid MAC addresses', () => {
		expect(isValidMacAddress('ZZ:7F:54:CE:8B:4F')).toBe(false);
		expect(isValidMacAddress('C8:7F:54:CE:8B')).toBe(false);
		expect(isValidMacAddress('not-a-mac')).toBe(false);
		expect(() => buildMagicPacket('invalid-mac')).toThrow();
	});

	it('computes broadcast IPv4 correctly', () => {
		expect(computeBroadcastIp('192.168.1.58', '255.255.255.0')).toBe('192.168.1.255');
		expect(computeBroadcastIp('10.20.4.12', '255.255.0.0')).toBe('10.20.255.255');
		expect(computeBroadcastIp('invalid')).toBe('255.255.255.255');
	});
});

describe('Device schemas and safety presets', () => {
	it('validates managed workstation and generic server schemas with OS metadata', () => {
		const workstation = CreateDeviceInputSchema.parse({
			siteId: 'site-home',
			name: 'POWERDUMMINI',
			kind: 'managed',
			deviceType: 'workstation',
			os: 'windows',
			osVersion: 'Windows 11 Pro',
			macAddress: 'c8-7f-54-ce-8b-4f',
			lanIp: '192.168.1.58',
		});

		expect(workstation.macAddress).toBe('C8:7F:54:CE:8B:4F');
		expect(workstation.kind).toBe('managed');
		expect(workstation.deviceType).toBe('workstation');
		expect(workstation.os).toBe('windows');
		expect(workstation.osVersion).toBe('Windows 11 Pro');

		const genericNas = CreateDeviceInputSchema.parse({
			siteId: 'site-home',
			name: 'Synology NAS',
			kind: 'generic',
			deviceType: 'nas',
			os: 'linux',
			macAddress: 'AA:BB:CC:DD:EE:FF',
		});
		expect(genericNas.kind).toBe('generic');
		expect(genericNas.deviceType).toBe('nas');
	});

	it('applies safe default powerPolicy for servers and workstations', () => {
		expect(getDefaultPowerPolicy('server')).toEqual({
			allowSleep: false,
			allowRestart: true,
			allowShutdown: false,
		});
		expect(getDefaultPowerPolicy('workstation')).toEqual({
			allowSleep: true,
			allowRestart: true,
			allowShutdown: true,
		});
	});

	it('rejects unsupported deviceType or os values', () => {
		expect(() =>
			DeviceSchema.parse({
				id: '1',
				userId: 'u1',
				siteId: 's1',
				name: 'Bad',
				kind: 'managed',
				deviceType: 'toaster',
				os: 'solaris',
				macAddress: 'AA:BB:CC:DD:EE:FF',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			})
		).toThrow();
	});
});
