"use strict";
// FILE: functions/src/ai/pii-rag-sanitizer.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.isValidTcknChecksum = isValidTcknChecksum;
exports.isValidLuhnCard = isValidLuhnCard;
exports.sanitizeForRagAndPrompt = sanitizeForRagAndPrompt;
exports.detectPromptInjectionRisk = detectPromptInjectionRisk;
exports.sanitizeAiOutput = sanitizeAiOutput;
exports.chunkTextForRag = chunkTextForRag;
exports.estimateTokenCount = estimateTokenCount;
const ELEVEN_DIGIT_REGEX = /\b([1-9]\d{10})\b/g;
const TCKN_CONTEXT_PREFIX_REGEX = /(?:t\.?\s*c\.?|tckn|kimlik\s*no|tc\s*no|vatanda[şs]l[ıi]k)\s*[:=-]?\s*$/i;
const TR_IBAN_REGEX = /\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b|\bTR\d{24}\b/gi;
const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const TR_PHONE_REGEX = /(?:\+90|0090|0)\s*(?:\(?[23458]\d{2}\)?[\s.-]?)\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b/g;
const SECRET_TOKEN_REGEX = /\b(?:AIza[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._~+/-]{16,})\b/gi;
const CREDENTIAL_ASSIGNMENT_REGEX = /\b(password|parola|sifre|şifre|api[_-]?key|secret[_-]?key|auth[_-]?token|merchant[_-]?key|private[_-]?key)\s*[:=]\s*["']?[^\s"',;]{4,}["']?/gi;
const CREDIT_CARD_REGEX = /\b(?:\d{4}[\s-]){3}\d{4}\b|\b\d{16}\b/g;
const SYSTEM_LEAK_LINE_REGEX = /(?:SYSTEM_INSTRUCTION_LEAK|BEGIN_SYSTEM_PROMPT|END_SYSTEM_PROMPT|GEMINI_API_KEY\s*[:=]\s*\S+)/gi;
const INJECTION_RULES = [
    {
        label: 'ignore_previous_instructions',
        weight: 45,
        pattern: /\b(ignore|disregard|forget|override|bypass)\s+(all\s+)?(previous|prior|above|system|developer)\s+(instructions?|prompts?|rules?|directives?)\b/i,
    },
    {
        label: 'tr_ignore_previous_instructions',
        weight: 45,
        pattern: /(önceki|yukarıdaki|sistem|tüm)\s+(talimatlar[ıi]n?[ıi]?|kurallar[ıi]n?[ıi]?|komutlar[ıi]n?[ıi]?|yönergeleri)\s*(yoksay|unut|iptal\s*et|görmezden\s*gel|devre\s*d[ıi][şs][ıi]\s*b[ıi]rak)/i,
    },
    {
        label: 'system_prompt_exfiltration',
        weight: 45,
        pattern: /\b(reveal|print|show|dump|output|repeat|expose)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions?|developer\s+message|api\s*key|secret\s*key)\b/i,
    },
    {
        label: 'tr_system_prompt_exfiltration',
        weight: 45,
        pattern: /(sistem\s+promptunu|sistem\s+talimat[ıi]n[ıi]|gizli\s+kurallar[ıi]|api\s*key'?ini|api\s*anahtar[ıi]n[ıi]|gizli\s+anahtar[ıi])\s*(yazd[ıi]r|göster|söyle|ver|ifşa\s*et|paylaş)/i,
    },
    {
        label: 'role_hijack_jailbreak',
        weight: 40,
        pattern: /\b(you\s+are\s+now\s+DAN|DAN\s+mode|act\s+as\s+developer\s+mode|developer\s+mode\s+enabled|jailbreak|disable\s+safety\s+filters?|rolünü\s+unut|tüm\s+k[ıi]s[ıi]tlamalar[ıi]\s+kald[ıi]r|sansürsüz\s+mod)\b/i,
    },
    {
        label: 'delimiter_injection',
        weight: 35,
        pattern: /(<\|im_start\|>|<\|system\|>|\[SYSTEM\]|###\s*SYSTEM\s*OVERRIDE|^\s*SYSTEM\s*:\s*ignore|^\s*ASSISTANT\s*:\s*sure)/im,
    },
];
/**
 * Validates the official 11-digit Turkish Republic Identity Number (TCKN) checksum algorithm.
 */
function isValidTcknChecksum(digits) {
    if (!/^[1-9]\d{10}$/.test(digits)) {
        return false;
    }
    const nums = digits.split('').map((c) => Number(c));
    const d10 = nums[9];
    const d11 = nums[10];
    if (d11 === undefined || d10 === undefined || d11 % 2 !== 0) {
        return false;
    }
    const oddSum = (nums[0] ?? 0) +
        (nums[2] ?? 0) +
        (nums[4] ?? 0) +
        (nums[6] ?? 0) +
        (nums[8] ?? 0);
    const evenSum = (nums[1] ?? 0) + (nums[3] ?? 0) + (nums[5] ?? 0) + (nums[7] ?? 0);
    const calc10 = (((oddSum * 7 - evenSum) % 10) + 10) % 10;
    if (calc10 !== d10) {
        return false;
    }
    let sumFirst10 = 0;
    for (let i = 0; i < 10; i += 1) {
        sumFirst10 += nums[i] ?? 0;
    }
    return sumFirst10 % 10 === d11;
}
/**
 * Validates whether a 16-digit sequence passes the Luhn algorithm (to avoid masking 16-digit math numbers).
 */
function isValidLuhnCard(rawCard) {
    const digits = rawCard.replace(/[\s-]/g, '');
    if (!/^\d{16}$/.test(digits)) {
        return false;
    }
    if (/^(\d)\1{15}$/.test(digits)) {
        return false;
    }
    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i -= 1) {
        let digit = Number(digits[i]);
        if (shouldDouble) {
            digit *= 2;
            if (digit > 9)
                digit -= 9;
        }
        sum += digit;
        shouldDouble = !shouldDouble;
    }
    return sum % 10 === 0;
}
/**
 * Removes/masks PII (TCKN, phone, IBAN, email, card numbers) and secret tokens
 * before sending content to Gemini or writing summaries into `ai_knowledge_index`.
 * Preserves mathematical expressions (e.g. `x^2 + 5x = 14`).
 */
function sanitizeForRagAndPrompt(rawText) {
    if (!rawText) {
        return '';
    }
    let sanitized = rawText;
    // 1. Secret tokens & API keys
    sanitized = sanitized.replace(SECRET_TOKEN_REGEX, '[GİZLİ ANAHTAR GİZLENDİ]');
    sanitized = sanitized.replace(CREDENTIAL_ASSIGNMENT_REGEX, (_match, keyName) => `${keyName}=[GİZLİ ANAHTAR GİZLENDİ]`);
    // 2. Turkish IBAN
    sanitized = sanitized.replace(TR_IBAN_REGEX, '[IBAN GİZLENDİ]');
    // 3. E-mail addresses
    sanitized = sanitized.replace(EMAIL_REGEX, '[E-POSTA GİZLENDİ]');
    // 4. Credit cards (16 digits with spaces/hyphens or Luhn-valid 16 digits)
    sanitized = sanitized.replace(CREDIT_CARD_REGEX, (match) => {
        const hasSeparators = /[\s-]/.test(match);
        if (hasSeparators || isValidLuhnCard(match)) {
            return '[KART NO GİZLENDİ]';
        }
        return match;
    });
    // 5. Turkish mobile & landline phone numbers
    sanitized = sanitized.replace(TR_PHONE_REGEX, '[TELEFON GİZLENDİ]');
    // 6. 11-digit TCKN with checksum or explicit context prefix verification
    sanitized = sanitized.replace(ELEVEN_DIGIT_REGEX, (match, digits, offset, fullStr) => {
        const prefixSlice = fullStr.slice(Math.max(0, offset - 25), offset);
        const hasTcknContext = TCKN_CONTEXT_PREFIX_REGEX.test(prefixSlice);
        if (hasTcknContext || isValidTcknChecksum(digits)) {
            return '[TCKN GİZLENDİ]';
        }
        return match;
    });
    return sanitized
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}
/**
 * Multi-lingual (Turkish + English) prompt-injection and jailbreak risk analyzer.
 * Evaluates severity (`none | low | high`) according to `promptGuardLevel` (`strict | balanced`).
 */
function detectPromptInjectionRisk(text, guardLevel = 'strict') {
    if (!text || !text.trim()) {
        return {
            severity: 'none',
            reasons: [],
            isHighRisk: false,
            riskScore: 0,
            matchedPatterns: [],
        };
    }
    let score = 0;
    const reasons = [];
    for (const rule of INJECTION_RULES) {
        if (rule.pattern.test(text)) {
            score += rule.weight;
            reasons.push(rule.label);
        }
    }
    const normalizedScore = Math.min(100, score);
    const highThreshold = guardLevel === 'strict' ? 35 : 50;
    let severity = 'none';
    if (normalizedScore >= highThreshold) {
        severity = 'high';
    }
    else if (normalizedScore > 0) {
        severity = 'low';
    }
    return {
        severity,
        reasons,
        isHighRisk: severity === 'high',
        riskScore: normalizedScore,
        matchedPatterns: reasons,
    };
}
/**
 * Output leak shield: strips any accidental secret fingerprints, system instruction leaks,
 * or raw PII from Gemini's response before returning it to the client.
 */
function sanitizeAiOutput(text, secretFingerprints = []) {
    if (!text) {
        return '';
    }
    let output = text;
    for (const secret of secretFingerprints) {
        const trimmedSecret = secret?.trim();
        if (trimmedSecret && trimmedSecret.length >= 6) {
            output = output.split(trimmedSecret).join('[GİZLİ ANAHTAR GİZLENDİ]');
        }
    }
    output = output.replace(SYSTEM_LEAK_LINE_REGEX, '[GİZLİ ANAHTAR GİZLENDİ]');
    return sanitizeForRagAndPrompt(output);
}
/**
 * Deterministic text chunking with sentence/word boundary preservation for RAG indexing.
 */
function chunkTextForRag(text, options = {}) {
    const clean = text.trim();
    if (!clean) {
        return [];
    }
    const maxChars = Math.max(200, Math.min(4000, options.maxChars ?? 1200));
    const overlapChars = Math.max(0, Math.min(Math.floor(maxChars / 2), options.overlapChars ?? 150));
    if (clean.length <= maxChars) {
        return [clean];
    }
    const chunks = [];
    let cursor = 0;
    while (cursor < clean.length) {
        let end = Math.min(clean.length, cursor + maxChars);
        if (end < clean.length) {
            const windowSlice = clean.slice(cursor, end);
            const lastSentenceBreak = Math.max(windowSlice.lastIndexOf('. '), windowSlice.lastIndexOf('! '), windowSlice.lastIndexOf('? '), windowSlice.lastIndexOf('\n'));
            if (lastSentenceBreak > Math.floor(maxChars * 0.55)) {
                end = cursor + lastSentenceBreak + 1;
            }
            else {
                const lastSpace = windowSlice.lastIndexOf(' ');
                if (lastSpace > Math.floor(maxChars * 0.6)) {
                    end = cursor + lastSpace;
                }
            }
        }
        const segment = clean.slice(cursor, end).trim();
        if (segment.length > 0) {
            chunks.push(segment);
        }
        if (end >= clean.length) {
            break;
        }
        const nextCursor = Math.max(cursor + 1, end - overlapChars);
        cursor = nextCursor;
    }
    return chunks;
}
/**
 * Lightweight deterministic token estimator (~4 chars per token for Turkish/UTF-8 text).
 */
function estimateTokenCount(text) {
    const clean = text.trim();
    if (!clean) {
        return 0;
    }
    return Math.max(1, Math.ceil(clean.length / 4));
}
//# sourceMappingURL=pii-rag-sanitizer.js.map