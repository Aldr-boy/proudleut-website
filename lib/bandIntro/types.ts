export type BandIntroSubmissionPayload = {
  idempotencyKey: string;
  bandName: string;
  region: string;
  websiteUrl: string;
  additionalLinks: string[];
  description: string;
  firstName: string;
  lastName: string;
  nickname: string;
  email: string;
  phone: string;
  datenschutz: boolean;
  firmaHidden: string;
  websiteHidden: string;
  elapsedMs: number | null;
};

export type NormalizedBandIntroInput = {
  idempotencyKey: string;
  bandName: string;
  region: string;
  websiteUrl: string | null;
  additionalLinks: string[];
  description: string;
  firstName: string;
  lastName: string | null;
  nickname: string | null;
  email: string;
  phone: string | null;
};

// Verdachtsfall der Bot-Erkennung. Nur feste Werte bzw. eine gueltige Zahl --
// niemals eingesandte Texte (geht so ins Log).
export type BotSuspicion = {
  cause: 'honeypot' | 'too_fast';
  field: 'firma_hidden' | 'website_hidden' | null;
  elapsedMs: number | null;
};

export type ParseFailureReason = 'bot' | 'validation';

export type ParseResult =
  | { ok: true; data: NormalizedBandIntroInput }
  | { ok: false; reason: 'bot'; suspicion: BotSuspicion }
  | { ok: false; reason: 'validation'; message: string };

export type MailSendOutcome =
  | { status: 'gesendet'; messageId: string }
  | { status: 'fehlgeschlagen'; errorMessage: string }
  | { status: 'ungeklaert'; errorMessage: string };

export type SubmitBandIntroResult =
  | { kind: 'accepted'; id: string; confirmationMailSent: boolean }
  | { kind: 'bot_suspect'; suspicion: BotSuspicion }
  | { kind: 'validation_error'; message: string }
  | { kind: 'rate_limited'; retryAfterSeconds: number }
  | { kind: 'temporarily_unavailable' }
  | { kind: 'server_error' };
