{
  description = "Excali-Present: CLI tool for Excalidraw-based presentation animations";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};

        filteredSrc = pkgs.lib.cleanSourceWith {
          src = ./.;
          filter = path: type:
            let
              baseName = baseNameOf (toString path);
            in
              !(
                baseName == "node_modules" ||
                baseName == "dist" ||
                baseName == "dist-server" ||
                baseName == ".git" ||
                baseName == "result" ||
                pkgs.lib.hasSuffix ".md" baseName
              );
        };

        excali-present = pkgs.stdenv.mkDerivation {
          pname = "excali-present";
          version = "0.0.1";
          src = filteredSrc;

          nativeBuildInputs = with pkgs; [
            nodejs
            pnpm
            pnpmConfigHook
            makeWrapper
          ];

          # pnpm configuration
          pnpmDeps = pkgs.fetchPnpmDeps {
            pname = "excali-present";
            version = "0.0.1";
            src = filteredSrc;
            fetcherVersion = 1;
            # To update: nix build .#excali-present 2>&1 | grep "got:"
            hash = "sha256-idXqJhMY196C4YahZBrjwiDESAhX3vjl43H91N5XmSQ=";
          };

          buildPhase = ''
            runHook preBuild
            pnpm build
            runHook postBuild
          '';

          installPhase = ''
            runHook preInstall

            mkdir -p $out/lib/excali-present
            cp -r dist $out/lib/excali-present/
            cp -r dist-server $out/lib/excali-present/
            cp -r node_modules $out/lib/excali-present/
            cp package.json $out/lib/excali-present/

            mkdir -p $out/bin
            makeWrapper ${pkgs.nodejs}/bin/node $out/bin/excali-present \
              --add-flags "$out/lib/excali-present/dist-server/index.js" \
              --set NODE_PATH "$out/lib/excali-present/node_modules" \
              --set EXCALI_PRESENT_DIST "$out/lib/excali-present/dist"

            runHook postInstall
          '';

          meta = with pkgs.lib; {
            description = "CLI tool for Excalidraw-based presentation animations";
            license = licenses.mit;
            mainProgram = "excali-present";
          };
        };
      in
      {
        packages.default = excali-present;
        packages.excali-present = excali-present;

        devShells.default = pkgs.mkShell {
          buildInputs = with pkgs; [
            nodejs
            pnpm
          ];

          shellHook = ''
            echo "Excali-Present Development Shell"
            echo "================================="
            echo "Run 'pnpm install' if you haven't already"
            echo ""
            echo "Commands:"
            echo "  pnpm dev              # Start Vite dev server"
            echo "  pnpm dev:server PATH  # Start backend server"
            echo "  pnpm build            # Build for production"
            echo "  pnpm start PATH       # Build and run server"
            echo ""
            echo "Or use: nix run . -- ./path/to/animations [--port 3000]"
          '';
        };
      }
    );
}
