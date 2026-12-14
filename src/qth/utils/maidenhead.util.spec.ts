import { toMaidenhead } from './maidenhead.util';

describe('toMaidenhead', () => {
  // Expected values come from WGS84ToMaidenhead in trac-portal-ui.
  it.each([
    [39.8723, 29.7276, 'KM49UU', 'KM49UU79HI'],
    [52.52, 13.405, 'JO62QM', 'JO62QM84OT'],
    [-33.8688, 151.2093, 'QF56OD', 'QF56OD51CL'],
    [40.7128, -74.006, 'FN20XR', 'FN20XR91GB'],
  ])('matches the UI for %p, %p', (lat, lng, locator, extended) => {
    expect(toMaidenhead(lat, lng)).toBe(locator);
    expect(toMaidenhead(lat, lng, 10)).toBe(extended);
  });
});
