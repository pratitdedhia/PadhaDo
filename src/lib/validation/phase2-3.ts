import { z } from "zod";

export const firestoreIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,128}$/, "Invalid identifier");

export const processBatchSchema = z.object({
  subjectId: firestoreIdSchema,
  batchIndex: z.number().int().min(0).max(500),
  totalBatches: z.number().int().min(1).max(500),
  totalPages: z.number().int().min(1).max(2000),
  chunkOffset: z.number().int().min(0).max(50000),
  isFinalBatch: z.boolean(),
  pages: z
    .array(
      z.object({
        pageNumber: z.number().int().min(1).max(2000),
        text: z.string().max(40000),
        headingHint: z.string().max(160).optional().nullable(),
        ocrImageBase64: z.string().max(3_500_000).optional().nullable(),
        ocrMimeType: z
          .enum(["image/jpeg", "image/png", "image/webp"])
          .optional()
          .nullable(),
      })
    )
    .min(1)
    .max(10),
});

export const aiTopicOutlineSchema = z.object({
  units: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        chapters: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(160),
              topics: z
                .array(
                  z.object({
                    title: z.string().trim().min(1).max(160),
                    estimatedMinutes: z.number().int().min(1).max(60).default(3),
                  })
                )
                .min(1)
                .max(25),
            })
          )
          .min(1)
          .max(15),
      })
    )
    .min(1)
    .max(15),
});

export const topicMutationSchema = z.discriminatedUnion("action", [
  z.object({
    subjectId: firestoreIdSchema,
    action: z.literal("rename"),
    topicId: firestoreIdSchema,
    title: z.string().trim().min(1).max(200),
  }),
  z.object({
    subjectId: firestoreIdSchema,
    action: z.literal("create"),
    parentId: firestoreIdSchema.nullable(),
    level: z.enum(["unit", "chapter", "topic"]),
    title: z.string().trim().min(1).max(200),
    estimatedMinutes: z.number().int().min(1).max(60).default(3),
  }),
  z.object({
    subjectId: firestoreIdSchema,
    action: z.literal("merge"),
    sourceTopicId: firestoreIdSchema,
    targetTopicId: firestoreIdSchema,
  }),
  z.object({
    subjectId: firestoreIdSchema,
    action: z.literal("split"),
    topicId: firestoreIdSchema,
    titles: z.array(z.string().trim().min(1).max(200)).min(2).max(5),
  }),
  z.object({
    subjectId: firestoreIdSchema,
    action: z.literal("delete"),
    topicId: firestoreIdSchema,
  }),
]);

export const aiExtractedPyqSchema = z.object({
  paperYear: z.number().int().min(1980).max(2100).nullable().optional(),
  questions: z
    .array(
      z.object({
        questionNumber: z.string().trim().min(1).max(40),
        marks: z.number().min(0).max(100).default(0),
        year: z.number().int().min(1980).max(2100).nullable().optional(),
        questionText: z.string().trim().min(5).max(2000),
      })
    )
    .max(100),
});

export const aiTopicMatchSchema = z.object({
  topicId: z.string().trim().nullable(),
  confidence: z.number().min(0).max(1),
});

export const aiBatchTopicMatchSchema = z.object({
  matches: z.array(
    z.object({
      index: z.number().int().min(0),
      topicId: z.string().trim().nullable(),
      confidence: z.number().min(0).max(1),
    })
  ),
});

export const remapQuestionSchema = z.object({
  subjectId: firestoreIdSchema,
  topicId: firestoreIdSchema.nullable(),
});
