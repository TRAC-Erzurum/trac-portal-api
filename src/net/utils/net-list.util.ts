import { Repository, SelectQueryBuilder } from 'typeorm';
import { Net } from '../entities/net.entity';
import { Attendee } from '../entities/attendee.entity';
import { FacetsDto } from '../../shared/dto/facet.dto';
import { buildFacet } from '../../shared/utils/facets';
import {
  normalizeTurkishSearchTerm,
  turkishSearchCondition,
} from '../../shared/utils/turkish-search.util';

export const NET_STATUSES = [
  'active',
  'pending',
  'completed',
  'cancelled',
] as const;
export const NET_DATE_FILTERS = ['week', 'month', '3months'] as const;
export const NET_SORTS = ['newest', 'oldest', 'name', 'attendees'] as const;

export type NetStatus = (typeof NET_STATUSES)[number];
export type NetDateFilter = (typeof NET_DATE_FILTERS)[number];
export type NetSort = (typeof NET_SORTS)[number];

const STATUS_CONDITIONS: Record<NetStatus, string> = {
  active: 'net.startedAt IS NOT NULL AND net.endedAt IS NULL',
  pending: 'net.startedAt IS NULL AND net.endedAt IS NULL',
  completed: 'net.startedAt IS NOT NULL AND net.endedAt IS NOT NULL',
  cancelled: 'net.startedAt IS NULL AND net.endedAt IS NOT NULL',
};

const MONTH_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
});

function getStatus(net: Net): NetStatus {
  if (net.startedAt) return net.endedAt ? 'completed' : 'active';
  return net.endedAt ? 'cancelled' : 'pending';
}

function getDateCutoff(filter: NetDateFilter, now = new Date()): Date {
  if (filter === 'week') {
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  }
  const monthsBack = filter === 'month' ? 0 : 2;
  return new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);
}

function isWithin(net: Net, filter: NetDateFilter): boolean {
  return (net.startedAt ?? net.createdAt) >= getDateCutoff(filter);
}

/** Requires the `net` alias and a joined `operator` alias. */
export function applyNetSearch(qb: SelectQueryBuilder<Net>, search?: string) {
  if (!search?.trim()) return;
  qb.andWhere(turkishSearchCondition('net.name', 'operator.callSign'), {
    search: normalizeTurkishSearchTerm(search),
  });
}

export function applyNetFilters(
  qb: SelectQueryBuilder<Net>,
  filters: { status?: NetStatus; dateFilter?: NetDateFilter },
) {
  if (filters.status) qb.andWhere(STATUS_CONDITIONS[filters.status]);
  if (filters.dateFilter) {
    qb.andWhere('COALESCE(net.startedAt, net.createdAt) >= :cutoff', {
      cutoff: getDateCutoff(filters.dateFilter),
    });
  }
}

/**
 * One sorted page of an already filtered query. Ids are paged first so that
 * one-to-many relations cannot shift the page boundaries.
 */
export async function findNetPage(
  repository: Repository<Net>,
  filtered: SelectQueryBuilder<Net>,
  sort: NetSort,
  withRelations: (qb: SelectQueryBuilder<Net>) => SelectQueryBuilder<Net>,
  page?: { limit: number; offset: number },
): Promise<Array<Net & { attendeeCount: number }>> {
  const idQb = filtered.clone().select('net.id', 'id');
  if (sort === 'attendees') {
    idQb.addSelect(
      (sub) =>
        sub
          .select('COUNT(*)')
          .from(Attendee, 'attendee')
          .where('attendee.netId = net.id'),
      'sort_value',
    );
  } else if (sort === 'name') {
    idQb.addSelect('net.name', 'sort_value');
  } else {
    idQb.addSelect('COALESCE(net.scheduledAt, net.createdAt)', 'sort_value');
  }
  idQb
    .orderBy(
      'sort_value',
      sort === 'oldest' || sort === 'name' ? 'ASC' : 'DESC',
    )
    .addOrderBy('net.id', 'ASC');
  if (page) idQb.limit(page.limit).offset(page.offset);

  const ids = (await idQb.getRawMany<{ id: string }>()).map((row) => row.id);
  if (ids.length === 0) return [];

  const nets = await withRelations(repository.createQueryBuilder('net'))
    .whereInIds(ids)
    .getMany();
  const counts = await repository.manager
    .getRepository(Attendee)
    .createQueryBuilder('attendee')
    .select('attendee.netId', 'netId')
    .addSelect('COUNT(*)', 'count')
    .where('attendee.netId IN (:...ids)', { ids })
    .groupBy('attendee.netId')
    .getRawMany<{ netId: string; count: string }>();

  const countById = new Map(counts.map((r) => [r.netId, Number(r.count)]));
  const byId = new Map(nets.map((net) => [net.id, net]));
  return ids.flatMap((id) => {
    const net = byId.get(id);
    return net ? [{ ...net, attendeeCount: countById.get(id) ?? 0 }] : [];
  });
}

/** Lightweight rows for facet counting: fixed scope and search only. */
export function findNetFacetRows(
  repository: Repository<Net>,
  options: { search?: string; branchId?: string },
): Promise<Net[]> {
  const qb = repository
    .createQueryBuilder('net')
    .leftJoin('net.operator', 'operator')
    .leftJoin('net.branch', 'branch')
    .select([
      'net.id',
      'net.branchId',
      'net.startedAt',
      'net.endedAt',
      'net.scheduledAt',
      'net.createdAt',
      'branch.id',
      'branch.name',
    ]);
  if (options.branchId) {
    qb.where('net.branchId = :branchId', { branchId: options.branchId });
  }
  applyNetSearch(qb, options.search);
  return qb.getMany();
}

export function matchesNetFilters(
  net: Net,
  filters: { status?: NetStatus; dateFilter?: NetDateFilter },
): boolean {
  return (
    (!filters.status || getStatus(net) === filters.status) &&
    (!filters.dateFilter || isWithin(net, filters.dateFilter))
  );
}

export function buildNetFacets(
  rows: Net[],
  filters: { status?: NetStatus; dateFilter?: NetDateFilter },
  inBranchScope: (net: Net) => boolean = () => true,
): FacetsDto {
  const byStatus = (net: Net) =>
    matchesNetFilters(net, { status: filters.status });
  const byDate = (net: Net) =>
    matchesNetFilters(net, { dateFilter: filters.dateFilter });
  const scoped = rows.filter(inBranchScope);

  return {
    status: buildFacet(
      scoped.filter(byDate),
      getStatus,
      NET_STATUSES.map((value) => ({ value })),
    ),
    // Periods overlap, so each one is counted on its own.
    dateFilter: NET_DATE_FILTERS.map((value) => ({
      value,
      count: scoped.filter((net) => byStatus(net) && isWithin(net, value))
        .length,
    })),
    month: buildFacet(
      scoped.filter((net) => matchesNetFilters(net, filters)),
      (net) =>
        MONTH_FORMAT.format(net.scheduledAt ?? net.createdAt).slice(0, 7),
    ),
  };
}
