import { Injectable, OnModuleInit } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import * as fk from '@pdf-lib/fontkit';
import { PDFDocument, rgb, RGB, type PDFFont } from 'pdf-lib';
import { FileStorageService } from '../shared/storage';
import type { CertificateTemplateElement } from './entities/certificate-template.entity';
import {
  CERTIFICATE_FONT_FILES,
  getCertificateFontFile,
  getCertificateFontsDir,
} from './certificate-fonts';
import { fitFontSize, resolveElementText } from './certificate-layout';

const fontkit = (fk as any).default ?? fk;
const DEFAULT_ELEMENT_BOX_WIDTH = 40;
const DEFAULT_ELEMENT_BOX_HEIGHT = 8;
const DEFAULT_ELEMENT_TEXT_ALIGN: 'left' | 'center' | 'right' = 'left';

/**
 * Shared PDF renderer for certificate templates. Used by both the per-çevrim
 * participation certificates (CertificateService) and the contest awards.
 */
@Injectable()
export class CertificateRendererService implements OnModuleInit {
  private readonly fontBytes = new Map<string, Buffer>();

  constructor(private readonly fileStorage: FileStorageService) {}

  onModuleInit(): void {
    const dir = getCertificateFontsDir();
    for (const { regular, bold } of Object.values(CERTIFICATE_FONT_FILES)) {
      for (const file of bold ? [regular, bold] : [regular]) {
        this.fontBytes.set(file, readFileSync(join(dir, file)));
      }
    }
  }

  private parseColor(hexOrName: string): RGB {
    const hex = hexOrName.replace(/^#/, '');
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      return rgb(r, g, b);
    }
    return rgb(0, 0, 0);
  }

  /**
   * With `subset: false` pdf-lib writes widths only for glyphs that have their
   * own code point, so ligatures and contextual alternates (heavy in the script
   * fonts) would be drawn with a wrong advance. Add the glyphs the texts use.
   */
  private includeShapedGlyphs(font: PDFFont, texts: string[]): void {
    const embedder = (font as any).embedder;
    const glyphs = new Map<number, unknown>(
      embedder.glyphCache.access().map((g: { id: number }) => [g.id, g]),
    );
    for (const text of texts) {
      for (const glyph of embedder.font.layout(text).glyphs) {
        if (!glyphs.has(glyph.id)) glyphs.set(glyph.id, glyph);
      }
    }
    const sorted = [...glyphs.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, glyph]) => glyph);
    embedder.glyphCache = { access: () => sorted };
  }

  /** Optional imageBytes avoids re-reading the template file for many PDFs. */
  async renderPdf(
    template: { imagePath: string; elements: CertificateTemplateElement[] },
    placeholders: Record<string, string>,
    imageBytes?: Buffer,
  ): Promise<Buffer> {
    const bytes =
      imageBytes ?? (await this.fileStorage.getBytes(template.imagePath));
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const fonts = new Map<string, { font: PDFFont; texts: string[] }>();

    const isPng =
      template.imagePath.toLowerCase().endsWith('.png') ||
      template.imagePath.toLowerCase().includes('.png');
    const image = isPng
      ? await pdfDoc.embedPng(bytes)
      : await pdfDoc.embedJpg(bytes);
    const width = image.width;
    const height = image.height;
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });

    const REFERENCE_HEIGHT = 300;
    for (const el of template.elements || []) {
      const text = resolveElementText(el, placeholders);
      if (!text) continue;
      const fontFile = getCertificateFontFile(el.fontFamily, el.bold);
      let used = fonts.get(fontFile);
      if (!used) {
        const embedded = await pdfDoc.embedFont(this.fontBytes.get(fontFile), {
          subset: false,
        });
        used = { font: embedded, texts: [] };
        fonts.set(fontFile, used);
      }
      const { font } = used;
      used.texts.push(text);
      const color = this.parseColor(el.color || '#000000');
      const boxWidthPercent = el.boxWidth ?? DEFAULT_ELEMENT_BOX_WIDTH;
      const boxHeightPercent = el.boxHeight ?? DEFAULT_ELEMENT_BOX_HEIGHT;
      const textAlign = el.textAlign ?? DEFAULT_ELEMENT_TEXT_ALIGN;

      const boxX = (el.x / 100) * width;
      const boxY = (el.y / 100) * height;
      const boxWidthPx = (boxWidthPercent / 100) * width;
      const boxHeightPx = (boxHeightPercent / 100) * height;

      const setSizePx = (el.fontSize || 12) * (height / REFERENCE_HEIGHT);
      const fontSizePx = fitFontSize(
        setSizePx,
        font.widthOfTextAtSize(text, setSizePx),
        boxWidthPx,
      );
      const textWidth = font.widthOfTextAtSize(text, fontSizePx);
      const alignedX =
        textAlign === 'center'
          ? boxX + (boxWidthPx - textWidth) / 2
          : textAlign === 'right'
            ? boxX + boxWidthPx - textWidth
            : boxX;
      const xPdf = Math.max(boxX, alignedX);

      const yPdf = height - boxY - Math.min(fontSizePx, boxHeightPx);
      page.drawText(text, {
        x: xPdf,
        y: yPdf,
        size: fontSizePx,
        font,
        color,
      });
    }

    for (const { font, texts } of fonts.values()) {
      this.includeShapedGlyphs(font, texts);
    }

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
  }
}
