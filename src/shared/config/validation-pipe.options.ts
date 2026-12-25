import { ValidationPipeOptions } from '@nestjs/common';

/** Options of the global pipe. Properties that a DTO does not declare are dropped. */
export const validationPipeOptions: ValidationPipeOptions = {
  transformOptions: { enableImplicitConversion: true },
  transform: true,
  whitelist: true,
};
