import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportJWK, generateKeyPair, importJWK, jwtVerify, type JWK } from 'jose';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { AppConfig } from '../config';
import type { CertificateKind, LevelKey } from '../../shared/constants';
import { CERTIFICATE_KIND_LABELS, CERTIFICATE_VALIDITY_YEARS, ISSUER_NAME } from '../../shared/constants';

/**
 * Draws the Intelligence Systems Academy mark (hexagonal system, three-node neural core and orbit).
 * Vector-drawn with PDFKit so it stays crisp at any size and needs no external asset.
 */
export function drawAcademyMark(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  size: number,
  accent = '#62e7ff',
  inner = '#b8f57a',
): void {
  const cx = x + size / 2;
  const cy = y + size / 2;
  const r = size * 0.46;
  const hex = Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const;
  });
  doc.save();
  doc.lineJoin('round');
  doc.moveTo(hex[0]![0], hex[0]![1]);
  for (const [px, py] of hex.slice(1)) doc.lineTo(px, py);
  doc
    .closePath()
    .lineWidth(Math.max(1, size * 0.045))
    .stroke(accent);
  doc
    .circle(cx, cy, r * 0.62)
    .lineWidth(Math.max(0.5, size * 0.02))
    .strokeColor(accent)
    .opacity(0.55)
    .stroke()
    .opacity(1);
  // Neural core: three nodes joined into a triangle.
  const nodeR = r * 0.36;
  const nodes = [0, 1, 2].map((i) => {
    const angle = (Math.PI * 2 * i) / 3 - Math.PI / 2;
    return [cx + nodeR * Math.cos(angle), cy + nodeR * Math.sin(angle)] as const;
  });
  doc.strokeColor(inner).lineWidth(Math.max(0.8, size * 0.03));
  doc
    .moveTo(nodes[0]![0], nodes[0]![1])
    .lineTo(nodes[1]![0], nodes[1]![1])
    .lineTo(nodes[2]![0], nodes[2]![1])
    .closePath()
    .stroke();
  for (const [nx, ny] of nodes) doc.circle(nx, ny, size * 0.055).fill(inner);
  doc.restore();
}

const KIND_ACCENTS: Partial<Record<CertificateKind, string>> = {
  expert: '#f6c667',
  associate: '#62e7ff',
  program: '#b8f57a',
  internship: '#b8f57a',
};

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
    const lime = KIND_ACCENTS[input.kind] ?? '#b8f57a';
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
    drawAcademyMark(doc, W - 150, 56, 70, cyan, lime);
    const kindLabel =
      input.kind === 'level'
        ? `${(input.level ?? 'level').toUpperCase()} LEVEL CERTIFICATE`
        : input.kind === 'internship'
          ? 'INTERNSHIP COMPLETION CERTIFICATE'
          : CERTIFICATE_KIND_LABELS[input.kind].toUpperCase();

    doc
      .fillColor(cyan)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text('INTELLIGENCE SYSTEMS ACADEMY', 70, 72, { characterSpacing: 2.4 });
    doc.fillColor(muted).font('Helvetica').fontSize(10).text(kindLabel, 70, 90, { characterSpacing: 1.6 });

    doc
      .fillColor(ink)
      .font('Helvetica-Bold')
      .fontSize(38)
      .text(
        input.kind === 'internship' ? 'Certificate of Completion' : 'Certificate of Achievement',
        70,
        140,
      );
    doc.fillColor(muted).font('Helvetica').fontSize(14).text('This credential certifies that', 70, 204);
    doc
      .fillColor(lime)
      .font('Helvetica-Bold')
      .fontSize(30)
      .text(input.recipientName, 70, 236, { width: W - 300 });
    // Program title under the recipient; wraps up to two lines and pushes the note below it.
    const titleText = input.title.trim() || 'the academy program';
    const titleWidth = W - 260;
    doc.fillColor(ink).font('Helvetica').fontSize(15);
    const titleY = 290;
    doc.text(`has successfully completed the ${titleText}`, 70, titleY, {
      width: titleWidth,
      lineGap: 2,
    });
    const titleBottom = Math.max(doc.y, titleY + doc.currentLineHeight());
    doc
      .fillColor(muted)
      .fontSize(12)
      .text(
        'The credential is registered in a public verification registry, signed with Ed25519 and valid for two years from the issue date.',
        70,
        titleBottom + 12,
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

  /**
   * A4 portrait letter of recommendation on a mentor's behalf, issued only for a completed internship
   * and unlocked by payment. Carries the academy mark, the mentor and sponsor details, and a QR code
   * linking to the public credential registry so recruiters can check it.
   */
  async renderRecommendationPdf(input: {
    serial: string;
    recipientName: string;
    roleTitle: string;
    organizationName: string;
    mentorName: string;
    hours: number;
    startsOn: string | null;
    endsOn: string | null;
    issuedAt: Date;
  }): Promise<Buffer> {
    const verifyUrl = this.verifyUrl(input.serial);
    const qr = await QRCode.toBuffer(verifyUrl, {
      margin: 0,
      width: 220,
      errorCorrectionLevel: 'M',
      color: { dark: '#070a22', light: '#ffffff' },
    });
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      info: {
        Title: `Letter of recommendation: ${input.recipientName}`,
        Author: ISSUER_NAME,
        Subject: `Recommendation ${input.serial}`,
      },
    });
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    const W = doc.page.width;
    const H = doc.page.height;
    const navy = '#070a22';
    const ink = '#1b2340';
    const muted = '#6b7394';
    const accent = '#2f6bff';
    doc.rect(0, 0, W, H).fill('#ffffff');
    doc.rect(0, 0, W, 10).fill(navy);
    drawAcademyMark(doc, 60, 46, 60, accent, '#b8f57a');
    doc
      .fillColor(navy)
      .font('Helvetica-Bold')
      .fontSize(15)
      .text('INTELLIGENCE SYSTEMS ACADEMY', 136, 58, { characterSpacing: 1.2 });
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(9.5)
      .text('Practical learning. Verifiable achievement.', 136, 78);
    doc
      .moveTo(60, 122)
      .lineTo(W - 60, 122)
      .lineWidth(1)
      .strokeColor('#dfe4f3')
      .stroke();

    const formatDate = (value: string | null) =>
      value
        ? new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          })
        : null;
    const issued = input.issuedAt.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const mentor = input.mentorName.trim() || 'the internship mentor';
    const period =
      input.startsOn && formatDate(input.endsOn ?? null)
        ? `from ${formatDate(input.startsOn)} to ${formatDate(input.endsOn ?? null)}`
        : input.startsOn
          ? `from ${formatDate(input.startsOn)}`
          : '';
    doc.fillColor(muted).font('Helvetica').fontSize(11).text(issued, 60, 148);
    doc
      .fillColor(ink)
      .font('Helvetica-Bold')
      .fontSize(13)
      .text('TO WHOM IT MAY CONCERN', 60, 196, { characterSpacing: 1.5 });
    doc.moveDown(1.2);
    doc.fillColor(ink).font('Helvetica').fontSize(12);
    doc.text(
      `I am pleased to recommend ${input.recipientName}, who completed a ${input.roleTitle} internship with ${input.organizationName} through the Intelligence Systems Academy${period ? `, ${period}` : ''}. Over the programme ${input.recipientName.split(' ')[0]} logged ${input.hours} hours of supervised work and demonstrated a thoughtful, dependable and curious approach to every task.`,
      60,
      240,
      { width: W - 120, align: 'justify', lineGap: 5 },
    );
    doc.moveDown(0.9);
    doc.text(
      `${input.recipientName.split(' ')[0]} consistently showed the ability to learn quickly, communicate clearly and take ownership of work. I mentored and reviewed the contributions personally, and I would welcome the opportunity to work with ${input.recipientName.split(' ')[0]} again in a professional setting.`,
      60,
      doc.y,
      { width: W - 120, align: 'justify', lineGap: 5 },
    );
    doc.moveDown(0.9);
    doc.text(
      'This letter is issued on the recommendation of the internship mentor and confirmed by the academy. Its authenticity can be checked against the public credential registry using the reference below.',
      60,
      doc.y,
      { width: W - 120, align: 'justify', lineGap: 5 },
    );
    const sigY = H - 220;
    doc.moveTo(60, sigY).lineTo(260, sigY).lineWidth(1).strokeColor(ink).stroke();
    doc
      .fillColor(ink)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(mentor, 60, sigY + 8);
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(9.5)
      .text(`Internship mentor, ${input.organizationName}`, 60, sigY + 25);
    doc.moveTo(300, sigY).lineTo(500, sigY).lineWidth(1).strokeColor(ink).stroke();
    doc
      .fillColor(ink)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text('Intelligence Systems Academy', 300, sigY + 8);
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(9.5)
      .text('Programme director', 300, sigY + 25);
    doc.image(qr, W - 190, H - 190, { width: 120, height: 120 });
    doc
      .fillColor(muted)
      .font('Helvetica')
      .fontSize(8)
      .text(input.serial, 60, H - 70);
    doc
      .fillColor(muted)
      .fontSize(8)
      .text('Scan to verify', W - 190, H - 62, { width: 120, align: 'center' });
    doc.end();
    return done;
  }
}

export function defaultExpiry(issuedAt: Date, years = CERTIFICATE_VALIDITY_YEARS): Date {
  const expiry = new Date(issuedAt);
  expiry.setUTCFullYear(expiry.getUTCFullYear() + years);
  return expiry;
}
