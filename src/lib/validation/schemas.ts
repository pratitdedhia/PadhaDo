import { z } from "zod";

export const createSubjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a subject name")
    .max(80, "Subject name must be 80 characters or fewer"),
  examDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid exam date format")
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

export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  onboardingCompleted: z.boolean().optional(),
  rightsAccepted: z.boolean().optional(),
});
