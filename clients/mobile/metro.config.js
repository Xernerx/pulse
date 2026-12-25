/** @format */

const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');
const sharedDir = path.resolve(monorepoRoot, 'packages/shared');

const config = getDefaultConfig(projectRoot);

// Watch only clients/mobile, packages/shared, and root node_modules (never Next.js .next caches)
config.watchFolders = [projectRoot, sharedDir, path.resolve(monorepoRoot, 'node_modules')];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules'), path.resolve(monorepoRoot, 'node_modules')];
config.resolver.unstable_enableSymlinks = true;

module.exports = config;
