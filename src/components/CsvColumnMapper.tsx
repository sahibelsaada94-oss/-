import { AlertTriangle, CheckCircle2, Columns3, RotateCcw } from 'lucide-react';
import type {
  CsvColumnField,
  CsvColumnInspection,
  CsvColumnMapping,
  CsvDelimiter,
  SupportedCurrency,
} from '../types/ledger';
import { formatCurrency, formatSar } from '../utils/formatters';

export interface ParsedBankCsvPreviewRow {
  bankName: string;
  reference: string;
  valueDate: string;
  description: string;
  currency: SupportedCurrency;
  exchangeRateToSar: number;
  originalCreditAmount: number;
  creditAmount: number;
}

interface CsvColumnMapperProps {
  inspection: CsvColumnInspection;
  mapping: CsvColumnMapping;
  onMappingChange: (next: CsvColumnMapping) => void;
  onResetMapping: () => void;
  delimiter: CsvDelimiter | 'auto';
  onDelimiterChange: (next: CsvDelimiter | 'auto') => void;
  hasHeaderRow: boolean;
  onHasHeaderRowChange: (next: boolean) => void;
  defaultBankName: string;
  defaultCurrency: SupportedCurrency;
  previewRows: ParsedBankCsvPreviewRow[];
}

interface FieldDescriptor {
  key: CsvColumnField;
  label: string;
  required: boolean;
  fallbackLabel: string;
}

export function CsvColumnMapper({
  inspection,
  mapping,
  onMappingChange,
  onResetMapping,
  delimiter,
  onDelimiterChange,
  hasHeaderRow,
  onHasHeaderRowChange,
  defaultBankName,
  defaultCurrency,
  previewRows,
}: CsvColumnMapperProps) {
  const fields: FieldDescriptor[] = [
    {
      key: 'creditAmount',
      label: 'المبلغ الدائن (الإيداع)',
      required: true,
      fallbackLabel: '— اختر عمود المبلغ —',
    },
    {
      key: 'description',
      label: 'الوصف / البيان',
      required: true,
      fallbackLabel: '— اختر عمود الوصف —',
    },
    {
      key: 'valueDate',
      label: 'تاريخ العملية',
      required: false,
      fallbackLabel: '— تاريخ اليوم تلقائياً —',
    },
    {
      key: 'reference',
      label: 'رقم المرجع',
      required: false,
      fallbackLabel: '— توليد مرجع تلقائي —',
    },
    {
      key: 'bankName',
      label: 'اسم البنك',
      required: false,
      fallbackLabel: `— الافتراضي (${defaultBankName}) —`,
    },
    {
      key: 'currency',
      label: 'العملة',
      required: false,
      fallbackLabel: `— الافتراضي (${defaultCurrency}) —`,
    },
    {
      key: 'exchangeRate',
      label: 'سعر الصرف',
      required: false,
      fallbackLabel: '— سعر الصرف الافتراضي —',
    },
  ];

  const isMissingRequired =
    mapping.creditAmount === null || mapping.description === null;

  const detectedDelimiterLabel =
    inspection.delimiter === ';'
      ? 'فاصلة منقوطة (;)'
      : inspection.delimiter === '\t'
      ? 'جدولة (Tab)'
      : 'فاصلة (,)';

  const getColumnOptionLabel = (colIdx: number, header: string) => {
    const sampleCell = inspection.sampleRows[0]?.[colIdx] || '';
    const trimmedSample =
      sampleCell.length > 26 ? `${sampleCell.slice(0, 26)}...` : sampleCell;
    return trimmedSample
      ? `${header} (مثال: ${trimmedSample})`
      : `${header} (عمود ${colIdx + 1})`;
  };

  const handleFieldSelect = (field: CsvColumnField, rawValue: string) => {
    const nextIdx = rawValue === '' ? null : Number(rawValue);
    onMappingChange({
      ...mapping,
      [field]: nextIdx,
    });
  };

  return (
    <div
      data-testid="csv-column-mapper"
      className="border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4"
    >
      {/* Header + Detection Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-700">
        <div className="flex items-start gap-2">
          <Columns3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
          <div>
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              مُعيّن أعمدة ملف CSV المخصص (Column Mapper)
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              اربط أعمدة ملفك البنكي بحقول النظام، وتحقق من المعاينة الفورية قبل الاستيراد.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onResetMapping}
          className="self-start sm:self-auto px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          <span>إعادة التعيين للتلقائي</span>
        </button>
      </div>

      {/* Compatibility Notice */}
      {!inspection.isDefaultTemplateCompatible || isMissingRequired ? (
        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">
              الملف لا يطابق أسماء الأعمدة الافتراضية تلقائياً:
            </span>{' '}
            <span>
              {isMissingRequired
                ? 'يرجى تعيين الحقول الإلزامية (المبلغ الدائن والوصف) أدناه للمتابعة.'
                : 'تم تعيين الأعمدة الإلزامية يدوياً وجاهز للاستيراد.'}
            </span>
          </div>
        </div>
      ) : (
        <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>
            تم التعرف على الأعمدة القياسية تلقائياً ({inspection.totalDataRows}{' '}
            صفوف مكتشفة). يمكنك تعديل أي عمود أدناه إذا لزم الأمر.
          </span>
        </div>
      )}

      {/* CSV Delimiter & Header Options */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div>
          <label
            htmlFor="csv-mapper-delimiter"
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            فاصل الأعمدة (Delimiter)
          </label>
          <select
            id="csv-mapper-delimiter"
            value={delimiter}
            onChange={(e) =>
              onDelimiterChange(e.target.value as CsvDelimiter | 'auto')
            }
            className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <option value="auto">
              تلقائي (المكتشف: {detectedDelimiterLabel})
            </option>
            <option value=",">فاصلة قياسية (,)</option>
            <option value=";">فاصلة منقوطة (;)</option>
            <option value={'\t'}>مسافة جدولة (Tab)</option>
          </select>
        </div>

        <label
          htmlFor="csv-mapper-has-header"
          className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer select-none"
        >
          <input
            id="csv-mapper-has-header"
            type="checkbox"
            checked={hasHeaderRow}
            onChange={(e) => onHasHeaderRowChange(e.target.checked)}
            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span className="text-xs text-slate-700 dark:text-slate-300">
            الصف الأول يحتوي على عناوين الأعمدة
          </span>
        </label>
      </div>

      {/* Mapping Selectors Grid */}
      {inspection.headers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {fields.map((field) => {
            const currentVal = mapping[field.key];
            const needsAttention = field.required && currentVal === null;
            return (
              <div key={field.key}>
                <label
                  htmlFor={`csv-map-${field.key}`}
                  className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  {field.label}
                  {field.required && (
                    <span className="text-red-600 dark:text-red-400 mr-0.5">*</span>
                  )}
                </label>
                <select
                  id={`csv-map-${field.key}`}
                  value={currentVal === null ? '' : String(currentVal)}
                  onChange={(e) => handleFieldSelect(field.key, e.target.value)}
                  className={`w-full px-2.5 py-1.5 text-xs rounded-lg border ${
                    needsAttention
                      ? 'border-amber-400 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-slate-900 dark:text-slate-100'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <option value="">{field.fallbackLabel}</option>
                  {inspection.headers.map((header, idx) => (
                    <option key={`${header}-${idx}`} value={String(idx)}>
                      {getColumnOptionLabel(idx, header)}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}

      {/* Live Preview Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            معاينة الصفوف المستخرجة ({previewRows.length} صف صالح للاستيراد)
          </span>
          <span className="text-slate-500 dark:text-slate-400 font-mono" dir="ltr">
            {inspection.headers.length} cols
          </span>
        </div>

        {isMissingRequired ? (
          <div className="px-3 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
            اختر عمود <span className="font-semibold text-slate-700 dark:text-slate-200">المبلغ الدائن</span> وعمود{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">الوصف</span> لعرض المعاينة الفورية للصفوف.
          </div>
        ) : previewRows.length === 0 ? (
          <div className="px-3 py-4 text-xs text-amber-800 dark:text-amber-300 bg-amber-50/40 dark:bg-amber-950/30 text-center">
            لم يتم العثور على مبالغ إيداع موجبة صالحة في العمود المعين للمبلغ الدائن. تحقق من اختيار العمود الصحيح أو فاصل الأعمدة.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-2.5 font-medium">التاريخ</th>
                  <th className="py-2 px-2.5 font-medium">المرجع</th>
                  <th className="py-2 px-2.5 font-medium">البنك</th>
                  <th className="py-2 px-2.5 font-medium">الوصف</th>
                  <th className="py-2 px-2.5 font-medium">المبلغ الأصلي</th>
                  <th className="py-2 px-2.5 font-medium">المعادل بالريال</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {previewRows.slice(0, 4).map((row, idx) => (
                  <tr key={`${row.reference}-${idx}`}>
                    <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {row.valueDate}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {row.reference}
                    </td>
                    <td className="py-2 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {row.bankName}
                    </td>
                    <td className="py-2 px-2.5 text-slate-900 dark:text-slate-100 max-w-xs truncate">
                      {row.description}
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      <bdi dir="ltr">
                        {formatCurrency(row.originalCreditAmount, row.currency)}
                      </bdi>
                    </td>
                    <td className="py-2 px-2.5 font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      <bdi dir="ltr">{formatSar(row.creditAmount)}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
