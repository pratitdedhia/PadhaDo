export const MIN_PASSWORD_LENGTH = 8;

const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "01234567",
  "0123456789",
  "987654321",
  "87654321",
  "password",
  "password1",
  "password12",
  "password123",
  "passw0rd",
  "p@ssword",
  "qwerty12",
  "qwerty123",
  "qwertyui",
  "qwertyuiop",
  "iloveyou",
  "admin123",
  "welcome1",
  "welcome123",
  "letmein1",
  "abc12345",
  "abcd1234",
  "football",
  "baseball",
  "sunshine",
  "princess",
  "dragon12",
  "monkey12",
  "master12",
  "shadow12",
  "trustno1",
  "11111111",
  "00000000",
  "22222222",
  "aaaaaaaa",
  "asdfghjk",
  "zxcvbnm1",
  "padhado1",
  "padhado123",
  "study123",
  "test1234",
]);

const SEQUENCES = [
  "01234567890",
  "09876543210",
  "abcdefghijklmnopqrstuvwxyz",
  "zyxwvutsrqponmlkjihgfedcba",
  "qwertyuiopasdfghjklzxcvbnm",
  "mnbvcxzlkjhgfdsapoiuytrewq",
];

function hasSimpleSequenceOrRepeat(password: string): boolean {
  const lower = password.toLowerCase();
  if (!lower) return false;

  // Same character repeated 5+ times in a row (e.g. aaaaaaaa, 11111111)
  if (/(.)\1{4,}/.test(lower)) {
    return true;
  }

  // Entire password is made of a short repeating 1-to-3-char pattern (e.g. abababab, 12312312)
  if (lower.length >= 6 && /^(.{1,3})\1{1,}[a-z0-9]?$/i.test(lower)) {
    const unit = lower.match(/^(.{1,3})\1+/)?.[1];
    if (unit && lower.replaceAll(unit, "").length <= 1) {
      return true;
    }
  }

  // Contains a 6+ character sequential keyboard, alphabet, or digit run (e.g. 12345678, abcdefgh, qwertyui)
  for (let i = 0; i <= lower.length - 6; i++) {
    const sub = lower.slice(i, i + 6);
    if (SEQUENCES.some((seq) => seq.includes(sub))) {
      return true;
    }
  }

  return false;
}

function containsEmailPart(password: string, email?: string | null): boolean {
  if (!email || !email.includes("@")) return false;
  const local = email.split("@")[0]?.trim().toLowerCase() ?? "";
  if (local.length < 3) return false;

  const lowerPass = password.toLowerCase();
  if (lowerPass.includes(local)) return true;

  const tokens = local
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 4);
  return tokens.some((tok) => lowerPass.includes(tok));
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too weak" | "Weak" | "Fair" | "Good" | "Strong";
  reasons: string[];
  primaryError: string | null;
}

export function evaluatePasswordStrength(
  password: string,
  email?: string | null
): PasswordStrengthResult {
  const reasons: string[] = [];
  const lower = password.toLowerCase();
  const stripped = lower.replace(/[^a-z0-9]/g, "");

  if (password.length < MIN_PASSWORD_LENGTH) {
    reasons.push("Add more characters (at least 8)");
  }

  const isCommon =
    COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(stripped);
  if (password.length > 0 && isCommon) {
    reasons.push("Too common — pick something harder to guess");
  }

  if (password.length > 0 && hasSimpleSequenceOrRepeat(password)) {
    reasons.push("Avoid simple sequences or repeated letters/numbers");
  }

  if (password.length > 0 && containsEmailPart(password, email)) {
    reasons.push("Don't include your email name in your password");
  }

  const valid = reasons.length === 0 && password.length >= MIN_PASSWORD_LENGTH;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (!password) {
    score = 0;
  } else if (!valid) {
    score = password.length >= MIN_PASSWORD_LENGTH ? 1 : 0;
  } else {
    const hasLower = /[a-z]/.test(password);
    const hasUpper = /[A-Z]/.test(password);
    const hasDigit = /\d/.test(password);
    const hasSymbol = /[^A-Za-z0-9]/.test(password);
    const categories = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

    if (password.length >= 12 && categories >= 3) {
      score = 4;
    } else if (password.length >= 10 || categories >= 3) {
      score = 3;
    } else {
      score = 2;
    }
  }

  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult["label"]> = {
    0: "Too weak",
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong",
  };

  return {
    valid,
    score,
    label: labels[score],
    reasons,
    primaryError: reasons[0] ?? null,
  };
}
