export type PiiCategory = "email" | "phone" | "enrollment_id";

export interface PiiSampleFinding {
  category: PiiCategory;
  masked: string;
  location: string;
}

export interface PiiScanSummary {
  totalMatches: number;
  counts: Record<PiiCategory, number>;
  samples: PiiSampleFinding[];
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Matches international / Indian phone numbers while avoiding 4-digit exam years or marks.
const PHONE_REGEX =
  /(?:\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,5}[\s.-]?\d{3,5}|\(\d{2,5}\)[\s.-]?\d{3,5}[\s.-]?\d{4}|\b[6-9]\d{4}[\s.-]?\d{5}\b)/g;

// Labelled roll/enrollment/PRN/USN/seat/SAP identifiers.
const LABELLED_ID_REGEX =
  /\b(?:enrol?l?ment|roll\s*(?:no|number|#)|usn|prn|reg(?:istration)?\s*(?:no|number|#)|student\s*id|sap\s*id|hall\s*ticket|seat\s*(?:no|number))\s*(?::|=|#|-|\bis)?\s*([A-Z0-9][A-Z0-9/-]{4,18})\b/gi;

// Common structured campus roll numbers / USNs (strictly uppercase alphanumeric patterns).
const STRUCTURED_ID_REGEX =
  /\b(?:\d{2}[A-Z]{2,5}\d{3,6}|[1-4][A-Z]{2}\d{2}[A-Z]{2,3}\d{3}|[A-Z]{2}\d{2}[A-Z]{2,4}\d{3,5})\b/g;

function maskDetectedValue(category: PiiCategory, raw: string): string {
  const clean = raw.trim();
  if (category === "email") {
    const at = clean.indexOf("@");
    if (at <= 1) return "***@***";
    return `${clean.slice(0, 2)}***${clean.slice(at)}`;
  }
  if (clean.length <= 4) return "***";
  return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
}

export function scanTextForPii(
  text: string,
  location: string,
  maxSamples = 12
): {
  counts: Record<PiiCategory, number>;
  samples: PiiSampleFinding[];
} {
  const counts: Record<PiiCategory, number> = {
    email: 0,
    phone: 0,
    enrollment_id: 0,
  };
  const samples: PiiSampleFinding[] = [];
  if (!text) return { counts, samples };

  const pushSample = (category: PiiCategory, value: string) => {
    counts[category] += 1;
    if (samples.length < maxSamples) {
      samples.push({
        category,
        masked: maskDetectedValue(category, value),
        location,
      });
    }
  };

  for (const m of text.matchAll(EMAIL_REGEX)) {
    pushSample("email", m[0]);
  }

  for (const m of text.matchAll(PHONE_REGEX)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) {
      pushSample("phone", m[0]);
    }
  }

  const seenIdValues = new Set<string>();
  for (const m of text.matchAll(LABELLED_ID_REGEX)) {
    const idVal = m[1];
    if (idVal && /\d/.test(idVal)) {
      seenIdValues.add(idVal);
      pushSample("enrollment_id", idVal);
    }
  }
  for (const m of text.matchAll(STRUCTURED_ID_REGEX)) {
    if (!seenIdValues.has(m[0])) {
      pushSample("enrollment_id", m[0]);
    }
  }

  return { counts, samples };
}

export function redactPiiInText(text: string): string {
  if (!text) return text;
  let out = text.replace(EMAIL_REGEX, "[REDACTED EMAIL]");
  out = out.replace(PHONE_REGEX, (m) => {
    const digits = m.replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 15 ? "[REDACTED PHONE]" : m;
  });
  out = out.replace(LABELLED_ID_REGEX, (full, capturedId: string) => {
    if (!capturedId || !/\d/.test(capturedId)) return full;
    return full.replace(capturedId, "[REDACTED ID]");
  });
  out = out.replace(STRUCTURED_ID_REGEX, "[REDACTED ID]");
  return out;
}

export function scanPackContentForPii(params: {
  includeNoteText: boolean;
  topics?: Array<Record<string, unknown>>;
  chunks?: Array<Record<string, unknown>>;
  questions?: Array<Record<string, unknown>>;
  lessons?: Array<Record<string, unknown>>;
  metadataTexts?: Array<{ label: string; text: string }>;
}): PiiScanSummary {
  const counts: Record<PiiCategory, number> = {
    email: 0,
    phone: 0,
    enrollment_id: 0,
  };
  const samples: PiiSampleFinding[] = [];
  const MAX_SAMPLES = 15;

  const inspect = (text: unknown, location: string) => {
    if (typeof text !== "string" || !text.trim()) return;
    const res = scanTextForPii(
      text,
      location,
      Math.max(0, MAX_SAMPLES - samples.length)
    );
    counts.email += res.counts.email;
    counts.phone += res.counts.phone;
    counts.enrollment_id += res.counts.enrollment_id;
    for (const s of res.samples) {
      if (samples.length < MAX_SAMPLES) samples.push(s);
    }
  };

  for (const meta of params.metadataTexts ?? []) {
    inspect(meta.text, meta.label);
  }

  for (const t of params.topics ?? []) {
    inspect(t.title, "Topic title");
  }

  if (params.includeNoteText) {
    for (const ch of params.chunks ?? []) {
      const page =
        typeof ch.pageNumber === "number" ? `Notes (p. ${ch.pageNumber})` : "Notes";
      inspect(ch.headingPath, page);
      inspect(ch.text, page);
    }
  }

  for (const q of params.questions ?? []) {
    inspect(q.questionText, q.questionNumber ? `PYQ ${String(q.questionNumber)}` : "PYQ");
    inspect(q.topicTitle, "PYQ topic");
  }

  for (const l of params.lessons ?? []) {
    inspect(l.title, "Lesson title");
    inspect(l.simpleExplanation, "Lesson explanation");
    inspect(l.examAnswer, "Lesson exam answer");
    if (l.visualAid && typeof l.visualAid === "object") {
      const va = l.visualAid as Record<string, unknown>;
      inspect(va.label, "Lesson visual aid");
      inspect(va.content, "Lesson visual aid");
    }
    inspect(l.hook, "Lesson");
    inspect(l.explanation, "Lesson");
    inspect(l.examTip, "Lesson");
    if (Array.isArray(l.bulletSummary)) {
      for (const b of l.bulletSummary) inspect(b, "Lesson");
    }
    if (params.includeNoteText && Array.isArray(l.sourceCitations)) {
      for (const c of l.sourceCitations) {
        if (c && typeof c === "object") {
          inspect((c as Record<string, unknown>).excerpt, "Lesson citation");
        }
      }
    }
  }

  return {
    totalMatches: counts.email + counts.phone + counts.enrollment_id,
    counts,
    samples,
  };
}
