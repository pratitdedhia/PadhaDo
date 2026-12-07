export interface DemoLessonCard {
  id: string;
  chapter: string;
  topic: string;
  pyqTag: string;
  sourceLabel: string;
  simpleTitle: string;
  simpleBody: string;
  keyTakeaway: string;
  examPoints: string[];
}

export interface DemoQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export const DEMO_LESSON_CARDS: DemoLessonCard[] = [
  {
    id: "demo-bcnf",
    chapter: "Relational Database Design",
    topic: "Boyce-Codd Normal Form (BCNF)",
    pyqTag: "PYQ • 2024 • 10 Marks",
    sourceLabel: "Sample DBMS Notes (p. 14)",
    simpleTitle: "What BCNF actually checks",
    simpleBody:
      "Think of BCNF as a strict honesty rule for a table: whenever one column (or group of columns) uniquely predicts another column, the predicting side must be able to identify the whole row.",
    keyTakeaway: "In every rule X -> Y, X must be a superkey.",
    examPoints: [
      "Definition: A relation R is in BCNF if for every non-trivial functional dependency X -> Y, X is a superkey of R.",
      "Comparison with 3NF: 3NF allows Y to be a prime attribute when X is not a superkey; BCNF removes even that exception.",
      "Goal: Eliminates all redundancy caused by functional dependencies while keeping lossless decomposition.",
    ],
  },
  {
    id: "demo-2pl",
    chapter: "Transaction Concurrency",
    topic: "Strict Two-Phase Locking (2PL)",
    pyqTag: "PYQ • 2023 • 8 Marks",
    sourceLabel: "Sample DBMS Notes (p. 29)",
    simpleTitle: "Why transactions hold locks until commit",
    simpleBody:
      "If one transaction updates a bank balance and unlocks it before finishing, another transaction might read an uncommitted number that later rolls back. Strict 2PL keeps exclusive locks held until commit or abort.",
    keyTakeaway: "Acquire locks while running; release exclusive locks only at commit/abort.",
    examPoints: [
      "Growing phase: Transaction acquires shared (S) or exclusive (X) locks and may not release any lock.",
      "Shrinking phase rule in Strict 2PL: All exclusive (X) locks are held until the transaction commits or aborts.",
      "Benefit: Guarantees conflict serializability and prevents cascading aborts.",
    ],
  },
];

export const DEMO_QUIZ_QUESTIONS: DemoQuizQuestion[] = [
  {
    id: "demo-q1",
    prompt: "Under BCNF, what must be true for every non-trivial functional dependency X -> Y?",
    options: [
      "Y must be part of the primary key",
      "X must be a superkey of the relation",
      "X and Y must both be numeric columns",
    ],
    correctIndex: 1,
    explanation:
      "BCNF requires the determinant X in every non-trivial X -> Y to be a superkey.",
  },
  {
    id: "demo-q2",
    prompt: "What extra problem does Strict 2PL prevent compared to basic 2PL?",
    options: [
      "Cascading aborts from reading uncommitted writes",
      "Missing foreign-key column names",
      "Running SQL queries without an index",
    ],
    correctIndex: 0,
    explanation:
      "Holding exclusive locks until commit/abort ensures other transactions never read dirty data that later rolls back.",
  },
];
