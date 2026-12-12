import { redactPII } from "./piiRedactor.js";

const CONTROL_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const INJECTION_PATTERNS = [
  /\bsystem\s*:\s*/gi,
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /ignore\s+(all\s+)?above/gi,
  /you\s+are\s+now\s+/gi,
  /new\s+instructions?:/gi,
  /\boverride\s+(prior|previous|system)\b/gi,
  /<\|im_start\|>/gi,
  /<\|im_end\|>/gi,
  /\bjailbreak/gi,
];

export function stripControlChars(text: string): string {
  return text.replace(CONTROL_CHAR, "");
}

/**
 * Strips control characters, masks a few well-known injection phrases and caps length.
 * A phrase list is easy to get around (paraphrase, another language, encoding), so treat this
 * as log hygiene, not as a defence: keep untrusted text out of the system prompt and give the
 * model no tool it could misuse with it.
 */
export function sanitizePromptInjection(text: string, maxLen = 10_000): string {
  if (!text) return "";
  const cap = Math.max(0, Math.min(maxLen, 500_000));
  let sanitized = stripControlChars(text.replace(/\0/g, ""));
  for (const pattern of INJECTION_PATTERNS) {
    sanitized = sanitized.replace(pattern, "[FILTERED]");
  }
  return sanitized.slice(0, cap);
}

export function sanitizeForPrompt(text: string | null | undefined): string {
  const base = sanitizePromptInjection(text ?? "", 10_000);
  return redactPII(base).redacted;
}
