import type { NetScheduler } from '../entities/net-scheduler.entity';

/** Raw plan fields; clients resolve the name template themselves. */
export interface PlanData {
  name: string;
  startDate: string;
  endDate: string | null;
  recurrence: string;
  scheduledTime: string | null;
  callSign: string | null;
  branch: { name: string } | null;
  branchCallSign: { callSign: string } | null;
  operator: { callSign: string; fullName: string } | null;
}

/** Needs the `branch`, `branchCallSign` and `operator` relations loaded. */
export const toPlanData = (
  scheduler: NetScheduler | null | undefined,
): PlanData | null =>
  scheduler
    ? {
        name: scheduler.name,
        startDate: scheduler.startDate,
        endDate: scheduler.endDate,
        recurrence: scheduler.recurrence,
        scheduledTime: scheduler.scheduledTime,
        callSign: scheduler.callSign,
        branch: scheduler.branch ? { name: scheduler.branch.name } : null,
        branchCallSign: scheduler.branchCallSign
          ? { callSign: scheduler.branchCallSign.callSign }
          : null,
        operator: scheduler.operator
          ? {
              callSign: scheduler.operator.callSign,
              fullName: scheduler.operator.fullName,
            }
          : null,
      }
    : null;
