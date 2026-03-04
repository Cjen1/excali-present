import { readdirSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";
import type { SvgExportData } from "./types.js";

export function clearSvgs(animationsPath: string) {
  const files = readdirSync(animationsPath);
  for (const file of files) {
    if (file.endsWith(".svg")) {
      unlinkSync(join(animationsPath, file));
      console.log(`Deleted: ${file}`);
    }
  }
}

export function writeSvgs(animationsPath: string, svgData: SvgExportData[]) {
  // Clear existing SVGs first
  clearSvgs(animationsPath);

  // Build manifest: baseName -> list of filenames
  const manifest: Record<string, string[]> = {};

  // Write each SVG group
  for (const { baseName, subslides } of svgData) {
    const filenames: string[] = [];

    for (let i = 0; i < subslides.length; i++) {
      const filename = `${baseName}-${i + 1}.svg`;
      const svgPath = join(animationsPath, filename);
      writeFileSync(svgPath, subslides[i], "utf-8");
      console.log(`Exported: ${filename}`);
      filenames.push(filename);
    }

    manifest[baseName] = filenames;
  }

  // Write manifest.json
  const manifestPath = join(animationsPath, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
  console.log(`Exported: manifest.json`);
}
