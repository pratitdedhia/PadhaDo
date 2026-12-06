export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_FILES_PER_SUBJECT = 20;
export const UPLOAD_HEADER_MAX_BYTES = 16 * 1024; // 16 KB

export type AllowedFileKind = "pdf" | "docx" | "pptx" | "png" | "jpeg" | "webp";

export interface DetectedFileType {
  kind: AllowedFileKind;
  mimeType: string;
  extension: string;
}

const MIME_BY_KIND: Record<AllowedFileKind, { mimeType: string; extension: string }> = {
  pdf: { mimeType: "application/pdf", extension: "pdf" },
  docx: {
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extension: "docx",
  },
  pptx: {
    mimeType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extension: "pptx",
  },
  png: { mimeType: "image/png", extension: "png" },
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  webp: { mimeType: "image/webp", extension: "webp" },
};

function startsWithBytes(buf: Uint8Array, signature: number[]): boolean {
  if (buf.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (buf[i] !== signature[i]) return false;
  }
  return true;
}

const asciiEncoder = new TextEncoder();

function bufferContainsAscii(buf: Uint8Array, needle: string): boolean {
  const target = asciiEncoder.encode(needle);
  if (target.length === 0) return true;
  if (buf.length < target.length) return false;
  outer: for (let i = 0; i <= buf.length - target.length; i++) {
    for (let j = 0; j < target.length; j++) {
      if (buf[i + j] !== target[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Validates file type strictly by inspecting file contents (magic bytes and
 * OOXML internal entry names), never trusting the filename extension or MIME header.
 */
export function detectFileTypeByContent(
  bytes: Uint8Array
): DetectedFileType | null {
  if (bytes.length < 12) return null;

  // PDF: "%PDF-"
  if (startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { kind: "pdf", ...MIME_BY_KIND.pdf };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: "png", ...MIME_BY_KIND.png };
  }

  // JPEG: FF D8 FF
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return { kind: "jpeg", ...MIME_BY_KIND.jpeg };
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { kind: "webp", ...MIME_BY_KIND.webp };
  }

  // OOXML ZIP container: PK\x03\x04
  if (startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const hasContentTypes = bufferContainsAscii(bytes, "[Content_Types].xml");
    if (!hasContentTypes) return null;

    if (bufferContainsAscii(bytes, "word/document.xml") || bufferContainsAscii(bytes, "word/")) {
      return { kind: "docx", ...MIME_BY_KIND.docx };
    }
    if (
      bufferContainsAscii(bytes, "ppt/presentation.xml") ||
      bufferContainsAscii(bytes, "ppt/")
    ) {
      return { kind: "pptx", ...MIME_BY_KIND.pptx };
    }
  }

  return null;
}

export function isDocumentKindAllowedForPaper(
  documentKind: "notes" | "pyq",
  detectedKind: AllowedFileKind
): boolean {
  if (documentKind === "pyq") {
    return (
      detectedKind === "pdf" ||
      detectedKind === "png" ||
      detectedKind === "jpeg" ||
      detectedKind === "webp"
    );
  }
  return true;
}

/**
 * Verifies a 16 KB uploaded header slice on the server without transferring the entire file.
 * Supports OOXML containers whose `[Content_Types].xml` sits later in a large archive when
 * the browser already verified it and the 16 KB ZIP header contains OOXML structural entries.
 */
export function verifyUploadedFileHeader(
  headerBytes: Uint8Array,
  declaredKind?: AllowedFileKind
): DetectedFileType | null {
  const direct = detectFileTypeByContent(headerBytes);
  if (direct) return direct;

  if (
    (declaredKind === "docx" || declaredKind === "pptx") &&
    startsWithBytes(headerBytes, [0x50, 0x4b, 0x03, 0x04]) &&
    (bufferContainsAscii(headerBytes, "word/") ||
      bufferContainsAscii(headerBytes, "ppt/") ||
      bufferContainsAscii(headerBytes, "_rels/") ||
      bufferContainsAscii(headerBytes, "docProps/"))
  ) {
    return { kind: declaredKind, ...MIME_BY_KIND[declaredKind] };
  }

  return null;
}

/**
 * Generates an unpredictable storage key scoped by userId and subjectId.
 */
export function buildRandomizedStoragePath(
  userId: string,
  subjectId: string,
  canonicalExtension: string
): string {
  const safeExt = canonicalExtension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `${userId}/${subjectId}/${globalThis.crypto.randomUUID()}.${safeExt}`;
}
