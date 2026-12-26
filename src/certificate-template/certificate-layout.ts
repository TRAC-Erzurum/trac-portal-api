import type { CertificateTemplateElement } from './entities/certificate-template.entity';

/** The text an element draws; a field without a value is empty. */
export function resolveElementText(
  el: Pick<CertificateTemplateElement, 'type' | 'content' | 'placeholderKey'>,
  placeholders: Record<string, string>,
): string {
  if (el.type === 'placeholder') {
    return el.placeholderKey ? (placeholders[el.placeholderKey] ?? '') : '';
  }
  return el.content ?? '';
}

/**
 * Size at which a one-line text fits its box. `textWidth` is the width at
 * `fontSize`; width scales linearly with size. Never larger than `fontSize`.
 */
export function fitFontSize(
  fontSize: number,
  textWidth: number,
  boxWidth: number,
): number {
  if (boxWidth <= 0 || textWidth <= boxWidth) return fontSize;
  return (fontSize * boxWidth) / textWidth;
}
