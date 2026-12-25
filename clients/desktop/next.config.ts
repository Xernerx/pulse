import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
	output: 'export',
	devIndicators: false,
	images: { unoptimized: true },
	transpilePackages: ['@xernerx/pulse-shared', '@xernerx/pulse-ui'],
};

export default nextConfig;
