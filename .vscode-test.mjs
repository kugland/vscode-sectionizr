import { defineConfig } from "@vscode/test-cli";

// Set VSCODE_TEST_EXECUTABLE to test against a local VS Code instead of a
// downloaded one (e.g. on NixOS, where downloaded binaries don't run). It
// must point at the Electron binary itself, not the `code` CLI launcher: the
// launcher detaches and exits 0 at once, which looks like a passing run.
const executable = process.env.VSCODE_TEST_EXECUTABLE;

export default defineConfig({
  // Listed explicitly rather than globbed: a glob that matches nothing makes
  // the run "pass" with zero tests, which the minimatch override once caused.
  // See https://github.com/kugland/vscode-sectionizr/issues/16.
  files: ["out/test/integration/extension.test.js"],
  ...(executable
    ? { useInstallation: { fromPath: executable } }
    : { version: "stable" }),
  mocha: { timeout: 20000, ui: "bdd" },
});
