import { z } from "zod";
import { firestoreIdSchema } from "@/lib/validation/phase2-3";

export const aiLessonOutputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  insufficientMaterial: z.boolean(),
  simpleExplanation: z.string().trim().min(10).max(1400),
  examAnswer: z.string().trim().min(10).max(2000),
  visualAid: z
    .object({
      kind: z.enum(["formula", "example", "diagram", "none"]),
      label: z.string().trim().max(80).default(""),
      content: z.string().trim().max(700).default(""),
    })
    .default({ kind: "none", label: "", content: "" }),
  citedChunkIndexes: z.array(z.number().int().min(0)).max(10).default([]),
});

export const lessonRequestSchema = z.object({
  subjectId: firestoreIdSchema,
  topicId: firestoreIdSchema,
});

export const progressMutationSchema = z.object({
  subjectId: firestoreIdSchema,
  topicId: firestoreIdSchema,
  action: z.enum(["toggle_like", "toggle_save", "mark_known", "mark_revision"]),
});

export const feedbackReportSchema = z.object({
  subjectId: firestoreIdSchema,
  lessonId: firestoreIdSchema.optional().nullable(),
  questionId: firestoreIdSchema.optional().nullable(),
  reason: z.string().trim().min(2).max(120),
  details: z.string().trim().max(1000).optional().nullable(),
});

export const quizGenerateSchema = z.object({
  subjectId: firestoreIdSchema,
  topicIds: z.array(firestoreIdSchema).min(1).max(6),
});

export const aiQuizOutputSchema = z.object({
  questions: z
    .array(
      z.object({
        topicId: z.string().trim(),
        prompt: z.string().trim().min(5).max(500),
        options: z.array(z.string().trim().min(1).max(250)).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().trim().min(5).max(500),
        citedChunkIndex: z.number().int().min(-1).max(50).optional().default(-1),
        // Accepted only for model schema compatibility; server discards model-supplied source strings
        sourceLabel: z.string().trim().max(160).optional(),
      })
    )
    .min(3)
    .max(5),
});

export const quizAttemptSchema = z.object({
  subjectId: firestoreIdSchema,
  quizId: firestoreIdSchema,
  answers: z.array(z.number().int().min(0).max(3)).min(1).max(10),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const deleteAccountSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine(
      (val) => val.toUpperCase() === "DELETE MY ACCOUNT",
      'Type "DELETE MY ACCOUNT" to confirm permanent deletion.'
    ),
});
