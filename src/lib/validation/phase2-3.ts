import { z } from "zod";
import {
  MAX_OCR_BATCH_BASE64_CHARS,
  MAX_OCR_IMAGE_BASE64_CHARS,
  MAX_PAGES_PER_BATCH,
} from "@/lib/ingestion/batch-limits";

export const firestoreIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,128}$/, "Invalid identifier");

export const processBatchSchema = z
  .object({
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
          ocrImageBase64: z
            .string()
            .max(
              MAX_OCR_IMAGE_BASE64_CHARS,
              "Individual scanned page exceeds the maximum upload size."
            )
            .optional()
            .nullable(),
          ocrMimeType: z
            .enum(["image/jpeg", "image/png", "image/webp"])
            .optional()
            .nullable(),
        })
      )
      .min(1)
      .max(MAX_PAGES_PER_BATCH),
  })
  .superRefine((val, ctx) => {
    const totalOcrChars = val.pages.reduce(
      (sum, page) => sum + (page.ocrImageBase64 ? page.ocrImageBase64.length : 0),
      0
    );
    if (totalOcrChars > MAX_OCR_BATCH_BASE64_CHARS) {
      ctx.addIssue({
        code: "custom",
        message:
          "Combined scanned images in one batch exceed the request size limit. Send fewer pages per batch.",
      });
    }
  });

export const TOPIC_OUTLINE_LIMITS = {
  maxUnits: 10,
  maxChapters: 40,
  maxTopics: 120,
  maxTotalNodes: 170,
} as const;

export const aiTopicOutlineSchema = z
  .object({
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
                  .max(15),
              })
            )
            .min(1)
            .max(10),
        })
      )
      .min(1)
      .max(TOPIC_OUTLINE_LIMITS.maxUnits),
  })
  .superRefine((val, ctx) => {
    let chapterCount = 0;
    let topicCount = 0;
    for (const u of val.units) {
      chapterCount += u.chapters.length;
      for (const c of u.chapters) {
        topicCount += c.topics.length;
      }
    }
    const totalNodes = val.units.length + chapterCount + topicCount;
    if (chapterCount > TOPIC_OUTLINE_LIMITS.maxChapters) {
      ctx.addIssue({
        code: "custom",
        message: `Generated outline exceeds maximum of ${TOPIC_OUTLINE_LIMITS.maxChapters} chapters.`,
      });
    }
    if (topicCount > TOPIC_OUTLINE_LIMITS.maxTopics) {
      ctx.addIssue({
        code: "custom",
        message: `Generated outline exceeds maximum of ${TOPIC_OUTLINE_LIMITS.maxTopics} topics.`,
      });
    }
    if (totalNodes > TOPIC_OUTLINE_LIMITS.maxTotalNodes) {
      ctx.addIssue({
        code: "custom",
        message: `Generated outline exceeds maximum of ${TOPIC_OUTLINE_LIMITS.maxTotalNodes} total items.`,
      });
    }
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
