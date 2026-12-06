import { createHash, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { query, queryOne } from '../db';

export interface CompanySecuritySettings {
  company_id: string;
  first_login_password_change_enabled: boolean;
  captcha_enabled: boolean;
  allow_company_password_change_setting: boolean;
  allow_company_captcha_setting: boolean;
}

export async function ensureSecuritySettingsTables(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS public.platform_security_settings (
      id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
      first_login_password_change_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      captcha_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    INSERT INTO public.platform_security_settings (id)
    VALUES (TRUE) ON CONFLICT (id) DO NOTHING
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS public.company_security_settings (
      company_id UUID PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
      first_login_password_change_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      captcha_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      allow_company_password_change_setting BOOLEAN NOT NULL DEFAULT FALSE,
      allow_company_captcha_setting BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    INSERT INTO public.company_security_settings (company_id, first_login_password_change_enabled, captcha_enabled)
    SELECT company.id, settings.first_login_password_change_enabled, settings.captcha_enabled
    FROM public.companies company
    CROSS JOIN public.platform_security_settings settings
    ON CONFLICT (company_id) DO NOTHING
  `);
}

export async function getCompanySecuritySettings(companyId: string): Promise<CompanySecuritySettings | null> {
  await ensureSecuritySettingsTables();
  return queryOne<CompanySecuritySettings>(
    `SELECT company_id, first_login_password_change_enabled, captcha_enabled,
            allow_company_password_change_setting, allow_company_captcha_setting
     FROM public.company_security_settings WHERE company_id = $1`,
    [companyId]
  );
}

interface CaptchaChallenge {
  id: string;
  imageSvg: string;
}

const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CAPTCHA_LENGTH = 6;
const CAPTCHA_TTL_MINUTES = 5;
const CAPTCHA_MAX_ATTEMPTS = 5;
const CAPTCHA_GLYPHS: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  6: ['01111', '10000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '11110'],
};

function captchaHash(value: string): string {
  const secret = process.env.CAPTCHA_SECRET || process.env.JWT_SECRET || 'dev-secret';
  return createHash('sha256').update(`${secret}:${value}`).digest('hex');
}

function renderCaptchaSvg(answer: string): string {
  const backgroundLines = Array.from({ length: 7 }, () => {
    const x1 = randomInt(0, 220);
    const y1 = randomInt(0, 64);
    const x2 = randomInt(0, 220);
    const y2 = randomInt(0, 64);
    const opacity = (randomInt(15, 36) / 100).toFixed(2);
    return `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="#334155" stroke-opacity="${opacity}" stroke-width="1.5"/>`;
  }).join('');
  const letters = [...answer].map((character, index) => {
    const x = 18 + index * 33;
    const y = randomInt(10, 15);
    const rotation = randomInt(-18, 19);
    const glyph = CAPTCHA_GLYPHS[character];
    const pixels = glyph.flatMap((row, rowIndex) => [...row].flatMap((pixel, columnIndex) => (
      pixel === '1' ? `<rect x="${columnIndex * 3}" y="${rowIndex * 3}" width="2.5" height="2.5" rx=".4"/>` : []
    ))).join('');
    return `<g transform="translate(${x} ${y}) rotate(${rotation} 7 10)" fill="#0f172a">${pixels}</g>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="64" viewBox="0 0 220 64" role="img" aria-label="CAPTCHA challenge">
    <rect width="220" height="64" rx="8" fill="#f1f5f9"/>
    ${backgroundLines}
    ${letters}
  </svg>`;
}

export async function createCaptchaChallenge(clientIp: string): Promise<CaptchaChallenge> {
  await query(`
    CREATE TABLE IF NOT EXISTS public.login_captcha_challenges (
      id UUID PRIMARY KEY,
      answer_hash CHAR(64) NOT NULL,
      client_ip_hash CHAR(64) NOT NULL,
      attempts SMALLINT NOT NULL DEFAULT 0,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query('DELETE FROM public.login_captcha_challenges WHERE expires_at <= NOW()');

  const id = randomUUID();
  const answer = Array.from({ length: CAPTCHA_LENGTH }, () => CAPTCHA_ALPHABET[randomInt(CAPTCHA_ALPHABET.length)]).join('');
  await query(
    `INSERT INTO public.login_captcha_challenges (id, answer_hash, client_ip_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 minute'))`,
    [id, captchaHash(`${id}:${answer}`), captchaHash(clientIp), CAPTCHA_TTL_MINUTES]
  );

  return { id, imageSvg: renderCaptchaSvg(answer) };
}

export async function verifyCaptchaToken(token: string, clientIp: string): Promise<boolean> {
  const separator = token.indexOf(':');
  if (separator <= 0) return false;

  const id = token.slice(0, separator);
  const answer = token.slice(separator + 1).trim().toUpperCase();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !new RegExp(`^[${CAPTCHA_ALPHABET}]{${CAPTCHA_LENGTH}}$`).test(answer)) {
    return false;
  }

  const challenge = await queryOne<{ answer_hash: string }>(
    `UPDATE public.login_captcha_challenges
     SET attempts = attempts + 1
     WHERE id = $1 AND client_ip_hash = $2 AND expires_at > NOW() AND attempts < $3
     RETURNING answer_hash`,
    [id, captchaHash(clientIp), CAPTCHA_MAX_ATTEMPTS]
  );
  if (!challenge) return false;

  const expectedHash = Buffer.from(challenge.answer_hash);
  const submittedHash = Buffer.from(captchaHash(`${id}:${answer}`));
  const matches = expectedHash.length === submittedHash.length && timingSafeEqual(expectedHash, submittedHash);
  if (!matches) return false;

  const consumed = await queryOne<{ id: string }>(
    `DELETE FROM public.login_captcha_challenges
     WHERE id = $1 AND client_ip_hash = $2 AND expires_at > NOW()
     RETURNING id`,
    [id, captchaHash(clientIp)]
  );
  return Boolean(consumed);
}