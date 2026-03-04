import { createHash } from "crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import { join } from "path";

export interface DocumentState {
  content: string;
  etag: string;
}

export function computeEtag(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export class ETagMismatchError extends Error {
  readonly status = 412;
  constructor(public readonly currentEtag: string | null) {
    super("ETag mismatch");
  }
}

export class DocumentStore {
  private documentPath: string;
  private versionsDir: string;
  private state: DocumentState | null = null;

  constructor(animationsPath: string) {
    this.documentPath = join(animationsPath, "document.json");
    this.versionsDir = join(animationsPath, ".versions");
  }

  init(): void {
    if (!existsSync(this.versionsDir)) {
      mkdirSync(this.versionsDir, { recursive: true });
    }

    if (existsSync(this.documentPath)) {
      try {
        const content = readFileSync(this.documentPath, "utf-8");
        JSON.parse(content); // verify valid JSON
        this.state = { content, etag: computeEtag(content) };
      } catch {
        console.error(
          "document.json is corrupted, attempting recovery from backup..."
        );
        this.recoverFromBackup();
      }
    } else {
      this.state = null;
    }
  }

  private recoverFromBackup(): void {
    let files: string[];
    try {
      files = readdirSync(this.versionsDir);
    } catch {
      console.error("Failed to read versions directory");
      this.state = null;
      return;
    }

    // Filter to .json files matching the expected pattern: <timestamp>-<sha8>.json
    const backups = files
      .filter((f) => /^\d+-[a-f0-9]{8}\.json$/.test(f))
      .sort((a, b) => {
        // Sort by timestamp descending (newest first)
        const tsA = parseInt(a.split("-")[0], 10);
        const tsB = parseInt(b.split("-")[0], 10);
        return tsB - tsA;
      });

    for (const backup of backups) {
      try {
        const content = readFileSync(
          join(this.versionsDir, backup),
          "utf-8"
        );
        JSON.parse(content); // verify valid JSON

        // Verify SHA prefix in filename matches content
        const etag = computeEtag(content);
        const actualSha = etag.substring(0, 8);
        const filenameSha = backup.replace(/^\d+-/, "").replace(/\.json$/, "");

        if (actualSha !== filenameSha) {
          console.error(
            `Backup ${backup}: SHA mismatch (expected ${filenameSha}, got ${actualSha}), skipping`
          );
          continue;
        }

        // Valid backup found — restore it
        writeFileSync(this.documentPath, content, "utf-8");
        this.state = { content, etag };
        console.log(`Recovered document from backup: ${backup}`);
        return;
      } catch {
        console.error(`Backup ${backup} is invalid, skipping`);
        continue;
      }
    }

    console.error("No valid backups found, starting with null state");
    this.state = null;
  }

  get(): DocumentState | null {
    return this.state;
  }

  write(content: string, ifMatch: string | null): string {
    if (ifMatch !== null) {
      const currentEtag = this.state?.etag ?? null;
      if (currentEtag !== ifMatch) {
        throw new ETagMismatchError(currentEtag);
      }
    }

    const newEtag = computeEtag(content);

    // Write versioned backup FIRST
    const timestamp = Date.now();
    const shaPrefix = newEtag.substring(0, 8);
    const backupFilename = `${timestamp}-${shaPrefix}.json`;
    writeFileSync(join(this.versionsDir, backupFilename), content, "utf-8");

    // Atomic write: write to tmp, then rename
    const tmpPath = this.documentPath + ".tmp";
    writeFileSync(tmpPath, content, "utf-8");
    renameSync(tmpPath, this.documentPath);

    // Update in-memory state
    this.state = { content, etag: newEtag };

    // Thin versions (non-fatal)
    try {
      this.thinVersions();
    } catch (err) {
      console.error("Failed to thin versions:", err);
    }

    return newEtag;
  }

  private thinVersions(): void {
    const files = readdirSync(this.versionsDir);
    const backups = files
      .filter((f) => /^\d+-[a-f0-9]{8}\.json$/.test(f))
      .map((f) => ({
        filename: f,
        timestamp: parseInt(f.split("-")[0], 10),
      }))
      .sort((a, b) => b.timestamp - a.timestamp); // newest first

    if (backups.length === 0) return;

    const now = Date.now();
    const ONE_SECOND = 1000;
    const ONE_MINUTE = 60 * ONE_SECOND;
    const ONE_HOUR = 60 * ONE_MINUTE;
    const ONE_DAY = 24 * ONE_HOUR;

    const toKeep = new Set<string>();

    // Always keep the most recent backup
    toKeep.add(backups[0].filename);

    // Define buckets: [boundary, interval]
    // - Last 60 seconds: keep all (interval = 0 means keep all)
    // - Last hour: 1 per minute
    // - Last day: 1 per hour
    // - Beyond: 1 per day
    const buckets: Array<{ minAge: number; maxAge: number; interval: number }> =
      [
        { minAge: 0, maxAge: ONE_MINUTE, interval: 0 },
        { minAge: ONE_MINUTE, maxAge: ONE_HOUR, interval: ONE_MINUTE },
        { minAge: ONE_HOUR, maxAge: ONE_DAY, interval: ONE_HOUR },
        { minAge: ONE_DAY, maxAge: Infinity, interval: ONE_DAY },
      ];

    for (const bucket of buckets) {
      const inBucket = backups.filter((b) => {
        const age = now - b.timestamp;
        return age >= bucket.minAge && age < bucket.maxAge;
      });

      if (bucket.interval === 0) {
        // Keep all in this bucket
        for (const b of inBucket) {
          toKeep.add(b.filename);
        }
      } else {
        // Group by interval slot, keep most recent in each slot
        const slots = new Map<number, (typeof inBucket)[0]>();
        for (const b of inBucket) {
          const slot = Math.floor(b.timestamp / bucket.interval);
          const existing = slots.get(slot);
          if (!existing || b.timestamp > existing.timestamp) {
            slots.set(slot, b);
          }
        }
        for (const b of slots.values()) {
          toKeep.add(b.filename);
        }
      }
    }

    // Delete files not in toKeep
    for (const b of backups) {
      if (!toKeep.has(b.filename)) {
        try {
          unlinkSync(join(this.versionsDir, b.filename));
        } catch {
          // Ignore deletion errors
        }
      }
    }
  }
}
