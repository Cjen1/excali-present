import express from "express";
import cors from "cors";
import { createServer } from "http";
import { existsSync, mkdirSync } from "fs";
import { resolve, join } from "path";
import { parseArgs } from "util";
import { DocumentStore, ETagMismatchError } from "./documentStore.js";
import { writeSvgs } from "./export.js";
import type { SvgExportData } from "./types.js";

// EXCALI_PRESENT_DIST is set by the nix wrapper to point to the dist folder
// This avoids fragile __dirname-based path resolution
const DIST_PATH = process.env.EXCALI_PRESENT_DIST;

function printUsage() {
  console.error("Usage: excali-present <animations-folder> [--port <port>]");
  console.error("");
  console.error("Options:");
  console.error("  --port, -p  Port to listen on (default: 3000)");
  console.error("");
  console.error("Example: excali-present ./thesis-consensus/animations --port 8080");
}

async function main() {
  // Parse CLI arguments
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      port: { type: "string", short: "p", default: "3000" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    printUsage();
    process.exit(0);
  }

  const animationsPath = positionals[0];
  const PORT = parseInt(values.port as string, 10);

  if (!animationsPath) {
    printUsage();
    process.exit(1);
  }

  if (isNaN(PORT)) {
    console.error(`Invalid port: ${values.port}`);
    process.exit(1);
  }

  const resolvedPath = resolve(animationsPath);

  // Ensure animations directory exists
  if (!existsSync(resolvedPath)) {
    console.log(`Creating directory: ${resolvedPath}`);
    mkdirSync(resolvedPath, { recursive: true });
  }

  // Initialize document store (replaces Automerge)
  const store = new DocumentStore(resolvedPath);
  store.init();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "50mb" }));

  const server = createServer(app);

  // GET /api/document
  app.get("/api/document", (_req, res) => {
    const state = store.get();
    if (!state) {
      res.status(404).json({ error: "No document exists yet" });
      return;
    }
    res.setHeader("ETag", state.etag);
    res.setHeader("Content-Type", "application/json");
    res.send(state.content);
  });

  // PUT /api/document
  app.put("/api/document", (req, res) => {
    const ifMatch = req.headers["if-match"] as string | undefined;
    const content = JSON.stringify(req.body);

    try {
      const etag = store.write(content, ifMatch ?? null);
      res.setHeader("ETag", etag);
      res.json({ etag });
    } catch (err) {
      if (err instanceof ETagMismatchError) {
        res.setHeader("ETag", err.currentEtag ?? "");
        res.status(412).json({
          error: "ETag mismatch",
          currentEtag: err.currentEtag,
        });
        return;
      }
      console.error("Failed to save document:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // POST /api/svgs
  app.post("/api/svgs", (req, res) => {
    const svgData: SvgExportData[] = req.body;
    if (!Array.isArray(svgData) || svgData.length === 0) {
      res.status(400).json({ error: "Expected non-empty array of SVG data" });
      return;
    }
    try {
      writeSvgs(resolvedPath, svgData);
      console.log("SVG export complete!");
      res.json({ ok: true });
    } catch (err) {
      console.error("SVG export failed:", err);
      res.status(500).json({ error: "Export failed" });
    }
  });

  // GET /api/config
  app.get("/api/config", (_req, res) => {
    res.json({
      animationsPath: resolvedPath,
      folderName: resolvedPath.split("/").pop(),
    });
  });

  // Serve static files (Vite build output)
  if (DIST_PATH && existsSync(DIST_PATH)) {
    app.use(express.static(DIST_PATH));
    app.get("/", (_req, res) => {
      res.sendFile(join(DIST_PATH, "index.html"));
    });
  } else if (DIST_PATH) {
    console.error(`EXCALI_PRESENT_DIST is set to '${DIST_PATH}' but folder does not exist`);
    process.exit(1);
  } else {
    console.log("EXCALI_PRESENT_DIST not set - running in development mode.");
    console.log("For development, run 'pnpm dev' in a separate terminal for the frontend.");
  }

  // Start server
  server.listen(PORT, () => {
    console.log(`\nExcali-Present Server`);
    console.log(`=====================`);
    console.log(`Animations folder: ${resolvedPath}`);
    console.log(`\nOpen http://localhost:${PORT} in your browser`);
  });
}

main().catch(console.error);
