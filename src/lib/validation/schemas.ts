import { z } from "zod";
import {
  INVALID_EXAM_DATE_MESSAGE,
  isValidCalendarDate,
} from "@/lib/validation/dates";

export const createSubjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a subject name")
    .max(80, "Subject name must be 80 characters or fewer"),
  examDate: z
    .string()
    .trim()
    .refine(isValidCalendarDate, INVALID_EXAM_DATE_MESSAGE)
    .optional()
    .nullable(),
});

export const updateSubjectSchema = createSubjectSchema.partial().refine(
  (val) => val.name !== undefined || val.examDate !== undefined,
  { message: "Provide at least one field to update" }
);

export const uploadDocumentMetadataSchema = z.object({
  subjectId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{6,128}$/, "Invalid subject ID"),
  kind: z.enum(["notes", "pyq"]),
  paperYear: z
    .union([z.number().int().min(1980).max(2100), z.null()])
    .optional(),
  rightsConfirmed: z.boolean().optional(),
});

export const uploadDocumentHeaderSchema = uploadDocumentMetadataSchema.extend({
  originalName: z.string().trim().min(1, "Missing filename").max(180),
  sizeBytes: z.number().int().positive("The selected file appears to be empty."),
  declaredKind: z.enum(["pdf", "docx", "pptx", "png", "jpeg", "webp"]).optional(),
  headerBase64: z
    .string()
    .min(16, "Missing file header for verification.")
    .max(24576, "Header verification payload must be at most 16 KB."),
});

export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  onboardingCompleted: z.boolean().optional(),
  rightsAccepted: z.boolean().optional(),
});
