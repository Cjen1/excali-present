# Excali-Present

A CLI tool for creating animated presentations using Excalidraw. Serves a web UI that reads/writes to a folder, exporting SVGs for Typst consumption.

## Quick Start

```bash
nix run . -- ./path/to/animations              # Start on default port 3000
nix run . -- ./path/to/animations --port 8080  # Custom port
```

## Development

```bash
nix develop          # Enter dev shell (or use direnv)
pnpm install         # Install dependencies (first time)
pnpm dev:all         # Run frontend + backend concurrently
```

Or run frontend and backend separately:

```bash
pnpm dev                                # Vite dev server (port 5173)
pnpm dev:server ./path/to/animations    # Express server (port 3000)
```

## How It Works

1. Server loads `document.json` from the animations folder
2. Client opens Excalidraw in the browser, fetches document via REST API
3. Edits are saved periodically (~1s debounce) with ETag-based concurrency
4. Export: frames are grouped by name, sorted by x position, rendered to SVG
5. SVGs are written to the animations folder with a `manifest.json`

## Output

```
animations/
├── document.json         # Excalidraw document
├── manifest.json         # Maps frame names to SVG filenames
├── frame-name-1.svg      # Exported SVGs
├── frame-name-2.svg
└── .versions/            # Versioned backups
```

Use the output in Typst with polylux -- see `example/` for a working demo.
