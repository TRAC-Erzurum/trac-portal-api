import { fitFontSize, resolveElementText } from './certificate-layout';

describe('certificate layout', () => {
  it('shrinks text only when it is wider than its box', () => {
    expect(fitFontSize(40, 200, 300)).toBe(40);
    expect(fitFontSize(40, 300, 300)).toBe(40);
    expect(fitFontSize(40, 600, 300)).toBe(20);
  });

  it('draws a field without a value as empty, never as its key', () => {
    const field = {
      type: 'placeholder' as const,
      placeholderKey: 'award_rank',
    };
    expect(resolveElementText(field, {})).toBe('');
    expect(resolveElementText(field, { award_rank: '3' })).toBe('3');
  });
});
