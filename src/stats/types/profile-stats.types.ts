import type { ContestMetric } from '../../contest/enums/contest-metric.enum';
import type { ContestCertificateService } from '../../contest/services/contest-certificate.service';
import type { PlanData } from '../../net-scheduler/utils/plan-data.util';

export type ContestAwardItem = Awaited<
  ReturnType<ContestCertificateService['listOperatorAwards']>
>[number];

export interface ProfileCalendar {
  from: string;
  to: string;
  days: {
    date: string;
    attended: boolean;
    nets: { id: string; name: string; attended: boolean }[];
  }[];
  total: number;
  attended: number;
  attendedAll: number;
  previousAttended: number | null;
}

export interface PlanStreak {
  schedulerId: string;
  name: string;
  /** Null when the plan no longer exists. */
  plan: PlanData | null;
  current: number | null;
  longest: number;
  longestFrom: string;
  longestTo: string;
  /** The plan's last 10 completed sessions, oldest first. */
  recent: { netId: string; date: string; attended: boolean }[];
}

export interface ProfileRecords {
  streaks: PlanStreak[];
  first: { netId: string; name: string; date: string } | null;
  topSeries: {
    name: string;
    plan: PlanData | null;
    count: number;
    lastNetId: string;
    /** Istanbul day of the last attended net. */
    lastDate: string;
  } | null;
  totalParticipations: number;
  managedCount: number;
  qso?: { entries: number; stations: number };
  farthestQso?: {
    callSign: string;
    province: string | null;
    km: number;
  } | null;
}

/** `date` is the instant the list is ordered by. */
export type ActivityItem =
  | {
      type: 'net';
      date: string;
      netId: string;
      netName: string;
      position: number | null;
    }
  | {
      type: 'netCertificate';
      date: string;
      netId: string;
      netName: string;
      netDate: string;
      branchName: string;
      certificateTemplateId: string;
      attendeeId: string;
      position: number | null;
    }
  | {
      type: 'award';
      date: string;
      issuedAt: string;
      awardId: string;
      awardType: ContestAwardItem['type'];
      contestId: string;
      contestName: string;
      periodKey: string;
      rank: number | null;
      canDownload: boolean;
    }
  | {
      type: 'qso';
      date: string;
      confirmedAt: string;
      callSign: string;
      band: string;
      mode: string;
    };

export interface Goal {
  contestId: string;
  name: string;
  periodKey: string;
  metric: ContestMetric;
  score: number;
  threshold: number;
  endsAt: string;
  pendingQsoCount: number;
  remainingNetCount: number;
}

export interface QsoProvince {
  province: string;
  count: number;
  confirmed: boolean;
  recent: { callSign: string; date: string }[];
}

export interface ProfileStats {
  isOwn: boolean;
  calendar: ProfileCalendar | null;
  participationPlaces: { province: string; count: number }[];
  location: string | null;
  records: ProfileRecords;
  awards: ContestAwardItem[];
  activity: ActivityItem[];
  goals?: Goal[];
  qsoProvinces?: QsoProvince[];
  pendingQsoCount?: number;
}
