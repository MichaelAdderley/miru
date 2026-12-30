// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // These describe 3D objects, not web elements, so the web property names don't apply.
    files: ['src/components/model-viewer.tsx'],
    rules: { 'react/no-unknown-property': 'off' },
  },
  {
    // Metro only bundles 3D files that are named in a require.
    files: ['src/lib/fixture.ts'],
    rules: { '@typescript-eslint/no-require-imports': ['warn', { allow: ['\\.(usdz|glb)$'] }] },
  },
]);
