export interface SvgExportData {
  baseName: string;
  subslides: string[];
}

export interface DocumentResponse {
  data: Record<string, unknown>;
  etag: string;
}

/** Fetch current document from server. Returns null if no document exists. */
export async function loadDocument(): Promise<DocumentResponse | null> {
  const res = await fetch("/api/document");
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to load document: ${res.status}`);

  const etag = res.headers.get("etag");
  if (!etag) throw new Error("Server did not return ETag");

  const data = await res.json();
  return { data, etag };
}

/**
 * Save document to server.
 * @param data - Excalidraw scene data
 * @param ifMatch - Current ETag for optimistic concurrency, or null for force write
 * @returns Object with etag on success, or conflict info on 412
 */
export async function saveDocument(
  data: Record<string, unknown>,
  ifMatch: string | null
): Promise<{ etag: string } | { conflict: true; currentEtag: string | null }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (ifMatch) {
    headers["If-Match"] = ifMatch;
  }

  const res = await fetch("/api/document", {
    method: "PUT",
    headers,
    body: JSON.stringify(data),
  });

  if (res.status === 412) {
    const body = await res.json();
    return { conflict: true, currentEtag: body.currentEtag ?? null };
  }

  if (!res.ok) throw new Error(`Failed to save document: ${res.status}`);

  const body = await res.json();
  return { etag: body.etag };
}

/** Export SVGs to server */
export async function exportSvgs(svgData: SvgExportData[]): Promise<void> {
  const res = await fetch("/api/svgs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(svgData),
  });

  if (!res.ok) throw new Error(`SVG export failed: ${res.status}`);
}
