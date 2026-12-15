import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportJWK, generateKeyPair, importJWK, jwtVerify, type JWK } from 'jose';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { AppConfig } from '../config';
import type { CertificateKind, LevelKey } from '../../shared/constants';
import { CERTIFICATE_VALIDITY_YEARS, ISSUER_NAME } from '../../shared/constants';

export interface IssuedCredential {
  payload: Record<string, unknown>;
  jws: string;
}

export interface CredentialInput {
  serial: string;
  kind: CertificateKind;
  title: string;
  description: string;
  recipientName: string;
  issuedAt: Date;
  expiresAt: Date;
  criteriaNarrative: string;
  alignments?: { targetName: string; targetUrl?: string }[];
  score?: number | null;
}

const KEY_ID = 'isa-signing-key-1';
const SIGNING_ALG = 'EdDSA';

export class CredentialService {
  private privateKey: CryptoKey | null = null;
  private publicJwk: JWK | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(private readonly config: AppConfig) {}

  get issuerUrl(): string {
    return `${this.config.appOrigin}/api/v1/credentials/issuer`;
  }

  async init(): Promise<void> {
    if (this.privateKey) return;
    if (!this.initPromise) this.initPromise = this.loadKey();
    await this.initPromise;
  }

  private async loadKey(): Promise<void> {
    let jwk: JWK;
    if (this.config.credentialSigningJwk) {
      try {
        jwk = JSON.parse(this.config.credentialSigningJwk) as JWK;
      } catch {
        throw new Error('CREDENTIAL_SIGNING_JWK must be a JSON Ed25519 private JWK.');
      }
    } else if (!this.config.isProd) {
      const file = path.resolve('tmp/dev-signing-key.json');
      try {
        jwk = JSON.parse(await readFile(file, 'utf8')) as JWK;
      } catch {
        const { privateKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
        jwk = (await exportJWK(privateKey)) as JWK;
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, JSON.stringify(jwk), { mode: 0o600 });
        console.warn(
          'Generated a development credential signing key in tmp/dev-signing-key.json (not for production).',
        );
      }
    } else {
      throw new Error('CREDENTIAL_SIGNING_JWK is required in production to sign certificates and badges.');
    }
    if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.d)
      throw new Error('CREDENTIAL_SIGNING_JWK must be an Ed25519 private JWK (kty=OKP, crv=Ed25519).');
    const key = await importJWK(jwk, SIGNING_ALG);
    this.privateKey = key as CryptoKey;
    const { d: _private, ...publicOnly } = jwk;
    this.publicJwk = { ...publicOnly, kid: KEY_ID, alg: SIGNING_ALG, use: 'sig' } as JWK;
  }

  issuerDto() {
    if (!this.publicJwk) throw new Error('Credential service not initialised.');
    return {
      name: ISSUER_NAME,
      url: this.config.appOrigin,
      publicJwk: this.publicJwk as unknown as JsonWebKey & { kid: string; alg: string; use: string },
    };
  }

  async sign(payload: Record<string, unknown>): Promise<string> {
    await this.init();
    if (!this.privateKey) throw new Error('Signing key unavailable.');
    const { CompactSign } = await import('jose');
    const data = new TextEncoder().encode(JSON.stringify(payload));
    const jws = await new CompactSign(data)
      .setProtectedHeader({ alg: SIGNING_ALG, kid: KEY_ID, cty: 'vc+ld+json', typ: 'JWT' })
      .sign(this.privateKey);
    return jws;
  }

  async verifyJws(jws: string): Promise<Record<string, unknown> | null> {
    await this.init();
    if (!this.publicJwk) return null;
    try {
      const publicKey = await importJWK(this.publicJwk, SIGNING_ALG);
      const { payload } = await jwtVerify(jws, publicKey as CryptoKey, { algorithms: [SIGNING_ALG] });
      return payload as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  buildVerifiableCredential(input: CredentialInput): Record<string, unknown> {
    const origin = this.config.appOrigin;
    const subjectId = `${origin}/api/v1/verify/${input.serial}`;
    return {
      '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
      ],
      id: subjectId,
      type: ['VerifiableCredential', 'OpenBadgeCredential'],
      issuer: { id: `${origin}/`, type: ['Profile'], name: ISSUER_NAME, url: origin },
      validFrom: input.issuedAt.toISOString(),
      validUntil: input.expiresAt.toISOString(),
      name: input.title,
      credentialSubject: {
        type: ['AchievementSubject'],
        id: subjectId,
        name: input.recipientName,
        achievement: {
          id: `${origin}/api/v1/verify/${input.serial}#achievement`,
          type: ['Achievement'],
          achievementType: 'Certificate',
          name: input.title,
          description: input.description,
          criteria: { narrative: input.criteriaNarrative },
          ...(input.alignments?.length
            ? {
                alignment: input.alignments.map((item) => ({
                  type: ['Alignment'],
                  targetName: item.targetName,
                  ...(item.targetUrl ? { targetUrl: item.targetUrl } : {}),
                })),
              }
            : {}),
          ...(typeof input.score === 'number'
            ? {
                result: [
                  {
                    type: ['Result'],
                    resultDescription: 'Assessment score',
                    resultType: 'http://schema.org/Percent',
                    value: { value: input.score },
                  },
                ],
              }
            : {}),
        },
      },
    };
  }

  async issue(input: CredentialInput): Promise<IssuedCredential> {
    const payload = this.buildVerifiableCredential(input);
    const jws = await this.sign(payload);
    return { payload, jws };
  }

  verifyUrl(serial: string): string {
    return `${this.config.appOrigin}/verify/${encodeURIComponent(serial)}`;
  }

  /** A4 landscape PDF certificate with a QR code that links to the public verification page. */
  async renderCertificatePdf(input: {
    serial: string;
    title: string;
    recipientName: string;
    kind: CertificateKind;
    level?: LevelKey | null;
    issuedAt: Date;
    expiresAt: Date;
  }): Promise<Buffer> {
    const verifyUrl = this.verifyUrl(input.serial);
    const qr = await QRCode.toBuffer(verifyUrl, {
      margin: 0,
      width: 220,
      errorCorrectionLevel: 'M',
      color: { dark: '#070a22', light: '#b8f57a' },
    });
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 0,
      info: { Title: input.title, Author: ISSUER_NAME, Subject: `Credential ${input.serial}` },
    });
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    const W = doc.page.width;
    const H = doc.page.height;
    const ink = '#f4f6ff';
    const muted = '#8b95bd';
    const lime = '#b8f57a';
    const cyan = '#62e7ff';
    doc.rect(0, 0, W, H).fill('#070a22');
    doc
      .rect(24, 24, W - 48, H - 48)
      .lineWidth(2)
      .stroke(lime);
    doc
      .rect(36, 36, W - 72, H - 72)
      .lineWidth(0.8)
      .stroke(cyan)
      .opacity(0.6);
    doc.fillOpacity(1).strokeOpacity(1);

    doc
      .fillColor(cyan)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text('INTELLIGENCE SYSTEMS ACADEMY', 70, 72, { characterSpacing: 2.4 });
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(10)
      .text(
        input.kind === 'program'
          ? 'PROFESSIONAL CERTIFICATE'
          : `${(input.level ?? 'level').toUpperCase()} LEVEL CERTIFICATE`,
        70,
        90,
        { characterSpacing: 1.6 },
      );

    doc.fillColor(ink).font('Helvetica-Bold').fontSize(38).text('Certificate of Achievement', 70, 140);
    doc.fillColor(muted).font('Helvetica').fontSize(14).text('This credential certifies that', 70, 204);
    doc
      .fillColor(lime)
      .font('Helvetica-Bold')
      .fontSize(30)
      .text(input.recipientName, 70, 236, { width: W - 300 });
    doc
      .fillColor(ink)
      .font('Helvetica')
      .fontSize(15)
      .text(`has successfully completed the ${input.title}`, 70, 290, { width: W - 300 });
    doc
      .fillColor(muted)
      .fontSize(12)
      .text(
        'The credential is registered in a public verification registry, signed with Ed25519 and valid for two years from the issue date.',
        70,
        318,
        { width: W - 320, lineGap: 3 },
      );

    doc.fillColor(muted).fontSize(9.5).text('CREDENTIAL ID', 70, 420, { characterSpacing: 1.2 });
    doc.fillColor(ink).font('Courier-Bold').fontSize(14).text(input.serial, 70, 434);
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(9.5)
      .text(
        `Issued ${input.issuedAt.toISOString().slice(0, 10)}  ·  Valid until ${input.expiresAt.toISOString().slice(0, 10)}`,
        70,
        458,
      );
    doc
      .fillColor(muted)
      .fontSize(9)
      .text(verifyUrl, 70, H - 62, { width: W - 260 });

    doc.image(qr, W - 190, H - 190, { width: 130, height: 130 });
    doc
      .fillColor(muted)
      .fontSize(8)
      .text('Scan to verify', W - 190, H - 52, { width: 130, align: 'center' });
    doc.end();
    return done;
  }
}

export function defaultExpiry(issuedAt: Date, years = CERTIFICATE_VALIDITY_YEARS): Date {
  const expiry = new Date(issuedAt);
  expiry.setUTCFullYear(expiry.getUTCFullYear() + years);
  return expiry;
}
