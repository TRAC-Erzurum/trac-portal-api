export interface PlanSession {
  date: string;
  attended: boolean;
}

export interface SessionStreak {
  /** Run ending at the latest session. */
  current: number;
  longest: number;
  longestFrom: string | null;
  longestTo: string | null;
}

/**
 * Runs of consecutive held sessions of one plan with participation, without
 * tolerance. `sessions` are oldest first. Of equal runs the latest wins.
 */
export function sessionStreak(sessions: PlanSession[]): SessionStreak {
  const result: SessionStreak = {
    current: 0,
    longest: 0,
    longestFrom: null,
    longestTo: null,
  };
  let from: string | null = null;
  for (const session of sessions) {
    if (!session.attended) {
      result.current = 0;
      continue;
    }
    if (result.current === 0) from = session.date;
    result.current++;
    if (result.current >= result.longest) {
      result.longest = result.current;
      result.longestFrom = from;
      result.longestTo = session.date;
    }
  }
  return result;
}
