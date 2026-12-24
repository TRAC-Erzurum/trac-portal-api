import type { NetScheduler } from '../entities/net-scheduler.entity';

const TOKEN = /\{\{[^}]*\}\}/g;
const DOUBLED_SEPARATORS = /([-–—·|,/:])(?:\s*[-–—·|,/:])+/g;
const EDGE_SEPARATORS = /^[\s\-–—·|,/:]+|[\s\-–—·|,/:]+$/g;

/** Station call sign of a plan, as used in its name template. */
export function planCallSign(scheduler: NetScheduler): string {
  return (
    scheduler.callSign ??
    scheduler.branchCallSign?.callSign ??
    scheduler.branchCallSignId ??
    ''
  );
}

/**
 * The plan's name without a date: branch placeholders are filled in, all others
 * are dropped together with the separators they leave behind. Needs the
 * `branch` and `branchCallSign` relations; may return an empty string.
 */
export function planLabel(scheduler: NetScheduler): string {
  return scheduler.name
    .split('{{branch_name}}')
    .join(scheduler.branch?.name ?? '')
    .split('{{branch_callsign}}')
    .join(planCallSign(scheduler))
    .replace(TOKEN, '')
    .replace(/\s+/g, ' ')
    .replace(DOUBLED_SEPARATORS, '$1')
    .replace(EDGE_SEPARATORS, '')
    .replace(/ ,/g, ',');
}
