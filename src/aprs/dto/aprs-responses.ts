export type AprsConnectionState = 'connected' | 'disconnected';

export interface AprsEquipmentRef {
  id: string;
  label: string | null;
  categoryName: string;
}

export interface AprsDeviceResponse {
  id: string;
  ssid: string;
  /** With the SSID. */
  callSign: string;
  label: string | null;
  equipment: AprsEquipmentRef | null;
  lastHeardAt: Date | null;
  lastGridSquare: string | null;
  lastSymbol: { table: string; code: string } | null;
  lastDevice: {
    class: string | null;
    vendor: string | null;
    model: string | null;
  } | null;
  createdAt: Date;
}

export interface AprsMeResponse {
  callSign: string;
  consentAcceptedAt: Date | null;
  connectionState: AprsConnectionState | null;
  devices: AprsDeviceResponse[];
}

export interface AprsEquipmentOptions {
  equipment: AprsEquipmentRef[];
  categories: { id: string; name: string }[];
}

export interface AprsConnectionStatus {
  loginId: string;
  connected: boolean;
  connectedSince: Date | null;
  lastLineAt: Date | null;
  userCount: number;
}

export interface AprsSettingsResponse {
  loginCallSign: string | null;
  loginSsid: string | null;
  configured: boolean;
  connections: AprsConnectionStatus[];
}
