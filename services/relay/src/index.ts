import { createRelayServer } from '@xernerx/pulse-relay-core';

const port = Number(process.env.PORT || 5000);
const host = process.env.HOST || '0.0.0.0';
const jwtSecret = process.env.JWT_SECRET || 'xernerx-pulse-dev-jwt-secret-change-in-production';
const internalSecret = process.env.RELAY_INTERNAL_SECRET || 'xernerx-pulse-dev-internal-secret';
const cloudApiUrl = process.env.PULSE_CLOUD_INTERNAL_URL || process.env.PULSE_API_URL || 'https://pulse.xernerx.com';

async function main() {
	const relay = await createRelayServer({
		jwtSecret,
		internalSecret,
		cloudApiUrl,
		commandTimeoutMs: Number(process.env.COMMAND_TIMEOUT_MS || 8000),
		logger: process.env.NODE_ENV !== 'test',
	});

	const addr = await relay.start(port, host);
	console.log(`[xernerx-pulse-relay] Listening on ${addr}`);

	const shutdown = async () => {
		console.log('[xernerx-pulse-relay] Shutting down...');
		await relay.stop();
		process.exit(0);
	};

	process.on('SIGINT', shutdown);
	process.on('SIGTERM', shutdown);
}

main().catch((err) => {
	console.error('[xernerx-pulse-relay] Fatal startup error:', err);
	process.exit(1);
});
