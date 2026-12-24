import { AttendeeService } from './attendee.service';
import { CertificateService } from './certificate.service';
import { NetService } from './net.service';
import { ReportShareService } from './report-share.service';
import { NetSummaryService } from './net-summary.service';

export const services = [
  NetService,
  AttendeeService,
  CertificateService,
  ReportShareService,
  NetSummaryService,
];
