const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('usdz', 'glb');
// The 3D experiment's Python tools and outputs are not part of the app.
config.resolver.blockList = [
  ...[config.resolver.blockList ?? []].flat(),
  /\/experiments\/phase0\/(\.venv|\.tools|assets|out|photos)\/.*/,
];

// three 0.188's CommonJS entry calls a Node-only API and crashes on phones, and
// Fiber requires that entry. Send every import to the ES module build instead.
const threeModule = require('path').join(__dirname, 'node_modules/three/build/three.module.js');
config.resolver.resolveRequest = (context, moduleName, platform) =>
  moduleName === 'three'
    ? { type: 'sourceFile', filePath: threeModule }
    : context.resolveRequest(context, moduleName, platform);

module.exports = config;
