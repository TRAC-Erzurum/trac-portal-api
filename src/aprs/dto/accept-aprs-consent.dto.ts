import { Equals } from 'class-validator';

export class AcceptAprsConsentDto {
  // `unknown` keeps implicit conversion from turning any truthy value into true.
  @Equals(true)
  accept: unknown;
}
