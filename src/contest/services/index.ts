export { ContestScoringService } from './contest-scoring.service';
export { ContestService } from './contest.service';
export { ContestFinalizerService } from './contest-finalizer.service';
export { ContestCertificateService } from './contest-certificate.service';
export { ContestProgressService } from './contest-progress.service';

import { ContestScoringService } from './contest-scoring.service';
import { ContestService } from './contest.service';
import { ContestFinalizerService } from './contest-finalizer.service';
import { ContestCertificateService } from './contest-certificate.service';
import { ContestProgressService } from './contest-progress.service';

export const services = [
  ContestScoringService,
  ContestService,
  ContestFinalizerService,
  ContestCertificateService,
  ContestProgressService,
];
