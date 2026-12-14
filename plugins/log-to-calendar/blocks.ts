export type Lane = "P1" | "P2" | "other" | "scrolling" | "dance" | "sleep";
export type Priority = "P1" | "P2" | "other";

export interface ActivityPoint {
  at: number;
  lane: Lane;
  label: string;
  fixed: boolean;
  threadId: string | null;
  tomatoProject?: string;
}

export interface TomatoTopic {
  project: string;
  topic: string;
}

export interface PriorityRule {
  match: string;
  priority: Priority;
}

export interface CalendarBlock {
  start: number;
  end: number;
  lane: Lane;
  topics: string[];
  labels: string[];
  tomatoTopics: TomatoTopic[];
  threadIds: string[];
}

export const SLOT_MS = 15 * 60_000;
export const DEFAULT_GAP_MS = 15 * 60_000;

const LANE_ORDER: Record<Lane, number> = {
  P1: 0,
  P2: 1,
  other: 2,
  dance: 3,
  scrolling: 4,
  sleep: 5,
};

export function roundToSlot(ms: number): number {
  return Math.round(ms / SLOT_MS) * SLOT_MS;
}

export function priorityFor(
  topic: string,
  rules: readonly PriorityRule[],
): Priority {
  const lower = topic.toLowerCase();
  let best: Priority = "other";
  for (const rule of rules) {
    if (!lower.includes(rule.match.toLowerCase())) continue;
    if (LANE_ORDER[rule.priority] < LANE_ORDER[best]) best = rule.priority;
  }
  return best;
}

function addUnique(target: string[], value: string): void {
  if (!target.includes(value)) target.push(value);
}

export function buildBlocks(
  points: readonly ActivityPoint[],
  gapMs: number = DEFAULT_GAP_MS,
): CalendarBlock[] {
  const lanes = new Map<Lane, ActivityPoint[]>();
  for (const point of points) {
    const lane = lanes.get(point.lane) ?? [];
    lane.push(point);
    lanes.set(point.lane, lane);
  }
  const blocks: CalendarBlock[] = [];
  for (const [lane, lanePoints] of lanes) {
    const sorted = [...lanePoints].sort((a, b) => a.at - b.at);
    let current: CalendarBlock | null = null;
    let rawEnd = 0;
    let rawStart = 0;
    const flush = () => {
      if (current === null) return;
      current.start = roundToSlot(rawStart);
      current.end = Math.max(roundToSlot(rawEnd), current.start + SLOT_MS);
      blocks.push(current);
      current = null;
    };
    for (const point of sorted) {
      if (current !== null && point.at - rawEnd > gapMs) flush();
      if (current === null) {
        current = {
          start: 0,
          end: 0,
          lane,
          topics: [],
          labels: [],
          tomatoTopics: [],
          threadIds: [],
        };
        rawStart = point.at;
        rawEnd = point.at;
      }
      rawEnd = Math.max(rawEnd, point.at);
      if (point.tomatoProject !== undefined) {
        const exists = current.tomatoTopics.some(
          (item) =>
            item.project === point.tomatoProject && item.topic === point.label,
        );
        if (!exists) {
          current.tomatoTopics.push({
            project: point.tomatoProject,
            topic: point.label,
          });
        }
      } else {
        addUnique(point.fixed ? current.labels : current.topics, point.label);
      }
      if (point.threadId !== null) addUnique(current.threadIds, point.threadId);
    }
    flush();
  }
  return blocks.sort(
    (a, b) => a.start - b.start || LANE_ORDER[a.lane] - LANE_ORDER[b.lane],
  );
}
