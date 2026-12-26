import {
  Max,
  Min,
  IsString,
  IsIn,
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsNumber,
  IsOptional,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CERTIFICATE_FONT_KEYS,
  type CertificateFontKey,
} from '../certificate-fonts';

export class CertificateTemplateElementDto {
  @IsString()
  type: 'static' | 'placeholder';

  @IsString()
  @IsOptional()
  content?: string;

  @IsString()
  @IsOptional()
  placeholderKey?: string;

  @IsNumber()
  x: number;

  @IsNumber()
  y: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  boxWidth?: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  boxHeight?: number;

  @IsString()
  @IsIn(['left', 'center', 'right'])
  @IsOptional()
  textAlign?: 'left' | 'center' | 'right';

  @IsNumber()
  fontSize: number;

  @IsString()
  @IsNotEmpty()
  color: string;

  @IsIn(CERTIFICATE_FONT_KEYS)
  @IsOptional()
  fontFamily?: CertificateFontKey;

  @IsBoolean()
  @IsOptional()
  bold?: boolean;
}

export class CreateCertificateTemplateDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  imagePath: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CertificateTemplateElementDto)
  elements: CertificateTemplateElementDto[];
}
