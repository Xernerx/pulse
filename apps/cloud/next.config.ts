import type { NextConfig } from 'next';

const useStandalone = process.env.NEXT_OUTPUT_STANDALONE === 'true' || process.platform !== 'win32';

const nextConfig: NextConfig = {
	...(useStandalone ? { output: 'standalone' } : {}),
	transpilePackages: ['@xernerx/pulse-shared', '@xernerx/pulse-ui'],
	serverExternalPackages: ['mongoose'],
	async headers() {
		return [
			{
				source: '/api/:path*',
				headers: [
					{ key: 'Access-Control-Allow-Origin', value: '*' },
					{ key: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS' },
					{ key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
				],
			},
		];
	},
};

export default nextConfig;
