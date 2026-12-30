"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildTurkishPeriodicReportPdfBuffer = buildTurkishPeriodicReportPdfBuffer;
// FILE: functions/src/utils/turkish-ttf-pdf-builder.ts
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const fontkit_1 = __importDefault(require("@pdf-lib/fontkit"));
const pdf_lib_1 = require("pdf-lib");
const minimal_pdf_builder_js_1 = require("./minimal-pdf-builder.js");
const PAGE_WIDTH = 595.28; // A4 pt
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 48;
const TOP_Y = PAGE_HEIGHT - 52;
const BOTTOM_Y = 56;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
let cachedRegularBytes = null;
let cachedBoldBytes = null;
async function loadTurkishFontPair() {
    if (cachedRegularBytes && cachedBoldBytes) {
        return { regular: cachedRegularBytes, bold: cachedBoldBytes };
    }
    const candidateDirs = [
        (0, node_path_1.resolve)(__dirname, '../../assets/fonts'),
        (0, node_path_1.resolve)(process.cwd(), 'assets/fonts'),
        (0, node_path_1.resolve)(process.cwd(), 'functions/assets/fonts'),
        '/usr/share/fonts/truetype/dejavu',
    ];
    for (const dir of candidateDirs) {
        try {
            const [regBuf, boldBuf] = await Promise.all([
                (0, promises_1.readFile)((0, node_path_1.resolve)(dir, 'DejaVuSans.ttf')),
                (0, promises_1.readFile)((0, node_path_1.resolve)(dir, 'DejaVuSans-Bold.ttf')),
            ]);
            cachedRegularBytes = new Uint8Array(regBuf);
            cachedBoldBytes = new Uint8Array(boldBuf);
            return { regular: cachedRegularBytes, bold: cachedBoldBytes };
        }
        catch {
            // Sonraki aday dizini dene
        }
    }
    return null;
}
function wrapLinesByWidth(text, font, size, maxWidth) {
    const clean = text.replace(/\r/g, '').trim();
    if (!clean)
        return [];
    const result = [];
    for (const para of clean.split('\n')) {
        const trimmed = para.trim();
        if (!trimmed) {
            result.push('');
            continue;
        }
        const words = trimmed.split(/\s+/);
        let current = '';
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
                current = candidate;
            }
            else {
                if (current)
                    result.push(current);
                current = word;
            }
        }
        if (current)
            result.push(current);
    }
    return result;
}
/**
 * Türkçe Unicode karakterleri (`ğ, Ğ, ü, Ü, ş, Ş, ı, İ, ö, Ö, ç, Ç`) kayıpsız
 * gömülü TrueType (`DejaVuSans.ttf`) font ile A4 dönemsel gelişim raporu PDF'i üretir.
 * Font dosyasına erişilemezse güvenli biçimde `buildPeriodicReportPdfBuffer` yedeğine düşer.
 */
async function buildTurkishPeriodicReportPdfBuffer(input) {
    const fonts = await loadTurkishFontPair();
    if (!fonts) {
        return (0, minimal_pdf_builder_js_1.buildPeriodicReportPdfBuffer)(input);
    }
    const pdfDoc = await pdf_lib_1.PDFDocument.create();
    pdfDoc.registerFontkit(fontkit_1.default);
    pdfDoc.setTitle(`FocusON Akademi - ${input.studentName} Gelişim Raporu`);
    pdfDoc.setAuthor('FocusON Akademi');
    pdfDoc.setSubject(`${input.periodStart} - ${input.periodEnd}`);
    const fontRegular = await pdfDoc.embedFont(fonts.regular, { subset: true });
    const fontBold = await pdfDoc.embedFont(fonts.bold, { subset: true });
    let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let cursorY = TOP_Y;
    const ensureSpace = (neededHeight) => {
        if (cursorY - neededHeight < BOTTOM_Y) {
            page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
            cursorY = TOP_Y;
        }
    };
    const drawTextLine = (text, opts) => {
        const size = opts.size ?? 10.5;
        const font = opts.bold ? fontBold : fontRegular;
        const lineHeight = size + (opts.gapAfter ?? 5);
        ensureSpace(lineHeight);
        const [r, g, b] = opts.color ?? [0.1, 0.14, 0.22];
        page.drawText(text, {
            x: opts.x ?? MARGIN_X,
            y: cursorY,
            size,
            font,
            color: (0, pdf_lib_1.rgb)(r, g, b),
        });
        cursorY -= lineHeight;
    };
    const periodLabel = input.periodType === 'monthly' ? 'Aylık Gelişim Raporu' : 'Haftalık Gelişim Raporu';
    // Üst Başlık Bandı
    drawTextLine('FOCUSON AKADEMİ — EĞİTİM KOÇLUĞU & AKADEMİK TAKİP', {
        bold: true,
        size: 9.5,
        color: [0.18, 0.35, 0.68],
        gapAfter: 6,
    });
    drawTextLine(periodLabel, {
        bold: true,
        size: 20,
        color: [0.06, 0.09, 0.16],
        gapAfter: 10,
    });
    // Ayırıcı Çizgi
    page.drawLine({
        start: { x: MARGIN_X, y: cursorY + 4 },
        end: { x: PAGE_WIDTH - MARGIN_X, y: cursorY + 4 },
        thickness: 1,
        color: (0, pdf_lib_1.rgb)(0.82, 0.86, 0.92),
    });
    cursorY -= 12;
    // Meta Bilgiler
    drawTextLine(`Öğrenci: ${input.studentName}`, { bold: true, size: 11, gapAfter: 5 });
    drawTextLine(`Eğitim Koçu: ${input.coachName}`, { size: 10.5, color: [0.25, 0.3, 0.38], gapAfter: 5 });
    drawTextLine(`Dönem: ${input.periodStart} – ${input.periodEnd}  |  Rapor No: ${input.reportId}`, {
        size: 9.5,
        color: [0.38, 0.44, 0.52],
        gapAfter: 14,
    });
    // Dönem Metrikleri
    if (input.metrics.length > 0) {
        drawTextLine('Dönem Performans Özeti', {
            bold: true,
            size: 13,
            color: [0.12, 0.24, 0.5],
            gapAfter: 8,
        });
        for (const metric of input.metrics) {
            ensureSpace(20);
            page.drawRectangle({
                x: MARGIN_X,
                y: cursorY - 4,
                width: CONTENT_WIDTH,
                height: 18,
                color: (0, pdf_lib_1.rgb)(0.96, 0.97, 0.99),
            });
            page.drawText(metric.label, {
                x: MARGIN_X + 8,
                y: cursorY + 1,
                size: 10,
                font: fontRegular,
                color: (0, pdf_lib_1.rgb)(0.24, 0.29, 0.37),
            });
            const valWidth = fontBold.widthOfTextAtSize(metric.value, 10);
            page.drawText(metric.value, {
                x: PAGE_WIDTH - MARGIN_X - 8 - valWidth,
                y: cursorY + 1,
                size: 10,
                font: fontBold,
                color: (0, pdf_lib_1.rgb)(0.06, 0.09, 0.16),
            });
            cursorY -= 22;
        }
        cursorY -= 8;
    }
    // Koç Değerlendirmesi
    if (input.coachEvaluation && input.coachEvaluation.trim().length > 0) {
        drawTextLine('Eğitim Koçu Değerlendirmesi', {
            bold: true,
            size: 13,
            color: [0.12, 0.24, 0.5],
            gapAfter: 8,
        });
        const evalLines = wrapLinesByWidth(input.coachEvaluation, fontRegular, 10.5, CONTENT_WIDTH);
        for (const line of evalLines) {
            if (!line) {
                cursorY -= 8;
                continue;
            }
            drawTextLine(line, { size: 10.5, gapAfter: 5 });
        }
        cursorY -= 8;
    }
    // Gelecek Dönem Hedefleri
    if (input.nextPeriodTargets.length > 0) {
        drawTextLine('Gelecek Dönem Hedefleri', {
            bold: true,
            size: 13,
            color: [0.12, 0.24, 0.5],
            gapAfter: 8,
        });
        for (const target of input.nextPeriodTargets) {
            const wrapped = wrapLinesByWidth(`• ${target}`, fontRegular, 10.5, CONTENT_WIDTH - 8);
            for (const line of wrapped) {
                drawTextLine(line, { size: 10.5, x: MARGIN_X + 6, gapAfter: 5 });
            }
        }
    }
    // Altbilgi
    ensureSpace(24);
    cursorY = Math.min(cursorY - 12, BOTTOM_Y + 6);
    page.drawText(`Oluşturulma: ${input.generatedAtIso} · FocusON Akademi`, {
        x: MARGIN_X,
        y: 30,
        size: 8.5,
        font: fontRegular,
        color: (0, pdf_lib_1.rgb)(0.48, 0.53, 0.6),
    });
    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
}
//# sourceMappingURL=turkish-ttf-pdf-builder.js.map