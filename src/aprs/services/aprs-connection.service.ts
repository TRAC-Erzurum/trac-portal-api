import { Injectable } from '@nestjs/common';
import {
  AprsConnectionState,
  AprsConnectionStatus,
} from '../dto/aprs-responses';

/** Live state of the APRS-IS connections. There is no ingest yet (#211 2/5). */
@Injectable()
export class AprsConnectionService {
  /** Asked only when the login is set and the user has consented. */
  getConnectionState(_userId: string): AprsConnectionState {
    return 'disconnected';
  }

  getConnections(): AprsConnectionStatus[] {
    return [];
  }
}
