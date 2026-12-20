import { Injectable, OnModuleInit } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import * as fk from '@pdf-lib/fontkit';
import { PDFDocument, rgb, RGB, type PDFFont } from 'pdf-lib';
import { FileStorageService } from '../shared/storage';
import type { CertificateTemplateElement } from './entities/certificate-template.entity';
import {
  CERTIFICATE_EMBEDDED_FONT_FILE,
  getCertificateFontsDir,
} from './certificate-fonts';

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
  private certificateFontBytes: Buffer;

  constructor(private readonly fileStorage: FileStorageService) {}

  onModuleInit(): void {
    const dir = getCertificateFontsDir();
    this.certificateFontBytes = readFileSync(
      join(dir, CERTIFICATE_EMBEDDED_FONT_FILE),
    );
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
    const font: PDFFont = await pdfDoc.embedFont(this.certificateFontBytes, {
      subset: false,
    });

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
      const text =
        el.type === 'placeholder' && el.placeholderKey
          ? (placeholders[el.placeholderKey] ?? el.placeholderKey)
          : el.type === 'static' && el.content
            ? el.content
            : '';
      if (!text) continue;
      const color = this.parseColor(el.color || '#000000');
      const boxWidthPercent = el.boxWidth ?? DEFAULT_ELEMENT_BOX_WIDTH;
      const boxHeightPercent = el.boxHeight ?? DEFAULT_ELEMENT_BOX_HEIGHT;
      const textAlign = el.textAlign ?? DEFAULT_ELEMENT_TEXT_ALIGN;

      const boxX = (el.x / 100) * width;
      const boxY = (el.y / 100) * height;
      const boxWidthPx = (boxWidthPercent / 100) * width;
      const boxHeightPx = (boxHeightPercent / 100) * height;

      const fontSizePx = (el.fontSize || 12) * (height / REFERENCE_HEIGHT);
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

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
  }
}
