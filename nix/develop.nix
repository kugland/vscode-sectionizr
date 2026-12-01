{inputs, ...}: {
  perSystem = {
    pkgs,
    lib,
    system,
    ...
  }: let
    # VS Code is unfree; allow just that one package for the integration tests.
    vscode =
      (import inputs.nixpkgs {
        inherit system;
        config.allowUnfreePredicate = pkg: lib.getName pkg == "vscode";
      }).vscode;

    # The test runner needs the Electron binary, not the `code` CLI wrapper
    # (which detaches and exits 0 immediately). Only the Linux layout is
    # known here; elsewhere the tests fall back to a downloaded VS Code.
    vscodeExecutable =
      lib.optionalString (pkgs.stdenv.hostPlatform.isLinux && lib.meta.availableOn pkgs.stdenv.hostPlatform vscode)
      "${vscode}/lib/vscode/code";
  in {
    devshells.default = {
      packages = with pkgs; [
        nodejs
        typescript-language-server
      ];
      env = lib.optional (vscodeExecutable != "") {
        name = "VSCODE_TEST_EXECUTABLE";
        value = vscodeExecutable;
      };
      commands = [
        {
          help = "Install npm dependencies";
          name = "deps";
          command = "npm ci";
        }
        {
          help = "Build the extension bundle";
          name = "build";
          command = "npm run compile -- \"$@\"";
        }
        {
          help = "Run the unit tests (vitest)";
          # Not named `test`: that would be shadowed by the shell builtin.
          name = "check";
          command = "npm run test -- \"$@\"";
        }
        {
          help = "Run the VS Code integration tests (Nix VS Code on Linux, downloaded elsewhere)";
          name = "check-integration";
          command = "npm run test:integration";
        }
        {
          help = "Typecheck the sources and check them with Biome";
          name = "lint";
          command = "npm run typecheck && npm run lint";
        }
        {
          help = "Package the extension as a .vsix";
          name = "package";
          command = "npm run package";
        }
      ];
    };
  };
}
