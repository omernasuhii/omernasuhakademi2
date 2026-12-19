"use strict";
// FILE: functions/src/utils/contact-masker.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONTACT_MASK_PLACEHOLDER = void 0;
exports.maskContactInfo = maskContactInfo;
exports.CONTACT_MASK_PLACEHOLDER = '[İLETİŞİM BİLGİSİ GİZLENDİ]';
const TURKISH_NUMBER_WORDS = '(?:s[ıi]f[ıi]r|bir|iki|[üu][çc]|d[öo]rt|be[şs]|alt[ıi]|yedi|sekiz|dokuz)';
const EMAIL_PATTERN = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;
const IBAN_PATTERN = /\bTR(?:\s?\d){24}\b/gi;
const URL_PATTERN = /(?:https?:\/\/|www\.)\S+|\b(?:wa\.me|t\.me|instagram\.com|discord\.gg|bit\.ly|youtu\.be|youtube\.com|twitter\.com|x\.com|facebook\.com|linkedin\.com)(?:\/\S*)?|\b[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.(?:com|net|org|io|tr|edu|app|me|co)(?:\/\S*)?/gi;
const HANDLE_PATTERN = /(?<![a-zA-Z0-9._%+\-])@[a-zA-Z0-9_.]{3,32}/g;
const STANDARD_TR_PHONE_PATTERN = /(?:\+?90|0090|0)?[\s.\-\(\)]*5\d{2}[\s.\-\(\)]*\d{3}[\s.\-]*\d{2}[\s.\-]*\d{2}/g;
const GENERAL_PHONE_PATTERN = /(?:\+?90|0090|0)[\s.\-\(\)]*[2-5]\d{2}[\s.\-\(\)]*\d{3}[\s.\-]*\d{2}[\s.\-]*\d{2}/g;
// Rakam arasına boşluk, tire, nokta, yıldız, alt çizgi veya slash koyarak atlatma girişimleri
const OBFUSCATED_DIGIT_CLUSTER_PATTERN = /(?:0|\+?90)?(?:[\s.\-_*\/\\|,;()\[\]]*\d){9,13}/g;
// Yazıyla numara yazma atlatmaları (ör. "sıfır beş üç iki bir iki üç...")
const WRITTEN_NUMBER_SEQUENCE_PATTERN = new RegExp(`\\b(?:${TURKISH_NUMBER_WORDS}|[0-9])(?:[\\s,.;:/\\-]+(?:${TURKISH_NUMBER_WORDS}|[0-9])){5,}\\b`, 'gi');
function applyPattern(input, pattern, state) {
    const cloned = new RegExp(pattern.source, pattern.flags);
    return input.replace(cloned, (match) => {
        if (!match || match === exports.CONTACT_MASK_PLACEHOLDER) {
            return match;
        }
        state.wasMasked = true;
        return exports.CONTACT_MASK_PLACEHOLDER;
    });
}
/**
 * Ön sohbet (discovery_pre_link) ve bağlantı talep mesajlarında
 * telefon, IBAN, e-posta, URL/sosyal medya linki ve @kullanıcı adı
 * paylaşımını otomatik maskeler.
 */
function maskContactInfo(rawText) {
    const normalized = rawText ?? '';
    if (!normalized.trim()) {
        return { sanitizedText: normalized, wasMasked: false };
    }
    const state = { wasMasked: false };
    let output = normalized;
    // Sıra önemli: önce IBAN, e-posta, URL, sonra @handle, sonra telefon ve rakam kümeleri
    output = applyPattern(output, IBAN_PATTERN, state);
    output = applyPattern(output, EMAIL_PATTERN, state);
    output = applyPattern(output, URL_PATTERN, state);
    output = applyPattern(output, HANDLE_PATTERN, state);
    output = applyPattern(output, STANDARD_TR_PHONE_PATTERN, state);
    output = applyPattern(output, GENERAL_PHONE_PATTERN, state);
    output = applyPattern(output, OBFUSCATED_DIGIT_CLUSTER_PATTERN, state);
    output = applyPattern(output, WRITTEN_NUMBER_SEQUENCE_PATTERN, state);
    return {
        sanitizedText: output,
        wasMasked: state.wasMasked,
    };
}
//# sourceMappingURL=contact-masker.js.map