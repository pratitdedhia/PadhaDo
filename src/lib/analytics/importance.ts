export interface QuestionForScoring {
  id: string;
  topicId: string | null;
  marks: number;
  year: number | null;
}

export interface TopicMetrics {
  frequency: number;
  totalMarks: number;
  yearsAppeared: number[];
  recencyScore: number;
  importanceScore: number;
}

export function computeRecencyWeight(
  mostRecentYear: number | null,
  referenceYear = new Date().getFullYear()
): number {
  if (!mostRecentYear) return 0.75;
  const age = Math.max(0, referenceYear - mostRecentYear);
  if (age === 0) return 1.0;
  if (age === 1) return 0.92;
  if (age === 2) return 0.84;
  if (age === 3) return 0.76;
  if (age === 4) return 0.68;
  return 0.6;
}

/**
 * Importance Score Formula:
 *   importanceScore = frequency × marksWeight × recencyWeight
 * where:
 *   - frequency = number of PYQ questions mapped to the topic
 *   - marksWeight = average marks per appearance (minimum 1)
 *   - recencyWeight = 1.0 (latest year) down to 0.60 (5+ years old), 0.75 if year unknown
 */
export function computeTopicMetrics(
  questions: QuestionForScoring[],
  referenceYear = new Date().getFullYear()
): TopicMetrics {
  const frequency = questions.length;
  if (frequency === 0) {
    return {
      frequency: 0,
      totalMarks: 0,
      yearsAppeared: [],
      recencyScore: 0,
      importanceScore: 0,
    };
  }

  const totalMarks = questions.reduce((sum, q) => sum + Math.max(0, q.marks), 0);
  const yearsSet = new Set<number>();
  for (const q of questions) {
    if (typeof q.year === "number" && q.year >= 1980) {
      yearsSet.add(q.year);
    }
  }
  const yearsAppeared = Array.from(yearsSet).sort((a, b) => b - a);
  const mostRecentYear = yearsAppeared.length > 0 ? yearsAppeared[0] : null;
  const recencyWeight = computeRecencyWeight(mostRecentYear, referenceYear);
  const marksWeight = totalMarks > 0 ? Math.max(1, totalMarks / frequency) : 1;
  const importanceScore = Number(
    (frequency * marksWeight * recencyWeight).toFixed(2)
  );

  return {
    frequency,
    totalMarks: Number(totalMarks.toFixed(2)),
    yearsAppeared,
    recencyScore: Number(recencyWeight.toFixed(2)),
    importanceScore,
  };
}
