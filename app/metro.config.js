// Metro config — make Expo aware of the pnpm monorepo so it can resolve
// @laundry/shared from packages/shared and hoisted deps from the root.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..");

const config = getDefaultConfig(projectRoot);

// 1. Watch the entire monorepo so changes in /packages/shared hot-reload.
config.watchFolders = [workspaceRoot];

// 2. Resolve modules from both the app's and the workspace's node_modules.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

// 3. Prevent Metro from trying to symlink-hoist dependencies it shouldn't.
config.resolver.disableHierarchicalLookup = true;

module.exports = config;
