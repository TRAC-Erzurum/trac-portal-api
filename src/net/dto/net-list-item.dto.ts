export class NetListItemDto {
  id: string;
  name: string;
  callSign: string | null;
  startedAt: Date;
  endedAt: Date;
  attendeesCount: number;
  operator: { id: string; callSign: string };
}
