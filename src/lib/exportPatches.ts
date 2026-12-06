declare global {
  interface Window {
    __eleveExportPatchesInstalled?: boolean;
  }
}

// Os ajustes de texto do jsPDF ficam em ./jspdf.ts (aplicados só quando um PDF é gerado).

function patchWordHtml(html: string) {
  let next = html;
  next = next.replace(
    /@page Section1 \{[\s\S]*?\n\}/,
    `@page Section1 {
  size: 21cm 29.7cm;
  margin: 3.55cm 0 2.15cm 0;
  mso-header-margin: 0cm;
  mso-footer-margin: 0.72cm;
  mso-header: h1;
  mso-footer: f1;
}`,
  );
  next = next.replace(
    /div\.Section1 \{ page: Section1; \}/,
    "div.Section1 { page: Section1; margin-left: 1.94cm; margin-right: 1.94cm; }",
  );
  next = next.replace(/body \{ font-family:/, "body { margin: 0; padding: 0; font-family:");
  next = next.replace(
    /\.header-table \{ background: #062B59; \}/,
    ".header-table { width: 21cm !important; margin: 0 !important; background: #062B59; border-collapse: collapse; table-layout: fixed; }",
  );
  next = next.replace(
    /\.header-table td \{ padding: 6pt 0; vertical-align: middle; text-align: center; \}/,
    ".header-table td { height: 67.5pt; padding: 0; vertical-align: middle; text-align: center; background: #062B59; }",
  );
  return next;
}

function installLegacyWordBlobPatch() {
  if (typeof window === "undefined") return;
  const NativeBlob = window.Blob;
  if ((NativeBlob as any).__eleveWordPatched) return;

  class EleveBlob extends NativeBlob {
    static __eleveWordPatched = true;

    constructor(blobParts?: BlobPart[], options?: BlobPropertyBag) {
      const isLegacyWord = Boolean(options?.type?.toLowerCase().includes("application/msword"));
      if (!isLegacyWord || !blobParts?.length) {
        super(blobParts, options);
        return;
      }
      const patchedParts = blobParts.map((part) => {
        if (typeof part !== "string") return part;
        if (!part.includes("mso-element:header") || !part.includes("@page Section1")) return part;
        return patchWordHtml(part);
      });
      super(patchedParts, options);
    }
  }

  window.Blob = EleveBlob as typeof Blob;
}

function migrateDocumentLibraryDefaults() {
  if (typeof window === "undefined") return;
  const marker = "eleve:documents:defaults-v4";
  try {
    if (window.localStorage.getItem(marker)) return;
    window.localStorage.removeItem("eleve:document-templates:v3");
    window.localStorage.setItem(marker, "1");
  } catch {
    // localStorage can be disabled in hardened browsers; the page still loads
    // the in-memory defaults and remains fully functional.
  }
}

export function installExportPatches() {
  if (typeof window === "undefined") return;
  if (window.__eleveExportPatchesInstalled) return;
  installLegacyWordBlobPatch();
  migrateDocumentLibraryDefaults();
  window.__eleveExportPatchesInstalled = true;
}

installExportPatches();
