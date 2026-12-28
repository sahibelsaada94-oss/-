import { useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import type { PdfReportSpec } from '../lib/reportBuilders';

interface ExportPdfButtonProps {
  label?: string;
  variant?: 'primary' | 'secondary' | 'soft';
  disabled?: boolean;
  getSpec: () => PdfReportSpec | null;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
  className?: string;
}

export function ExportPdfButton({
  label = 'تصدير PDF',
  variant = 'secondary',
  disabled = false,
  getSpec,
  onExportPdf,
  className = '',
}: ExportPdfButtonProps) {
  const [isExporting, setIsExporting] = useState(false);

  const handleClick = async () => {
    const spec = getSpec();
    if (!spec || isExporting) return;
    setIsExporting(true);
    try {
      await onExportPdf(spec);
    } finally {
      setIsExporting(false);
    }
  };

  const variantClasses =
    variant === 'primary'
      ? 'text-white bg-emerald-700 hover:bg-emerald-800 border border-transparent'
      : variant === 'soft'
      ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/80'
      : 'text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700';

  return (
    <button
      type="button"
      disabled={disabled || isExporting}
      onClick={handleClick}
      className={`px-3.5 py-2 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50 ${variantClasses} ${className}`}
    >
      {isExporting ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      ) : (
        <FileDown
          className={`w-3.5 h-3.5 shrink-0 ${
            variant === 'primary'
              ? 'text-white'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        />
      )}
      <span>{isExporting ? 'جارٍ التصدير...' : label}</span>
    </button>
  );
}
