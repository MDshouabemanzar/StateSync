import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  FileCode,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import type { ExportFormat } from '../utils/workspaceExport';

interface ExportMenuProps {
  lastExportedFormat: ExportFormat | null;
  onExport: (format: ExportFormat) => void;
}

const FORMAT_LABELS: Record<ExportFormat, string> = {
  json: 'Exported JSON',
  pdf: 'Exported PDF',
  doc: 'Exported Docs',
};

export function ExportMenu({ lastExportedFormat, onExport }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleChoose = (format: ExportFormat) => {
    setOpen(false);
    onExport(format);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="export-workspace-menu-btn"
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-200 transition-colors whitespace-nowrap"
      >
        {lastExportedFormat ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            <span>{FORMAT_LABELS[lastExportedFormat]}</span>
          </>
        ) : (
          <>
            <Download className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
            <span>Export</span>
          </>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Export workspace options"
          data-testid="export-workspace-menu"
          className="absolute right-0 mt-1.5 w-64 rounded-lg border border-slate-200 bg-white shadow-lg py-1.5 z-30"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => handleChoose('pdf')}
            data-testid="export-pdf-option"
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 flex items-start gap-2.5 transition-colors"
          >
            <FileText className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Export PDF</div>
              <div className="text-[11px] text-slate-500">
                Stage-by-stage report with task status, summaries, and images
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => handleChoose('doc')}
            data-testid="export-doc-option"
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 flex items-start gap-2.5 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Export Docs (.doc)</div>
              <div className="text-[11px] text-slate-500">
                Formatted document for Google Docs & Microsoft Word
              </div>
            </div>
          </button>

          <div className="my-1 border-t border-slate-100" />

          <button
            type="button"
            role="menuitem"
            onClick={() => handleChoose('json')}
            data-testid="export-json-option"
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 flex items-start gap-2.5 transition-colors"
          >
            <FileCode className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Export JSON</div>
              <div className="text-[11px] text-slate-500">
                Full portable configuration backup
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
