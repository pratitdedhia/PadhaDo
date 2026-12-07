import "server-only";
import { FieldValue, type Firestore, type WriteBatch } from "firebase-admin/firestore";
import { computeTopicMetrics, type QuestionForScoring } from "@/lib/analytics/importance";

export const DEMO_SUBJECT_ID = "demo_dbms_sample";

interface DemoTopicSpec {
  id: string;
  parentId: string | null;
  level: "unit" | "chapter" | "topic";
  title: string;
  sortOrder: number;
  estimatedMinutes: number;
  lesson?: {
    simpleExplanation: string;
    examAnswer: string;
    visualAid: {
      kind: "formula" | "example" | "diagram" | "none";
      label: string;
      content: string;
    };
    sourceCitations: Array<{
      fileName: string;
      pageNumber: number;
      excerpt: string;
    }>;
  };
}

const DEMO_TOPICS: DemoTopicSpec[] = [
  {
    id: "demo_u1",
    parentId: null,
    level: "unit",
    title: "Unit 1: Relational Database Design (Sample)",
    sortOrder: 1,
    estimatedMinutes: 3,
  },
  {
    id: "demo_c1",
    parentId: "demo_u1",
    level: "chapter",
    title: "Normalisation & Dependencies",
    sortOrder: 2,
    estimatedMinutes: 3,
  },
  {
    id: "demo_t_bcnf",
    parentId: "demo_c1",
    level: "topic",
    title: "Boyce-Codd Normal Form (BCNF)",
    sortOrder: 3,
    estimatedMinutes: 4,
    lesson: {
      simpleExplanation:
        "A table is in BCNF when every column that determines another column is already a superkey. Even if a table passes 3NF, overlapping candidate keys can still hide duplicate facts. Splitting the table along that dependency prevents update and delete anomalies.",
      examAnswer:
        "1. Definition: For every non-trivial functional dependency X -> Y in R, X must be a superkey of R.\n2. Contrast with 3NF: 3NF allows Y to be a prime attribute; BCNF removes that exception.\n3. Property: BCNF guarantees lossless-join decomposition, though dependency preservation is not always possible.",
      visualAid: {
        kind: "formula",
        label: "BCNF Rule",
        content: "For every non-trivial X -> Y: X must be a Superkey of R",
      },
      sourceCitations: [
        {
          fileName: "DBMS_Demo_Notes.pdf",
          pageNumber: 14,
          excerpt:
            "A relation R is in BCNF if for every non-trivial functional dependency X -> Y, X is a superkey.",
        },
      ],
    },
  },
  {
    id: "demo_t_lossless",
    parentId: "demo_c1",
    level: "topic",
    title: "Lossless Join Decomposition",
    sortOrder: 4,
    estimatedMinutes: 3,
    lesson: {
      simpleExplanation:
        "When you split one big table into two smaller tables, a lossless join means you get the exact original rows back when you join them again — zero extra spurious rows. The shared column between the two tables must be a superkey of at least one of the split tables.",
      examAnswer:
        "1. Meaning: Joining decomposed tables R1 and R2 produces R without spurious tuples.\n2. Sufficient Test: (R1 ∩ R2) -> R1 OR (R1 ∩ R2) -> R2 must hold.\n3. Key Takeaway: Common attributes must form a superkey in either R1 or R2.",
      visualAid: {
        kind: "formula",
        label: "Lossless Check",
        content: "(R1 ∩ R2) -> R1  OR  (R1 ∩ R2) -> R2",
      },
      sourceCitations: [
        {
          fileName: "DBMS_Demo_Notes.pdf",
          pageNumber: 16,
          excerpt:
            "A decomposition {R1, R2} is lossless if R1 ∩ R2 is a superkey of either R1 or R2.",
        },
      ],
    },
  },
  {
    id: "demo_u2",
    parentId: null,
    level: "unit",
    title: "Unit 2: Transaction Management (Sample)",
    sortOrder: 5,
    estimatedMinutes: 3,
  },
  {
    id: "demo_c2",
    parentId: "demo_u2",
    level: "chapter",
    title: "Concurrency Control",
    sortOrder: 6,
    estimatedMinutes: 3,
  },
  {
    id: "demo_t_2pl",
    parentId: "demo_c2",
    level: "topic",
    title: "Two-Phase Locking (2PL)",
    sortOrder: 7,
    estimatedMinutes: 5,
    lesson: {
      simpleExplanation:
        "Two-Phase Locking keeps concurrent database transactions safe by separating locking into two stages: a growing phase where a transaction acquires all needed locks, and a shrinking phase where it only releases locks. Strict 2PL holds exclusive locks until commit to prevent cascading aborts.",
      examAnswer:
        "1. Growing Phase: Transaction acquires locks (shared/exclusive) and cannot release any.\n2. Shrinking Phase: Transaction releases locks and cannot acquire new ones.\n3. Strict 2PL: Holds all exclusive (X) locks until commit or rollback, preventing dirty reads and cascading rollbacks.",
      visualAid: {
        kind: "diagram",
        label: "2PL Lock Phases",
        content: "[Growing: Acquire locks] ---> Lock Point ---> [Shrinking: Release locks]",
      },
      sourceCitations: [
        {
          fileName: "DBMS_Demo_Notes.pdf",
          pageNumber: 28,
          excerpt:
            "Every transaction following 2PL guarantees conflict serializability across concurrent schedules.",
        },
      ],
    },
  },
  {
    id: "demo_t_deadlock",
    parentId: "demo_c2",
    level: "topic",
    title: "Deadlock Prevention & Detection",
    sortOrder: 8,
    estimatedMinutes: 4,
    lesson: {
      simpleExplanation:
        "Deadlock happens when two transactions wait forever for each other's locks. Databases either prevent cycles up front using timestamps (Wait-Die and Wound-Wait) or detect cycles periodically using a wait-for graph and abort one victim transaction.",
      examAnswer:
        "1. Prevention: Wait-Die (non-preemptive, older waits) and Wound-Wait (preemptive, older aborts younger).\n2. Detection: Build a Wait-For Graph; a cycle indicates deadlock.\n3. Recovery: Choose a minimum-cost victim transaction and roll it back.",
      visualAid: {
        kind: "example",
        label: "Wait-Die vs Wound-Wait",
        content: "Older T1 requests lock held by Younger T2 -> Wait-Die: T1 waits | Wound-Wait: T2 rolls back",
      },
      sourceCitations: [
        {
          fileName: "DBMS_Demo_Notes.pdf",
          pageNumber: 33,
          excerpt:
            "Wait-for graph detection aborts the youngest or lowest-progress transaction to break cycles.",
        },
      ],
    },
  },
];

const DEMO_QUESTIONS = [
  {
    id: "demo_q1",
    paperId: "demo_doc_pyq",
    year: 2025,
    questionNumber: "Q2(a)",
    marks: 10,
    topicId: "demo_t_bcnf",
    questionText:
      "Define BCNF. Explain with an example why a relation in 3NF may not satisfy BCNF.",
    confidence: 0.96,
  },
  {
    id: "demo_q2",
    paperId: "demo_doc_pyq",
    year: 2024,
    questionNumber: "Q3(b)",
    marks: 8,
    topicId: "demo_t_bcnf",
    questionText:
      "Check whether relation R(A,B,C,D) with AB -> CD and C -> A is in BCNF, and decompose it if not.",
    confidence: 0.94,
  },
  {
    id: "demo_q3",
    paperId: "demo_doc_pyq",
    year: 2024,
    questionNumber: "Q4(a)",
    marks: 10,
    topicId: "demo_t_2pl",
    questionText:
      "Explain Strict Two-Phase Locking and show how it prevents cascading aborts.",
    confidence: 0.95,
  },
  {
    id: "demo_q4",
    paperId: "demo_doc_pyq",
    year: 2023,
    questionNumber: "Q2(b)",
    marks: 6,
    topicId: "demo_t_lossless",
    questionText:
      "State the condition for a lossless-join decomposition and test R(A,B,C) split into (A,B) and (B,C).",
    confidence: 0.91,
  },
  {
    id: "demo_q5",
    paperId: "demo_doc_pyq",
    year: 2021,
    questionNumber: "Q5(a)",
    marks: 4,
    topicId: "demo_t_deadlock",
    questionText:
      "Compare Wait-Die and Wound-Wait deadlock prevention schemes using timestamps.",
    confidence: 0.89,
  },
];

export async function seedDemoSubjectForUser(
  db: Firestore,
  uid: string,
  force = false
): Promise<{
  created: boolean;
  subject: {
    id: string;
    name: string;
    examDate: string | null;
    documentCount: number;
    sourceType: "owned";
    packId: null;
    packLicense: null;
    packStatus: null;
    isDemo: true;
    createdAt: string;
  } | null;
}> {
  const userRef = db.collection("users").doc(uid);
  const subjectRef = userRef.collection("subjects").doc(DEMO_SUBJECT_ID);

  const [userSnap, existingSubjectSnap] = await Promise.all([
    userRef.get(),
    subjectRef.get(),
  ]);

  if (!force && userSnap.exists && userSnap.data()?.demoSeededAt) {
    return { created: false, subject: null };
  }

  if (existingSubjectSnap.exists) {
    const d = existingSubjectSnap.data() || {};
    return {
      created: false,
      subject: {
        id: existingSubjectSnap.id,
        name: String(d.name ?? "DBMS (Sample Demo)"),
        examDate: d.examDate ? String(d.examDate) : null,
        documentCount: Number(d.documentCount ?? 2),
        sourceType: "owned",
        packId: null,
        packLicense: null,
        packStatus: null,
        isDemo: true,
        createdAt: new Date().toISOString(),
      },
    };
  }

  const batch: WriteBatch = db.batch();
  const createdIso = new Date().toISOString();

  batch.set(
    userRef,
    {
      demoSeededAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(subjectRef, {
    name: "DBMS (Sample Demo)",
    examDate: "2026-12-20",
    documentCount: 2,
    sourceType: "owned",
    isDemo: true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  batch.set(subjectRef.collection("documents").doc("demo_doc_notes"), {
    kind: "notes",
    originalName: "DBMS_Demo_Notes.pdf",
    mimeType: "application/pdf",
    sizeBytes: 120_000,
    paperYear: null,
    status: "ready",
    pageCount: 36,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  batch.set(subjectRef.collection("documents").doc("demo_doc_pyq"), {
    kind: "pyq",
    originalName: "DBMS_PYQ_2021_2025.pdf",
    mimeType: "application/pdf",
    sizeBytes: 85_000,
    paperYear: 2025,
    status: "ready",
    pageCount: 6,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  batch.set(subjectRef.collection("papers").doc("demo_doc_pyq"), {
    documentId: "demo_doc_pyq",
    year: 2025,
    title: "DBMS_PYQ_2021_2025.pdf",
    createdAt: FieldValue.serverTimestamp(),
  });

  const qByTopic = new Map<string, QuestionForScoring[]>();
  for (const q of DEMO_QUESTIONS) {
    batch.set(subjectRef.collection("questions").doc(q.id), {
      ...q,
      isUserVerified: true,
      createdAt: FieldValue.serverTimestamp(),
    });
    const list = qByTopic.get(q.topicId) ?? [];
    list.push({ id: q.id, topicId: q.topicId, marks: q.marks, year: q.year });
    qByTopic.set(q.topicId, list);
  }

  for (const t of DEMO_TOPICS) {
    const metrics = computeTopicMetrics(qByTopic.get(t.id) ?? [], 2025);
    batch.set(subjectRef.collection("topics").doc(t.id), {
      parentId: t.parentId,
      level: t.level,
      title: t.title,
      sortOrder: t.sortOrder,
      estimatedMinutes: t.estimatedMinutes,
      frequency: metrics.frequency,
      totalMarks: metrics.totalMarks,
      yearsAppeared: metrics.yearsAppeared,
      recencyScore: metrics.recencyScore,
      importanceScore: metrics.importanceScore,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (t.lesson) {
      batch.set(subjectRef.collection("lessons").doc(t.id), {
        topicId: t.id,
        title: t.title,
        insufficientMaterial: false,
        simpleExplanation: t.lesson.simpleExplanation,
        examAnswer: t.lesson.examAnswer,
        visualAid: t.lesson.visualAid,
        sourceCitations: t.lesson.sourceCitations,
        cachedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  await batch.commit();

  return {
    created: true,
    subject: {
      id: DEMO_SUBJECT_ID,
      name: "DBMS (Sample Demo)",
      examDate: "2026-12-20",
      documentCount: 2,
      sourceType: "owned",
      packId: null,
      packLicense: null,
      packStatus: null,
      isDemo: true,
      createdAt: createdIso,
    },
  };
}
