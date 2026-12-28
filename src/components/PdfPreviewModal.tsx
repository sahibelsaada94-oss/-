import { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, Printer, X } from 'lucide-react';
import type { Organization } from '../types/ledger';
import type { PdfReportSpec } from '../lib/reportBuilders';
import {
  downloadPdfReport,
  renderReportToPageImages,
} from '../lib/pdfRenderer';

interface PdfPreviewModalProps {
  spec: PdfReportSpec | null;
  organization?: Organization;
  onClose: () => void;
}

export function PdfPreviewModal({
  spec,
  organization,
  onClose,
}: PdfPreviewModalProps) {
  const [pageImages, setPageImages] = useState<string[]>([]);
  const [isRendering, setIsRendering] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    if (!spec) {
      setPageImages([]);
      setDownloadedNotice(false);
      setRenderError(null);
      return;
    }

    let cancelled = false;
    setIsRendering(true);
    setDownloadedNotice(false);
    setRenderError(null);

    renderReportToPageImages(spec, organization)
      .then((imgs) => {
        if (!cancelled) {
          setPageImages(imgs);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRenderError((err as Error).message || 'تعذر تجهيز معاينة PDF.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [spec, organization]);

  if (!spec) return null;

  const handleDownload = async () => {
    setIsDownloading(true);
    setRenderError(null);
    try {
      await downloadPdfReport(spec, organization);
      setDownloadedNotice(true);
    } catch (err) {
      setRenderError((err as Error).message || 'تعذر تنزيل ملف PDF.');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-modal-title"
      data-pdf-print-area="true"
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-4 print:static print:bg-white print:p-0"
    >
      <div className="bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl print:max-w-none print:max-h-none print:border-0 print:shadow-none print:bg-white">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div>
              <h3
                id="pdf-preview-modal-title"
                className="text-sm lg:text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {spec.title}
              </h3>
              <p dir="ltr" className="text-xs font-mono text-slate-500 dark:text-slate-400 text-right">
                {spec.filename} · {pageImages.length || 1} A4
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {downloadedNotice && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 ml-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>تم تحميل ملف PDF</span>
              </span>
            )}
            <button
              type="button"
              disabled={isRendering || isDownloading}
              onClick={handleDownload}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isDownloading ? 'جارٍ التوليد...' : 'تحميل ملف PDF'}</span>
            </button>
            <button
              type="button"
              disabled={isRendering}
              onClick={() => window.print()}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>
            <button
              type="button"
              aria-label="إغلاق معاينة التقرير"
              onClick={onClose}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Rendered A4 Pages Preview */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6 print:p-0 print:overflow-visible">
          {renderError && (
            <div
              role="alert"
              className="p-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300"
            >
              {renderError}
            </div>
          )}

          {isRendering ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg h-96 animate-pulse flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              جارٍ تنسيق صفحات التقرير بصيغة PDF...
            </div>
          ) : (
            pageImages.map((src, idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 dark:border-slate-700 rounded-lg shadow-sm overflow-hidden mx-auto max-w-[820px] print:border-0 print:shadow-none print:max-w-none print:break-after-page"
              >
                <img
                  src={src}
                  alt={`${spec.title} - صفحة ${idx + 1}`}
                  className="w-full h-auto block"
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
