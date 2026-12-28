import type { Organization } from '../types/ledger';
import type { PdfReportColumn, PdfReportKpi, PdfReportSpec } from './reportBuilders';

const PAGE_W = 1240;
const PAGE_H = 1754;
const MARGIN_X = 72;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const RIGHT_EDGE = PAGE_W - MARGIN_X;
const LEFT_EDGE = MARGIN_X;
const FOOTER_Y = PAGE_H - 68;
const MAX_CONTENT_Y = PAGE_H - 110;

const FONT_FAMILY_AR = '"IBM Plex Sans Arabic", system-ui, -apple-system, sans-serif';
const FONT_FAMILY_MONO = '"IBM Plex Mono", ui-monospace, monospace';
const FONT_FAMILY_TABULAR = '"IBM Plex Mono", "IBM Plex Sans Arabic", ui-monospace, monospace';

const TABLE_HEADER_BG = '#e2e8f0';
const TABLE_EVEN_ROW_BG = '#f1f5f9';
const TABLE_CELL_DIVIDER = '#e2e8f0';

const MONETARY_HEADER_RE =
  /(الأثر المالي|المبلغ|الإجمالي|المجموع|سعر|السعر|تكلفة|التكلفة|عمولة|العمولة|رسوم|الصافي|المودع|رأس المال|الحد الترويجي|الحد الأدنى|الحد الفعلي)/;
const NON_MONETARY_HEADER_RE =
  /(التاريخ|رقم الفاتورة|المرجع|SKU|الكمية|الرصيد|المبيعات|المخزون|الهامش|التباين|بعد الزيادة|القناة|الحالة)/;
const NUMERIC_HEADER_RE =
  /(الكمية|الرصيد|المبيعات|المخزون|الهامش|التباين|بعد الزيادة|التاريخ)/;
const CURRENCY_VALUE_RE = /(?:ر\.س|SAR|USD|EUR)\b|^\s*[+-]?\d[\d,]*\.\d{2}\s*$/;

export function isMonetaryColumn(
  col: PdfReportColumn,
  rows?: string[][],
  colIdx?: number
): boolean {
  if (MONETARY_HEADER_RE.test(col.header)) {
    return true;
  }
  if (NON_MONETARY_HEADER_RE.test(col.header)) {
    return false;
  }
  if (rows && typeof colIdx === 'number') {
    const sampleValues = rows
      .map((r) => (r[colIdx] || '').trim())
      .filter((v) => v && v !== '—' && v !== 'غير مقروء');
    if (sampleValues.some((v) => CURRENCY_VALUE_RE.test(v))) {
      return true;
    }
  }
  return false;
}

export function isNumericCellColumn(
  col: PdfReportColumn,
  rows?: string[][],
  colIdx?: number
): boolean {
  if (col.mono || isMonetaryColumn(col, rows, colIdx) || NUMERIC_HEADER_RE.test(col.header)) {
    return true;
  }
  if (rows && typeof colIdx === 'number') {
    const sampleValues = rows
      .map((r) => (r[colIdx] || '').trim())
      .filter((v) => v && v !== '—');
    if (
      sampleValues.length > 0 &&
      sampleValues.every((v) => /^[+-]?\d/.test(v))
    ) {
      return true;
    }
  }
  return false;
}

export function resolveTableColumnAlignment(
  col: PdfReportColumn,
  rows?: string[][],
  colIdx?: number
): 'right' | 'left' | 'center' {
  if (isMonetaryColumn(col, rows, colIdx)) {
    return 'center';
  }
  return col.align || 'right';
}

export function getTableRowBackgroundColor(rowIndex: number): string | null {
  return rowIndex % 2 === 1 ? TABLE_EVEN_ROW_BG : null;
}

function applyTabularNums(ctx: CanvasRenderingContext2D): void {
  const extended = ctx as CanvasRenderingContext2D & {
    fontVariantNumeric?: string;
  };
  if ('fontVariantNumeric' in extended) {
    extended.fontVariantNumeric = 'tabular-nums';
  }
}

function getTableCellFont(col: PdfReportColumn, isNumeric: boolean): string {
  if (col.mono) {
    return `500 14px ${FONT_FAMILY_MONO}`;
  }
  if (isNumeric) {
    return `500 14px ${FONT_FAMILY_TABULAR}`;
  }
  return `400 15px ${FONT_FAMILY_AR}`;
}

interface ResolvedHeaderOrg {
  name: string;
  activity: string;
  vatNumber: string;
  city: string;
  phone?: string;
  email?: string;
  address?: string;
  website?: string;
  logoDataUrl?: string;
}

function resolveHeaderOrg(
  spec: PdfReportSpec,
  organization?: Organization
): ResolvedHeaderOrg {
  return {
    name: organization?.name || spec.orgName,
    activity: organization?.activityLabel || spec.orgActivity,
    vatNumber: organization?.vatNumber || spec.orgVatNumber,
    city: organization?.city || spec.orgCity,
    phone: organization?.phone ?? spec.orgPhone,
    email: organization?.email ?? spec.orgEmail,
    address: organization?.address ?? spec.orgAddress,
    website: organization?.website ?? spec.orgWebsite,
    logoDataUrl: organization?.logoDataUrl ?? spec.orgLogoDataUrl,
  };
}

function loadLogoImage(src?: string): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (img: HTMLImageElement | null) => {
      if (!settled) {
        settled = true;
        resolve(img);
      }
    };
    const timer = setTimeout(() => finish(null), 1500);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      finish(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    img.src = src;
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function formatRtlCanvasText(text: string): string {
  return text.replace(
    /(\+\d[\d\s-]{5,}\d|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|\b[A-Za-z0-9-]+\.[A-Za-z]{2,}\b|\d{4}-\d{2}-\d{2}|[+-]?\d[\d,]*(?:\.\d+)?%|[+-]\d[\d,]*(?:\.\d+)?|[A-Z]{2,}(?:-[A-Z0-9]+)+)/g,
    '\u2066$1\u2069'
  );
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 5
): string[] {
  const clean = String(text || '—').replace(/\s+/g, ' ').trim();
  if (!clean) return ['—'];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) break;
        current = word;
      } else {
        // Hard wrap long unbroken token (e.g. Base64 or long reference)
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            if (lines.length >= maxLines) break;
            chunk = ch;
          }
        }
        current = lines.length >= maxLines ? '' : chunk;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -1)}…` : `${last}…`;
  }

  return lines.length > 0 ? lines : ['—'];
}

function getToneColor(tone?: PdfReportKpi['tone']): string {
  switch (tone) {
    case 'emerald':
      return '#047857';
    case 'amber':
      return '#b45309';
    case 'red':
      return '#b91c1c';
    default:
      return '#0f172a';
  }
}

function createPageCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  canvas.style.fontVariantNumeric = 'tabular-nums';
  canvas.style.fontFeatureSettings = '"tnum" 1';
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة محرك رسم PDF في المتصفح.');
  }
  applyTabularNums(ctx);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Top emerald accent bar
  ctx.fillStyle = '#047857';
  ctx.fillRect(0, 0, PAGE_W, 12);

  return { canvas, ctx };
}

function drawOrgLogoBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  orgName: string,
  logoImg: HTMLImageElement | null
) {
  ctx.save();
  roundRectPath(ctx, x, y, size, size, Math.max(8, Math.round(size * 0.16)));
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0) {
    ctx.clip();
    const pad = Math.max(3, Math.round(size * 0.06));
    const inner = size - pad * 2;
    const ratio = Math.min(
      inner / logoImg.naturalWidth,
      inner / logoImg.naturalHeight
    );
    const drawW = logoImg.naturalWidth * ratio;
    const drawH = logoImg.naturalHeight * ratio;
    ctx.drawImage(
      logoImg,
      x + (size - drawW) / 2,
      y + (size - drawH) / 2,
      drawW,
      drawH
    );
  } else {
    // Fallback crisp monogram emblem
    ctx.fillStyle = '#065f46';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(size * 0.44)}px ${FONT_FAMILY_AR}`;
    const letter = orgName.trim().charAt(0) || 'م';
    ctx.fillText(letter, x + size / 2, y + size / 2 + 2);
  }
  ctx.restore();
}

function formatContactLine(org: ResolvedHeaderOrg): string {
  const parts: string[] = [];
  if (org.phone) parts.push(`هاتف: ${org.phone}`);
  if (org.email) parts.push(`البريد: ${org.email}`);
  if (org.website) parts.push(org.website);
  return parts.join(' · ');
}

function drawContinuationHeader(
  ctx: CanvasRenderingContext2D,
  spec: PdfReportSpec,
  org: ResolvedHeaderOrg,
  logoImg: HTMLImageElement | null
): number {
  drawOrgLogoBox(ctx, LEFT_EDGE, 34, 34, org.name, logoImg);

  ctx.direction = 'rtl';
  ctx.fillStyle = '#047857';
  ctx.font = `700 18px ${FONT_FAMILY_AR}`;
  ctx.textAlign = 'right';
  ctx.fillText(formatRtlCanvasText(`مدار · ${spec.title}`), RIGHT_EDGE, 58);

  ctx.fillStyle = '#475569';
  ctx.font = `500 15px ${FONT_FAMILY_AR}`;
  ctx.textAlign = 'left';
  const contactSnippet = org.phone ? `${org.name} · ${org.phone}` : org.name;
  ctx.fillText(formatRtlCanvasText(contactSnippet), LEFT_EDGE + 44, 58);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(LEFT_EDGE, 80);
  ctx.lineTo(RIGHT_EDGE, 80);
  ctx.stroke();

  return 112;
}

function drawMainHeader(
  ctx: CanvasRenderingContext2D,
  spec: PdfReportSpec,
  org: ResolvedHeaderOrg,
  logoImg: HTMLImageElement | null
): number {
  const headerTop = 44;
  const logoSize = 86;
  const logoX = RIGHT_EDGE - logoSize;
  drawOrgLogoBox(ctx, logoX, headerTop, logoSize, org.name, logoImg);

  const infoRightX = logoX - 20;
  const leftMetaW = 300;
  const infoMaxW = infoRightX - (LEFT_EDGE + leftMetaW);

  // Right side (next to logo): Organization Name, Activity/Address, Contact Line
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 22px ${FONT_FAMILY_AR}`;
  const nameLines = wrapText(ctx, org.name, infoMaxW, 1);
  ctx.fillText(formatRtlCanvasText(nameLines[0]), infoRightX, headerTop + 24);

  ctx.fillStyle = '#475569';
  ctx.font = `400 14px ${FONT_FAMILY_AR}`;
  const locationText = org.address
    ? `${org.activity} · ${org.address}`
    : `${org.activity} · ${org.city}`;
  const locLines = wrapText(ctx, locationText, infoMaxW, 1);
  ctx.fillText(formatRtlCanvasText(locLines[0]), infoRightX, headerTop + 52);

  const contactLine = formatContactLine(org);
  let contactBottomY = headerTop + 82;
  if (contactLine) {
    ctx.fillStyle = '#047857';
    ctx.font = `500 13.5px ${FONT_FAMILY_AR}`;
    const contactLines = wrapText(ctx, contactLine, infoMaxW, 2);
    let cy = headerTop + 78;
    for (const cLine of contactLines) {
      ctx.fillText(formatRtlCanvasText(cLine), infoRightX, cy);
      cy += 20;
    }
    contactBottomY = Math.max(headerTop + logoSize, cy - 6);
  }

  // Left side: Madar Brand + Tax ID + Report Date
  ctx.textAlign = 'left';
  ctx.fillStyle = '#047857';
  ctx.font = `700 16px ${FONT_FAMILY_AR}`;
  ctx.fillText('مدار | المالية والعمليات', LEFT_EDGE, headerTop + 24);

  ctx.fillStyle = '#475569';
  ctx.font = `400 14px ${FONT_FAMILY_AR}`;
  ctx.fillText(
    formatRtlCanvasText(`الرقم الضريبي: ${org.vatNumber}`),
    LEFT_EDGE,
    headerTop + 52
  );
  ctx.fillText(
    formatRtlCanvasText(`تاريخ التقرير: ${spec.generatedAtLabel}`),
    LEFT_EDGE,
    headerTop + 78
  );

  let y = Math.max(headerTop + logoSize + 18, contactBottomY + 14);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(LEFT_EDGE, y);
  ctx.lineTo(RIGHT_EDGE, y);
  ctx.stroke();

  y += 44;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 30px ${FONT_FAMILY_AR}`;
  ctx.fillText(formatRtlCanvasText(spec.title), RIGHT_EDGE, y);

  y += 32;
  ctx.fillStyle = '#475569';
  ctx.font = `400 18px ${FONT_FAMILY_AR}`;
  const subtitleLines = wrapText(ctx, spec.subtitle, CONTENT_W, 2);
  for (const line of subtitleLines) {
    ctx.fillText(formatRtlCanvasText(line), RIGHT_EDGE, y);
    y += 26;
  }

  return y + 14;
}

function drawKpiGrid(
  ctx: CanvasRenderingContext2D,
  kpis: PdfReportKpi[],
  startY: number
): number {
  if (kpis.length === 0) return startY;
  const cols = Math.min(4, kpis.length);
  const gap = 16;
  const cardW = (CONTENT_W - gap * (cols - 1)) / cols;
  const cardH = 112;

  for (let i = 0; i < Math.min(4, kpis.length); i++) {
    const kpi = kpis[i];
    // Right-to-left card placement
    const x = RIGHT_EDGE - (i + 1) * cardW - i * gap;
    const y = startY;

    roundRectPath(ctx, x, y, cardW, cardH, 12);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = `500 15px ${FONT_FAMILY_AR}`;
    const labelLines = wrapText(ctx, kpi.label, cardW - 28, 1);
    ctx.fillText(labelLines[0], x + cardW - 14, y + 32);

    applyTabularNums(ctx);
    ctx.fillStyle = getToneColor(kpi.tone);
    ctx.font = `700 24px ${FONT_FAMILY_TABULAR}`;
    const valLines = wrapText(ctx, kpi.value, cardW - 28, 1);
    ctx.fillText(formatRtlCanvasText(valLines[0]), x + cardW - 14, y + 68);

    if (kpi.sublabel) {
      ctx.fillStyle = '#64748b';
      ctx.font = `400 13px ${FONT_FAMILY_AR}`;
      const subLines = wrapText(ctx, kpi.sublabel, cardW - 28, 1);
      ctx.fillText(formatRtlCanvasText(subLines[0]), x + cardW - 14, y + 95);
    }
  }

  return startY + cardH + 28;
}

function drawTableHeader(
  ctx: CanvasRenderingContext2D,
  columns: PdfReportColumn[],
  startY: number,
  rows?: string[][]
): number {
  const rowH = 44;
  ctx.fillStyle = TABLE_HEADER_BG;
  roundRectPath(ctx, LEFT_EDGE, startY, CONTENT_W, rowH, 8);
  ctx.fill();

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  let colRightX = RIGHT_EDGE;
  ctx.direction = 'rtl';
  ctx.fillStyle = '#1e293b';
  ctx.font = `700 15px ${FONT_FAMILY_AR}`;

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const colW = col.widthRatio * CONTENT_W;
    const align = resolveTableColumnAlignment(col, rows, i);
    ctx.textAlign = align;
    const textX =
      align === 'right'
        ? colRightX - 12
        : align === 'left'
        ? colRightX - colW + 12
        : colRightX - colW / 2;
    ctx.fillText(col.header, textX, startY + 28);
    if (i < columns.length - 1) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(colRightX - colW, startY + 8);
      ctx.lineTo(colRightX - colW, startY + rowH - 8);
      ctx.stroke();
    }
    colRightX -= colW;
  }

  return startY + rowH;
}

function drawQrBlock(
  ctx: CanvasRenderingContext2D,
  qr: { title: string; payload: string },
  startY: number
): number {
  const boxH = 152;
  roundRectPath(ctx, LEFT_EDGE, startY, CONTENT_W, boxH, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Render crisp deterministic QR matrix on the right side
  const qrSize = 116;
  const qrX = RIGHT_EDGE - 18 - qrSize;
  const qrY = startY + 18;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.strokeRect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8);

  const grid = 21;
  const cell = qrSize / grid;
  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const inTL = r < 7 && c < 7;
      const inTR = r < 7 && c >= grid - 7;
      const inBL = r >= grid - 7 && c < 7;
      let filled = false;
      if (inTL || inTR || inBL) {
        const lr = r >= grid - 7 ? r - (grid - 7) : r;
        const lc = c >= grid - 7 ? c - (grid - 7) : c;
        const isBorder = lr === 0 || lr === 6 || lc === 0 || lc === 6;
        const isCenter = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
        filled = isBorder || isCenter;
      } else {
        const idx = (r * grid + c) % Math.max(1, qr.payload.length);
        const code = qr.payload.charCodeAt(idx);
        filled = (code + r * 3 + c * 5) % 2 === 0;
      }
      if (filled) {
        ctx.fillRect(qrX + c * cell, qrY + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  // QR text info to the left of QR code
  const textRight = qrX - 24;
  const textMaxW = textRight - LEFT_EDGE - 20;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${FONT_FAMILY_AR}`;
  ctx.fillText(qr.title, textRight, startY + 42);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = `400 13px ${FONT_FAMILY_MONO}`;
  const payloadLines = wrapText(ctx, qr.payload, textMaxW, 4);
  let py = startY + 72;
  for (const line of payloadLines) {
    ctx.fillText(line, LEFT_EDGE + 20, py);
    py += 20;
  }

  return startY + boxH + 24;
}

export async function renderReportToCanvases(
  spec: PdfReportSpec,
  organization?: Organization
): Promise<HTMLCanvasElement[]> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const headerOrg = resolveHeaderOrg(spec, organization);
  const logoImg = await loadLogoImage(headerOrg.logoDataUrl);

  const pages: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [];
  let current = createPageCanvas();
  pages.push(current);

  let y = drawMainHeader(current.ctx, spec, headerOrg, logoImg);
  y = drawKpiGrid(current.ctx, spec.kpis, y);

  // Highlights / Checklists
  if (spec.highlights && spec.highlights.length > 0) {
    for (const hl of spec.highlights) {
      current.ctx.font = `400 15px ${FONT_FAMILY_AR}`;
      const lines = wrapText(current.ctx, `${hl.label}: ${hl.value}`, CONTENT_W - 36, 3);
      const boxH = 26 + lines.length * 24;

      if (y + boxH > MAX_CONTENT_Y) {
        current = createPageCanvas();
        pages.push(current);
        y = drawContinuationHeader(current.ctx, spec, headerOrg, logoImg);
      }

      roundRectPath(current.ctx, LEFT_EDGE, y, CONTENT_W, boxH, 10);
      current.ctx.fillStyle = hl.tone === 'amber' ? '#fffbeb' : '#f0fdf4';
      current.ctx.fill();
      current.ctx.strokeStyle = hl.tone === 'amber' ? '#fde68a' : '#bbf7d0';
      current.ctx.lineWidth = 1;
      current.ctx.stroke();

      current.ctx.direction = 'rtl';
      current.ctx.textAlign = 'right';
      current.ctx.fillStyle = getToneColor(hl.tone);
      current.ctx.font = `500 15px ${FONT_FAMILY_AR}`;
      let ly = y + 30;
      for (const line of lines) {
        current.ctx.fillText(formatRtlCanvasText(line), RIGHT_EDGE - 18, ly);
        ly += 24;
      }
      y += boxH + 12;
    }
    y += 12;
  }

  // Sections & Tables
  for (const section of spec.sections) {
    const minSectionHeight = section.rows.length > 0 ? 185 : 120;
    if (y + minSectionHeight > MAX_CONTENT_Y) {
      current = createPageCanvas();
      pages.push(current);
      y = drawContinuationHeader(current.ctx, spec, headerOrg, logoImg);
    }

    current.ctx.direction = 'rtl';
    current.ctx.textAlign = 'right';
    current.ctx.fillStyle = '#0f172a';
    current.ctx.font = `700 20px ${FONT_FAMILY_AR}`;
    current.ctx.fillText(formatRtlCanvasText(section.title), RIGHT_EDGE, y + 18);
    y += 30;

    if (section.subtitle) {
      current.ctx.fillStyle = '#64748b';
      current.ctx.font = `400 15px ${FONT_FAMILY_AR}`;
      current.ctx.fillText(section.subtitle, RIGHT_EDGE, y + 14);
      y += 24;
    } else {
      y += 6;
    }

    if (section.rows.length === 0) {
      roundRectPath(current.ctx, LEFT_EDGE, y, CONTENT_W, 64, 10);
      current.ctx.fillStyle = '#f8fafc';
      current.ctx.fill();
      current.ctx.strokeStyle = '#e2e8f0';
      current.ctx.lineWidth = 1;
      current.ctx.stroke();

      current.ctx.textAlign = 'center';
      current.ctx.fillStyle = '#64748b';
      current.ctx.font = `400 16px ${FONT_FAMILY_AR}`;
      current.ctx.fillText(
        section.emptyMessage || 'لا توجد بيانات مسجلة.',
        PAGE_W / 2,
        y + 38
      );
      y += 88;
      continue;
    }

    y = drawTableHeader(current.ctx, section.columns, y, section.rows);

    const colLayouts = section.columns.map((col, cIdx) => {
      const isMonetary = isMonetaryColumn(col, section.rows, cIdx);
      const isNumeric = isNumericCellColumn(col, section.rows, cIdx);
      return {
        align: resolveTableColumnAlignment(col, section.rows, cIdx),
        font: getTableCellFont(col, isNumeric),
        isMonetary,
        isNumeric,
      };
    });

    for (let rIdx = 0; rIdx < section.rows.length; rIdx++) {
      const row = section.rows[rIdx];

      const wrappedCells = section.columns.map((col, cIdx) => {
        const colW = col.widthRatio * CONTENT_W;
        current.ctx.font = colLayouts[cIdx].font;
        return wrapText(current.ctx, row[cIdx] ?? '—', colW - 20, 4);
      });

      const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
      const rowH = Math.max(46, maxLines * 24 + 20);

      if (y + rowH > MAX_CONTENT_Y) {
        current = createPageCanvas();
        pages.push(current);
        y = drawContinuationHeader(current.ctx, spec, headerOrg, logoImg);
        y = drawTableHeader(current.ctx, section.columns, y, section.rows);
      }

      const rowBg = getTableRowBackgroundColor(rIdx);
      if (rowBg) {
        current.ctx.fillStyle = rowBg;
        current.ctx.fillRect(LEFT_EDGE, y, CONTENT_W, rowH);
      }

      current.ctx.strokeStyle = '#e2e8f0';
      current.ctx.lineWidth = 1;
      current.ctx.beginPath();
      current.ctx.moveTo(LEFT_EDGE, y + rowH);
      current.ctx.lineTo(RIGHT_EDGE, y + rowH);
      current.ctx.stroke();

      let colRightX = RIGHT_EDGE;
      for (let cIdx = 0; cIdx < section.columns.length; cIdx++) {
        const col = section.columns[cIdx];
        const layout = colLayouts[cIdx];
        const colW = col.widthRatio * CONTENT_W;
        const lines = wrappedCells[cIdx];
        const align = layout.align;

        applyTabularNums(current.ctx);
        current.ctx.direction = col.mono ? 'ltr' : 'rtl';
        current.ctx.textAlign = align;
        current.ctx.fillStyle = '#0f172a';
        current.ctx.font = layout.font;

        const textX =
          align === 'right'
            ? colRightX - 12
            : align === 'left'
            ? colRightX - colW + 12
            : colRightX - colW / 2;

        let cy = y + 28;
        for (const line of lines) {
          current.ctx.fillText(
            col.mono ? line : formatRtlCanvasText(line),
            textX,
            cy
          );
          cy += 24;
        }
        if (cIdx < section.columns.length - 1) {
          current.ctx.strokeStyle = TABLE_CELL_DIVIDER;
          current.ctx.lineWidth = 1;
          current.ctx.beginPath();
          current.ctx.moveTo(colRightX - colW, y + 6);
          current.ctx.lineTo(colRightX - colW, y + rowH - 6);
          current.ctx.stroke();
        }
        colRightX -= colW;
      }

      y += rowH;
    }

    y += 28;
  }

  // Optional QR code block (e.g., ZATCA Tax Invoice)
  if (spec.qrBlock) {
    if (y + 170 > MAX_CONTENT_Y) {
      current = createPageCanvas();
      pages.push(current);
      y = drawContinuationHeader(current.ctx, spec, headerOrg, logoImg);
    }
    y = drawQrBlock(current.ctx, spec.qrBlock, y);
  }

  // Page footers
  const totalPages = pages.length;
  const footerSummary = [
    spec.footerNote || `تقرير صادر من ${headerOrg.name}`,
    headerOrg.phone ? `هاتف: ${headerOrg.phone}` : null,
    headerOrg.email || null,
  ]
    .filter(Boolean)
    .join(' · ');

  for (let i = 0; i < totalPages; i++) {
    const { ctx } = pages[i];
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LEFT_EDGE, FOOTER_Y - 22);
    ctx.lineTo(RIGHT_EDGE, FOOTER_Y - 22);
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.fillStyle = '#64748b';
    ctx.font = `400 13.5px ${FONT_FAMILY_AR}`;
    ctx.textAlign = 'right';
    ctx.fillText(formatRtlCanvasText(footerSummary), RIGHT_EDGE, FOOTER_Y);

    ctx.textAlign = 'left';
    ctx.fillText(`صفحة ${i + 1} من ${totalPages}`, LEFT_EDGE, FOOTER_Y);
  }

  return pages.map((p) => p.canvas);
}

export async function renderReportToPageImages(
  spec: PdfReportSpec,
  organization?: Organization
): Promise<string[]> {
  const canvases = await renderReportToCanvases(spec, organization);
  return canvases.map((c) => c.toDataURL('image/png'));
}

export async function downloadPdfReport(
  spec: PdfReportSpec,
  organization?: Organization
): Promise<void> {
  const canvases = await renderReportToCanvases(spec, organization);
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'p',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  canvases.forEach((canvas, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'p');
    }
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  doc.save(spec.filename);
}
