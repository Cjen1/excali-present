# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Excali-Present is a CLI tool for creating animated presentations using Excalidraw. It serves a web UI on localhost that reads/writes to a folder, exporting SVGs for Typst consumption.

## Commands

Run with nix (recommended):
```bash
nix run . -- ./path/to/animations              # Start on default port 3000
nix run . -- ./path/to/animations --port 8080  # Start on custom port
```

Development (two terminals):
```bash
nix develop                                    # Enter dev shell
pnpm install                                   # Install dependencies (first time)
pnpm dev                                       # Terminal 1: Vite dev server
pnpm dev:server ./path/to/animations           # Terminal 2: Express server
```

Production (manual):
```bash
pnpm build                                     # Build frontend
pnpm start ./path/to/animations --port 3000    # Run server
```

## Architecture

### Tech Stack
- **Frontend**: Vite + React + TypeScript
- **UI**: shadcn/ui (Radix + Tailwind v4)
- **Drawing**: @excalidraw/excalidraw
- **Sync**: REST API (fetch, ETag-based optimistic concurrency)
- **Server**: Express

### Data Flow
1. Server loads document from `document.json` on startup, serves via REST
2. Client fetches document on load via `GET /api/document`
3. Client saves periodically (~1s debounce) via `PUT /api/document` with ETag
4. Export: Client generates SVGs, POSTs to `POST /api/svgs`, server writes to disk
5. Versioned backups stored in `.versions/` with time-based thinning

### Key Files
- `server/index.ts` - CLI entry, Express server with REST endpoints, SVG export
- `server/documentStore.ts` - Document persistence with versioning and integrity checks
- `server/export.ts` - SVG file writing
- `src/App.tsx` - Main app with Excalidraw canvas and export logic
- `src/lib/api.ts` - REST API client (loadDocument, saveDocument, exportSvgs)

### Data Model
- `document.json` stores native Excalidraw format (`ExcalidrawElement[]` as the elements array)
- SVG export uses `POST /api/svgs` with body:
```typescript
interface SvgExportData {
  baseName: string;       // Frame name (e.g. "frame-name")
  subslides: string[];    // Array of SVG content strings, ordered by x position
}
```

### Export Algorithm
1. Find all frames with names
2. Group by frame name, sort by x position
3. Export each frame's contents to SVG (excluding frame border)
4. POST to `/api/svgs`, server clears old SVGs, writes new ones as `{baseName}-{index}.svg`
5. Server writes `manifest.json` mapping baseName to list of filenames

### Output Structure
```
animations/
├── .versions/            # Versioned backups
├── document.json         # Excalidraw document
├── manifest.json         # Maps frame names to SVG filenames
├── frame-name-1.svg      # Exported SVGs (named by frame, numbered by subslide)
├── frame-name-2.svg
└── other-frame-1.svg
```

## Notes

- Excalidraw has peer dependency warnings for React 19 (expects React 18) but works
- Use pnpm for package management
- Path alias `@/` maps to `./src/`
- Frame size: 960x486 (16:9 minus 10% for title)
