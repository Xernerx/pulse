/** @format */

import { defineConfig } from 'tsup';

export default defineConfig({
	entry: ['src/main/index.ts', 'src/main/preload.ts', 'src/main/boot-agent.ts'],
	outDir: 'dist-electron',
	format: ['cjs'],
	platform: 'node',
	splitting: false,
	clean: true,
	external: ['electron', 'bufferutil', 'utf-8-validate'],
	noExternal: [/^(?!electron$|electron\/|bufferutil$|utf-8-validate$|node:).+/],
});
