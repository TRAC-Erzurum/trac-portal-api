import type { NetScheduler } from '../entities/net-scheduler.entity';
import { planLabel } from './plan-label.util';

const label = (name: string) =>
  planLabel({
    name,
    callSign: 'TA9A',
    branch: { name: 'Erzurum' },
  } as NetScheduler);

describe('planLabel', () => {
  it('fills branch placeholders and drops the rest with their separators', () => {
    expect(
      label(
        '{{branch_callsign}} Haftalık Çevrimi - {{day}} {{month}} {{year}} {{day_of_week}}',
      ),
    ).toBe('TA9A Haftalık Çevrimi');
    expect(label('{{day}}/{{month}} | {{branch_name}} - {{time}} - Acil')).toBe(
      'Erzurum - Acil',
    );
    expect(label('{{day}} - {{year}}')).toBe('');
  });
});
