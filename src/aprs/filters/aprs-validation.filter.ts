import { ArgumentsHost, BadRequestException, Catch } from '@nestjs/common';
import { HttpExceptionFilter } from '../../shared/filters/http-exception.filter';

/** The global ValidationPipe reports a list of messages; APRS answers with one key. */
@Catch(BadRequestException)
export class AprsValidationFilter extends HttpExceptionFilter {
  catch(exception: BadRequestException, host: ArgumentsHost) {
    const body = exception.getResponse() as { message?: unknown };
    super.catch(
      Array.isArray(body.message)
        ? new BadRequestException('error.invalidData')
        : exception,
      host,
    );
  }
}
