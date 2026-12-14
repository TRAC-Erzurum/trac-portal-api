import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional } from 'class-validator';

/**
 * A latitude or longitude in a request body. `Type(() => Object)` turns the
 * global implicit conversion off, so "" is rejected instead of becoming 0.
 * Range and pairing are checked by `hasCoordinates`.
 */
export const IsCoordinate = () =>
  applyDecorators(
    IsOptional(),
    IsNumber(),
    Type(() => Object),
  );
