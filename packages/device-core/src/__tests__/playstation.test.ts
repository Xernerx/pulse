/** @format */

import { describe, expect, it } from 'vitest';
import { parsePlayStationDdpResponse, parsePs3WebmanCpursx } from '../playstation.js';

describe('PlayStation DDP & PS3 webMAN MOD parsers', () => {
	it('parses PS4 Awake DDP response with running game', () => {
		const raw = [
			'HTTP/1.1 200 Ok',
			'host-id:AABBCCDDEEFF',
			'host-type:PS4',
			'host-name:PS4-LivingRoom',
			'host-request-port:997',
			'device-discovery-protocol-version:00020020',
			'system-version:11500011',
			'running-app-name:Bloodborne',
			'running-app-titleid:CUSA00207',
			'',
		].join('\r\n');

		const parsed = parsePlayStationDdpResponse(raw, '192.168.1.40', 'ps4');
		expect(parsed).toEqual({
			ip: '192.168.1.40',
			platform: 'ps4',
			state: 'awake',
			name: 'PS4-LivingRoom',
			hostId: 'AABBCCDDEEFF',
			systemVersion: '11500011',
			nowPlaying: 'Bloodborne',
			nowPlayingId: 'CUSA00207',
		});
	});

	it('parses PS4 Rest Mode (620 Server Standby)', () => {
		const raw = ['HTTP/1.1 620 Server Standby', 'host-id:AABBCCDDEEFF', 'host-type:PS4', 'host-name:PS4-LivingRoom', ''].join('\r\n');
		const parsed = parsePlayStationDdpResponse(raw, '192.168.1.40', 'ps4');
		expect(parsed?.state).toBe('standby');
		expect(parsed?.nowPlaying).toBeUndefined();
	});

	it('parses PS3 webMAN MOD /cpursx.ps3 temps, fan, storage, and game', () => {
		const html = `
			<html><body>
				<h2>Grand Theft Auto V</h2>
				<a href="/cpursx.ps3">CPU: 56°C | RSX: 59°C | FAN: 38% | HDD: 140.5 GB / 465.0 GB free</a>
			</body></html>
		`;
		const parsed = parsePs3WebmanCpursx(html, '192.168.1.41');
		expect(parsed.webmanActive).toBe(true);
		expect(parsed.state).toBe('awake');
		expect(parsed.cpuTempC).toBe(56);
		expect(parsed.gpuTempC).toBe(59);
		expect(parsed.fanPercent).toBe(38);
		expect(parsed.storageTotalGb).toBe(465);
		expect(parsed.storageUsedGb).toBe(324.5);
		expect(parsed.storagePercent).toBe(69.8);
		expect(parsed.nowPlaying).toBe('Grand Theft Auto V');
	});
});
