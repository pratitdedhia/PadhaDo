import type { TopicNode } from "@/lib/analytics/filters";

export interface CramPlanResult {
  hoursAvailable: number;
  totalMinutesBudget: number;
  usedMinutes: number;
  included: TopicNode[];
  excluded: TopicNode[];
}

/**
 * Builds a prioritised Night-Before-Exam playlist of leaf topics that fit
 * within the student's available hours, prioritising highest importance score
 * and topics not yet mastered.
 */
export function buildCramPlaylist(
  allTopics: TopicNode[],
  hoursAvailable: number
): CramPlanResult {
  const clampedHours = Math.max(0.5, Math.min(24, hoursAvailable));
  const totalMinutesBudget = Math.round(clampedHours * 60);

  const leafTopics = allTopics.filter((t) => t.level === "topic");

  // Priority: importance score, boosted slightly for unmastered/revision topics
  const prioritized = [...leafTopics].sort((a, b) => {
    const aNeedsWork = a.studyStatus === "known" ? 0.6 : 1;
    const bNeedsWork = b.studyStatus === "known" ? 0.6 : 1;
    const aPriority = (a.importanceScore + 0.5) * aNeedsWork;
    const bPriority = (b.importanceScore + 0.5) * bNeedsWork;
    return bPriority - aPriority || a.estimatedMinutes - b.estimatedMinutes;
  });

  const included: TopicNode[] = [];
  const excluded: TopicNode[] = [];
  let usedMinutes = 0;

  for (const topic of prioritized) {
    const mins = Math.max(2, topic.estimatedMinutes || 3);
    if (usedMinutes + mins <= totalMinutesBudget) {
      included.push(topic);
      usedMinutes += mins;
    } else {
      excluded.push(topic);
    }
  }

  return {
    hoursAvailable: clampedHours,
    totalMinutesBudget,
    usedMinutes,
    included,
    excluded,
  };
}
