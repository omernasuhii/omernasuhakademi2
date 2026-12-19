"use strict";
// FILE: functions/src/utils/minimal-pdf-builder.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizePdfText = normalizePdfText;
exports.buildPeriodicReportPdfBuffer = buildPeriodicReportPdfBuffer;
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN_X = 48;
const TOP_Y = 792;
const BOTTOM_Y = 56;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const NON_WINANSI_TR_MAP = {
    ğ: 'g',
    Ğ: 'G',
    ı: 'i',
    İ: 'I',
    ş: 's',
    Ş: 'S',
    '—': '-',
    '–': '-',
    '•': '-',
    '’': "'",
    '‘': "'",
    '“': '"',
    '”': '"',
    '…': '...',
};
function normalizePdfText(raw) {
    let out = '';
    for (const ch of raw) {
        if (ch in NON_WINANSI_TR_MAP) {
            out += NON_WINANSI_TR_MAP[ch];
            continue;
        }
        const code = ch.charCodeAt(0);
        if (code >= 0x20 && code <= 0x7e) {
            out += ch;
        }
        else if (code === 0xc7 || // Ç
            code === 0xe7 || // ç
            code === 0xd6 || // Ö
            code === 0xf6 || // ö
            code === 0xdc || // Ü
            code === 0xfc || // ü
            code === 0xb0 || // °
            code === 0xa7 // §
        ) {
            out += ch;
        }
        else if (ch === '\n' || ch === '\r' || ch === '\t') {
            out += ch === '\t' ? '  ' : ch;
        }
        else {
            out += ' ';
        }
    }
    return out;
}
function escapePdfLiteral(raw) {
    const normalized = normalizePdfText(raw).replace(/\r?\n/g, ' ');
    let escaped = '';
    for (let i = 0; i < normalized.length; i += 1) {
        const ch = normalized[i];
        const code = ch.charCodeAt(0);
        if (ch === '\\' || ch === '(' || ch === ')') {
            escaped += `\\${ch}`;
        }
        else if (code > 0x7e && code <= 0xff) {
            escaped += `\\${code.toString(8).padStart(3, '0')}`;
        }
        else {
            escaped += ch;
        }
    }
    return escaped;
}
function wrapParagraph(text, maxChars) {
    const clean = normalizePdfText(text).trim();
    if (!clean)
        return [];
    const paragraphs = clean.split(/\r?\n/);
    const lines = [];
    for (const para of paragraphs) {
        const trimmedPara = para.trim();
        if (!trimmedPara) {
            lines.push('');
            continue;
        }
        const words = trimmedPara.split(/\s+/);
        let current = '';
        for (const word of words) {
            if (!current) {
                if (word.length <= maxChars) {
                    current = word;
                }
                else {
                    let idx = 0;
                    while (idx < word.length) {
                        lines.push(word.slice(idx, idx + maxChars));
                        idx += maxChars;
                    }
                }
            }
            else if (current.length + 1 + word.length <= maxChars) {
                current = `${current} ${word}`;
            }
            else {
                lines.push(current);
                current = word;
            }
        }
        if (current) {
            lines.push(current);
        }
    }
    return lines;
}
function buildLineSpecs(input) {
    const specs = [];
    const periodLabel = input.periodType === 'monthly' ? 'Aylik Gelisim Raporu' : 'Haftalik Gelisim Raporu';
    specs.push({
        text: 'OMER NASUH AKADEMI — EGITIM KOCLUGU',
        font: 'F2',
        size: 10,
        x: MARGIN_X,
        lineHeight: 16,
        rgb: [0.22, 0.35, 0.68],
    });
    specs.push({
        text: periodLabel,
        font: 'F2',
        size: 20,
        x: MARGIN_X,
        lineHeight: 28,
        rgb: [0.08, 0.11, 0.18],
    });
    specs.push({
        text: `Ogrenci: ${input.studentName}   |   Koc: ${input.coachName}`,
        font: 'F1',
        size: 11,
        x: MARGIN_X,
        lineHeight: 18,
        rgb: [0.22, 0.27, 0.36],
    });
    specs.push({
        text: `Donem: ${input.periodStart} -> ${input.periodEnd}   |   Rapor ID: ${input.reportId}`,
        font: 'F1',
        size: 10,
        x: MARGIN_X,
        lineHeight: 22,
        rgb: [0.4, 0.45, 0.54],
    });
    specs.push({
        text: '1. DONEM PERFORMANS OZETI',
        font: 'F2',
        size: 13,
        x: MARGIN_X,
        lineHeight: 22,
        rgb: [0.12, 0.22, 0.46],
    });
    for (const metric of input.metrics) {
        specs.push({
            text: `- ${metric.label}: ${metric.value}`,
            font: 'F1',
            size: 11,
            x: MARGIN_X + 8,
            lineHeight: 17,
            rgb: [0.12, 0.15, 0.22],
        });
    }
    specs.push({
        text: '',
        font: 'F1',
        size: 10,
        x: MARGIN_X,
        lineHeight: 12,
    });
    specs.push({
        text: '2. KOC DEGERLENDIRMESI & GOZLEMLER',
        font: 'F2',
        size: 13,
        x: MARGIN_X,
        lineHeight: 22,
        rgb: [0.12, 0.22, 0.46],
    });
    const evalLines = input.coachEvaluation
        ? wrapParagraph(input.coachEvaluation, 82)
        : ['Bu donem icin henuz yazili koc degerlendirmesi girilmemistir.'];
    for (const line of evalLines) {
        specs.push({
            text: line,
            font: 'F1',
            size: 11,
            x: MARGIN_X + 4,
            lineHeight: 16,
            rgb: [0.14, 0.18, 0.25],
        });
    }
    specs.push({
        text: '',
        font: 'F1',
        size: 10,
        x: MARGIN_X,
        lineHeight: 12,
    });
    specs.push({
        text: '3. GELECEK DONEM HEDEFLERI',
        font: 'F2',
        size: 13,
        x: MARGIN_X,
        lineHeight: 22,
        rgb: [0.12, 0.22, 0.46],
    });
    if (input.nextPeriodTargets.length === 0) {
        specs.push({
            text: '- Mevcut calisma ritminin korunmasi ve haftalik program uyumu.',
            font: 'F1',
            size: 11,
            x: MARGIN_X + 8,
            lineHeight: 17,
            rgb: [0.14, 0.18, 0.25],
        });
    }
    else {
        input.nextPeriodTargets.forEach((target, idx) => {
            const wrapped = wrapParagraph(`${idx + 1}. ${target}`, 78);
            for (const line of wrapped) {
                specs.push({
                    text: line,
                    font: 'F1',
                    size: 11,
                    x: MARGIN_X + 8,
                    lineHeight: 17,
                    rgb: [0.14, 0.18, 0.25],
                });
            }
        });
    }
    return specs;
}
function paginateSpecs(specs) {
    const pagesContent = [];
    let cmds = [];
    let cursorY = TOP_Y;
    const drawPageChrome = (pageNum) => {
        cmds.push('q');
        cmds.push('0.91 0.94 0.99 rg');
        cmds.push(`${MARGIN_X} ${TOP_Y + 18} ${CONTENT_WIDTH} 2 re f`);
        cmds.push('0.85 0.88 0.94 rg');
        cmds.push(`${MARGIN_X} ${BOTTOM_Y - 12} ${CONTENT_WIDTH} 1 re f`);
        cmds.push('Q');
        cmds.push('BT');
        cmds.push('/F1 8 Tf');
        cmds.push('0.45 0.5 0.58 rg');
        cmds.push(`1 0 0 1 ${MARGIN_X} ${BOTTOM_Y - 26} Tm`);
        cmds.push(`(Sayfa ${pageNum} — Otomatik Olusturulan Resmi Akademi Raporu) Tj`);
        cmds.push('ET');
    };
    let pageIndex = 1;
    drawPageChrome(pageIndex);
    for (const spec of specs) {
        if (cursorY - spec.lineHeight < BOTTOM_Y) {
            pagesContent.push(cmds.join('\n'));
            cmds = [];
            pageIndex += 1;
            cursorY = TOP_Y;
            drawPageChrome(pageIndex);
        }
        if (spec.text.length > 0) {
            const [r, g, b] = spec.rgb ?? [0.1, 0.1, 0.12];
            cmds.push('BT');
            cmds.push(`/${spec.font} ${spec.size} Tf`);
            cmds.push(`${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} rg`);
            cmds.push(`1 0 0 1 ${spec.x} ${cursorY} Tm`);
            cmds.push(`(${escapePdfLiteral(spec.text)}) Tj`);
            cmds.push('ET');
        }
        cursorY -= spec.lineHeight;
    }
    pagesContent.push(cmds.join('\n'));
    return pagesContent;
}
function buildPeriodicReportPdfBuffer(input) {
    const specs = buildLineSpecs(input);
    specs.push({
        text: `Olusturulma Zamani (UTC): ${input.generatedAtIso}`,
        font: 'F1',
        size: 9,
        x: MARGIN_X,
        lineHeight: 16,
        rgb: [0.45, 0.5, 0.58],
    });
    const pageStreams = paginateSpecs(specs);
    // Object allocation:
    // 1: Catalog
    // 2: Pages
    // 3: Font F1 (/Helvetica /WinAnsiEncoding)
    // 4: Font F2 (/Helvetica-Bold /WinAnsiEncoding)
    // Then per page (i = 0..N-1):
    //   Page obj: 5 + i*2
    //   Content obj: 6 + i*2
    const objects = [];
    const pageObjIds = [];
    for (let i = 0; i < pageStreams.length; i += 1) {
        pageObjIds.push(5 + i * 2);
    }
    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`);
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');
    for (let i = 0; i < pageStreams.length; i += 1) {
        const pageId = 5 + i * 2;
        const contentId = 6 + i * 2;
        const stream = pageStreams[i];
        const streamBytes = Buffer.byteLength(stream, 'latin1');
        objects.push(`${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);
        objects.push(`${contentId} 0 obj\n<< /Length ${streamBytes} >>\nstream\n${stream}\nendstream\nendobj\n`);
    }
    const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offsets = [0];
    let cursor = Buffer.byteLength(header, 'latin1');
    const bodyChunks = [header];
    for (const obj of objects) {
        offsets.push(cursor);
        cursor += Buffer.byteLength(obj, 'latin1');
        bodyChunks.push(obj);
    }
    const xrefOffset = cursor;
    const totalObjs = objects.length + 1;
    let xref = `xref\n0 ${totalObjs}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i += 1) {
        xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    bodyChunks.push(xref, trailer);
    return Buffer.from(bodyChunks.join(''), 'latin1');
}
//# sourceMappingURL=minimal-pdf-builder.js.map