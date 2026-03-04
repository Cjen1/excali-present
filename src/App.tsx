import { useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw, exportToSvg } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

const SVG_DOCUMENT_PREAMBLE = `<?xml version="1.0" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
`;
import "@excalidraw/excalidraw/index.css";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { loadDocument, saveDocument, exportSvgs } from "@/lib/api";
import type { SvgExportData } from "@/lib/api";

const FRAME_WIDTH = 960;
const FRAME_HEIGHT = 486;

const initialFrame = {
  type: "frame" as const,
  id: "slide-frame",
  x: 0,
  y: 0,
  width: FRAME_WIDTH,
  height: FRAME_HEIGHT,
  angle: 0,
  strokeColor: "#000000",
  backgroundColor: "transparent",
  fillStyle: "solid" as const,
  strokeWidth: 2,
  strokeStyle: "solid" as const,
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  index: "a0" as const,
  roundness: null,
  seed: 12345,
  version: 1,
  versionNonce: 67890,
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
  name: null,
};

type SaveStatus = "idle" | "saving" | "saved" | "conflict" | "error";

function App() {
  const [initialData, setInitialData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [exporting, setExporting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const excalidrawApiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const etagRef = useRef<string | null>(null);

  // Load document on mount
  useEffect(() => {
    loadDocument()
      .then((result) => {
        if (result) {
          setInitialData(result.data);
          etagRef.current = result.etag;
        }
        setLoading(false);
      })
      .catch((err) => {
        setError(err);
        setLoading(false);
      });
  }, []);

  const doSave = useCallback(async (force: boolean = false) => {
    const api = excalidrawApiRef.current;
    if (!api) return;

    setSaveStatus("saving");

    const elements = api.getSceneElements();
    const appState = api.getAppState();
    const files = api.getFiles();

    const sceneData = {
      type: "excalidraw",
      version: 2,
      source: "excali-present",
      elements: Array.from(elements),
      appState: {
        viewBackgroundColor: appState.viewBackgroundColor,
      },
      files,
    };

    try {
      const result = await saveDocument(sceneData, force ? null : etagRef.current);

      if ("conflict" in result) {
        console.warn("Save conflict: server has a newer version");
        setSaveStatus("conflict");
        return;
      }

      etagRef.current = result.etag;
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 1000);
    } catch (err) {
      console.error("Save failed:", err);
      setSaveStatus("error");
    }
  }, []);

  const handleChange = useCallback(
    (_elements: readonly ExcalidrawElement[]) => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }

      debounceRef.current = setTimeout(() => {
        doSave(false);
      }, 1000);
    },
    [doSave]
  );

  const handleForceSave = useCallback(() => {
    doSave(true);
  }, [doSave]);

  const handleExport = async () => {
    if (!excalidrawApiRef.current || exporting) return;
    setExporting(true);

    const api = excalidrawApiRef.current;
    const elements = api.getSceneElements();
    const files = api.getFiles();

    const frames = elements.filter(
      (el): el is typeof el & { type: "frame"; name: string } =>
        el.type === "frame" && typeof el.name === "string" && el.name.length > 0
    );

    if (frames.length === 0) {
      console.log("No named frames found to export");
      setExporting(false);
      return;
    }

    const framesByName = new Map<string, typeof frames>();
    for (const frame of frames) {
      const existing = framesByName.get(frame.name) || [];
      existing.push(frame);
      framesByName.set(frame.name, existing);
    }

    const svgExports: SvgExportData[] = [];

    for (const [name, frameGroup] of framesByName) {
      const sorted = [...frameGroup].sort((a, b) => a.x - b.x);
      const subslides: string[] = [];

      for (let i = 0; i < sorted.length; i++) {
        const frame = sorted[i];
        const frameElements = elements.filter((el) => el.frameId === frame.id);

        try {
          const svg = await exportToSvg({
            elements: frameElements,
            files,
            appState: {
              exportWithDarkMode: false,
              exportBackground: true,
              viewBackgroundColor: "#ffffff",
            },
            exportingFrame: frame,
          });

          subslides.push(SVG_DOCUMENT_PREAMBLE + svg.outerHTML);
          console.log(`Prepared: ${name} subslide ${i + 1}`);
        } catch (err) {
          console.error(`Failed to export ${name} subslide ${i + 1}:`, err);
        }
      }

      if (subslides.length > 0) {
        svgExports.push({ baseName: name, subslides });
      }
    }

    if (svgExports.length === 0) {
      console.log("No SVGs to export");
      setExporting(false);
      return;
    }

    try {
      await exportSvgs(svgExports);
      console.log(`Exported ${svgExports.length} SVG group(s)`);
    } catch (err) {
      console.error("SVG export failed:", err);
    }

    setExporting(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-red-500">Error: {error.message}</p>
      </div>
    );
  }

  const elements = initialData?.elements
    ? (initialData.elements as unknown[])
    : [initialFrame];

  const statusLabel: Record<SaveStatus, string> = {
    idle: "",
    saving: "Saving...",
    saved: "Saved",
    conflict: "Conflict! Use Force Save or reload",
    error: "Save failed",
  };

  return (
    <div className="flex flex-col h-screen">
      <header className="flex items-center justify-between px-4 py-2 border-b border-border bg-card">
        <h1 className="text-lg font-semibold">Excali-Present</h1>
        <div className="flex items-center gap-2">
          {saveStatus !== "idle" && (
            <span
              className={`text-sm ${
                saveStatus === "conflict" || saveStatus === "error"
                  ? "text-red-500"
                  : "text-muted-foreground"
              }`}
            >
              {statusLabel[saveStatus]}
            </span>
          )}
          {saveStatus === "conflict" && (
            <Button variant="destructive" size="sm" onClick={handleForceSave}>
              Force Save
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting}>
            {exporting && <Loader2 className="h-4 w-4 animate-spin" />}
            Export SVGs
          </Button>
        </div>
      </header>

      <div className="flex-1">
        <Excalidraw
          excalidrawAPI={(api) => {
            excalidrawApiRef.current = api;
          }}
          initialData={{
            elements: elements as never[],
            scrollToContent: true,
            appState: {
              zoom: { value: 0.3 as never },
              ...(initialData?.appState as Record<string, unknown> || {}),
            },
          }}
          onChange={handleChange}
        />
      </div>
    </div>
  );
}

export default App;
