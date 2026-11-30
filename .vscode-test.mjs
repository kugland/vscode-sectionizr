import { defineConfig } from "@vscode/test-cli";

export default defineConfig({
  // Listed explicitly rather than globbed: a glob that matches nothing makes
  // the run "pass" with zero tests, which the minimatch override once caused.
  // See https://github.com/kugland/vscode-sectionizr/issues/16.
  files: ["out/test/integration/extension.test.js"],
  version: "stable",
  mocha: { timeout: 20000, ui: "bdd" },
});
