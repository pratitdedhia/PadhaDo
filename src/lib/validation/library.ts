import { z } from "zod";

export const LICENSE_OPTIONS = [
  "CC-BY-NC-SA-4.0",
  "CC-BY-4.0",
  "CC-BY-NC-4.0",
  "CC0-1.0",
] as const;

export const REPORT_REASONS = [
  "copyright",
  "personal_info",
  "inappropriate",
  "spam",
  "wrong_content",
] as const;

export const LIBRARY_LIMITS = {
  MAX_PACKS_PER_USER: 5,
  MAX_PACKS_PUBLISHED_PER_DAY: 3,
  MAX_TOPICS_PER_PACK: 80,
  MAX_CHUNKS_PER_PACK: 250,
  MAX_QUESTIONS_PER_PACK: 120,
  MAX_PACK_TEXT_BYTES: 1_500_000,
  MIN_CONTENT_CHARS: 120,
  MIN_UNIQUE_TOKENS: 15,
  REPORT_AUTO_HIDE_THRESHOLD: 3,
} as const;

export const publishPackSchema = z.object({
  subjectId: z.string().regex(/^[A-Za-z0-9_-]{6,128}$/, "Invalid subject ID"),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(120, "Title must be 120 characters or fewer."),
  description: z
    .string()
    .trim()
    .min(10, "Please write a short description (at least 10 characters).")
    .max(800, "Description must be 800 characters or fewer."),
  subjectName: z
    .string()
    .trim()
    .min(2, "Enter a subject name.")
    .max(80, "Subject name must be 80 characters or fewer."),
  university: z
    .string()
    .trim()
    .max(120, "University/college name must be 120 characters or fewer.")
    .optional()
    .default(""),
  branch: z
    .string()
    .trim()
    .min(2, "Enter your branch or stream.")
    .max(80, "Branch must be 80 characters or fewer."),
  semester: z
    .string()
    .trim()
    .min(1, "Enter the semester or year.")
    .max(40, "Semester must be 40 characters or fewer."),
  license: z.enum(LICENSE_OPTIONS).default("CC-BY-NC-SA-4.0"),
  includeNoteText: z.boolean().default(true),
  showAuthorName: z.boolean().default(false),
  redactPii: z.boolean().default(false),
  confirmOwnWork: z.literal(true, {
    message: "Please confirm you wrote this material or have permission to share it.",
  }),
  confirmNoPii: z.literal(true, {
    message: "Please confirm this pack contains no personal information of others.",
  }),
  acceptTerms: z.literal(true, {
    message: "Please accept the Terms of Use before publishing.",
  }),
});

export const reportPackSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  note: z
    .string()
    .trim()
    .max(600, "Details must be 600 characters or fewer.")
    .optional(),
});

export const copyrightReportSchema = z.object({
  packId: z.string().regex(/^[A-Za-z0-9_-]{6,128}$/, "Invalid pack ID"),
  claimantName: z.string().trim().min(2).max(120),
  claimantEmail: z.string().trim().email("Enter a valid email address.").max(180),
  workTitle: z.string().trim().max(180).optional().default(""),
  ownershipStatement: z
    .string()
    .trim()
    .min(15, "Please describe the copyrighted work and infringement.")
    .max(1200),
});

export const adminPackActionSchema = z.object({
  action: z.enum(["restore", "takedown", "block_publisher"]),
  reason: z.string().trim().max(400).optional(),
});
