import type { AgentFieldType } from "@prisma/client";

export interface AgentFieldTypeConfig {
  value: AgentFieldType;
  label: string;
  desc: string;
  isFileType: boolean;
  allowedExtensions?: string[];
}

export interface GeoHint {
  countryCode?: string;
  country?: string;
  city?: string;
  region?: string;
}

export interface GeoContextParams {
  timezone?: string;
  locale?: string;
  geoHint?: GeoHint;
}

export interface UserGeoContext {
  timezone: string;
  currentDateTime: string;
  location?: string;
}

export interface TokenPayload {
  userId: string;
}

export interface RecaptchaVerifyResponse {
  success: boolean;
  score?: number;
  action?: string;
  challenge_ts?: string;
  hostname?: string;
  "error-codes"?: string[];
}
