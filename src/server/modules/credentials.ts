import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportJWK, generateKeyPair, importJWK, jwtVerify, type JWK } from 'jose';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { AppConfig } from '../config';
import type { CertificateKind, LevelKey } from '../../shared/constants';
import { CERTIFICATE_VALIDITY_YEARS, ISSUER_NAME } from '../../shared/constants';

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

  /**
   * A4 landscape PDF certificate in the classic international style: ivory paper, credential-specific
   * accents, engraved borders with guilloche bands and corner flourishes, serif typography, a foil seal
   * with ribbon, two signature blocks, the credential ID and a QR code linking to public verification.
   * Mirrors web/src/components/CertificateArtwork.tsx so previews match what is issued.
   */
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
      width: 320,
      errorCorrectionLevel: 'M',
      color: { dark: '#1b2a4a', light: '#fbf8f0' },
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
    const cx = W / 2;
    const S = W / 1123; // scale from the web artwork's 1123-unit design width
    const PAPER = '#fbf8f0';
    const NAVY = '#1b2a4a';
    const GOLD = '#b8913f';
    const INK = '#2b2b33';
    const MUTED = '#6c6552';
    const label =
      input.kind === 'level'
        ? `${(input.level ?? 'level').replace(/^./, (c) => c.toUpperCase())} Level Certificate`
        : input.kind === 'internship'
          ? 'Certificate of Internship Completion'
          : input.kind === 'associate'
            ? 'Associate Certificate'
            : input.kind === 'expert'
              ? 'Expert Certificate'
              : 'Certificate of Completion';
    const accent =
      input.kind === 'level' && input.level === 'expert'
        ? '#713f88'
        : input.kind === 'level'
          ? '#0f6b68'
          : input.kind === 'associate'
            ? '#2759a5'
            : input.kind === 'internship'
              ? '#2f6b48'
              : input.kind === 'expert'
                ? '#7a2946'
                : GOLD;
    const accentSoft =
      input.kind === 'level' && input.level === 'expert'
        ? '#eadff0'
        : input.kind === 'level'
          ? '#d8ece8'
          : input.kind === 'associate'
            ? '#d9e2f5'
            : input.kind === 'internship'
              ? '#dbe8e1'
              : input.kind === 'expert'
                ? '#f0dce3'
                : '#efe4c9';
    const body =
      input.kind === 'level' && input.level === 'expert'
        ? '#40244f'
        : input.kind === 'level'
          ? '#143b4a'
          : input.kind === 'internship'
            ? '#1e4631'
            : input.kind === 'expert'
              ? '#4a1831'
              : NAVY;
    const ribbon =
      input.kind === 'level' && input.level === 'expert'
        ? '#512b68'
        : input.kind === 'level'
          ? '#0a4f54'
          : input.kind === 'associate'
            ? '#1f3f8f'
            : input.kind === 'expert'
              ? '#5b1832'
              : input.kind === 'internship'
                ? '#225438'
                : NAVY;
    const ribbonEdge =
      input.kind === 'level' && input.level === 'expert'
        ? '#a875b8'
        : input.kind === 'level'
          ? '#064145'
          : input.kind === 'associate'
            ? '#132a63'
            : input.kind === 'expert'
              ? '#b58b3c'
              : input.kind === 'internship'
                ? GOLD
                : GOLD;
    const nameColor = accent === GOLD ? '#7a5a14' : accent;

    doc.rect(0, 0, W, H).fill(PAPER);
    doc.save();
    doc
      .fillOpacity(0.2)
      .fillColor(accentSoft)
      .rect(33, 33, W - 66, H - 66)
      .fill();
    doc.restore();
    // Engraved borders
    doc
      .lineWidth(2.2)
      .strokeColor(body)
      .rect(15, 15, W - 30, H - 30)
      .stroke();
    doc
      .lineWidth(1.2)
      .strokeColor(accent)
      .rect(25.5, 25.5, W - 51, H - 51)
      .stroke();
    doc
      .lineWidth(0.5)
      .strokeColor(body)
      .strokeOpacity(0.55)
      .rect(33, 33, W - 66, H - 66)
      .stroke();
    doc.strokeOpacity(1);
    // Guilloche bands (paired sine waves)
    doc.strokeColor(accent).strokeOpacity(0.35).lineWidth(0.5);
    for (const [base, phase] of [
      [42, 0],
      [45, Math.PI],
      [H - 42, 0],
      [H - 45, Math.PI],
    ] as const) {
      doc.moveTo(40 * S * 1.05, base);
      for (let x = 45; x <= W - 40; x += 3) doc.lineTo(x, base + 2 * Math.sin(x / 13 + phase));
      doc.stroke();
    }
    doc.strokeOpacity(1);
    // Corner flourishes
    const corner = (x: number, y: number, sx: 1 | -1, sy: 1 | -1) => {
      doc.save();
      doc.translate(x, y).scale(sx, sy);
      doc.lineWidth(1.8).strokeColor(accent);
      doc.moveTo(0, 52).bezierCurveTo(0, 22, 22, 0, 52, 0).stroke();
      doc.lineWidth(0.8).moveTo(7.5, 43).bezierCurveTo(7.5, 24, 24, 7.5, 43, 7.5).stroke();
      doc
        .lineWidth(0.7)
        .moveTo(16.5, 34.5)
        .bezierCurveTo(19.5, 22.5, 22.5, 19.5, 34.5, 16.5)
        .bezierCurveTo(30, 25.5, 25.5, 30, 16.5, 34.5)
        .closePath()
        .stroke();
      doc.circle(45, 45, 2.4).fill(accent);
      doc.lineWidth(0.6).circle(45, 45, 4.9).stroke();
      doc.restore();
    };
    corner(39, 39, 1, 1);
    corner(W - 39, 39, -1, 1);
    corner(39, H - 39, 1, -1);
    corner(W - 39, H - 39, -1, -1);

    // Emblem and masthead
    drawAcademyMark(doc, cx - 27, 54, 54, accent, NAVY);
    doc
      .fillColor(body)
      .font('Times-Bold')
      .fontSize(17)
      .text('INTELLIGENCE SYSTEMS ACADEMY', 0, 122, { width: W, align: 'center', characterSpacing: 4 });
    doc
      .fillColor(MUTED)
      .font('Times-Italic')
      .fontSize(11.5)
      .text('Learn  ·  Build  ·  Innovate', 0, 145, { width: W, align: 'center', characterSpacing: 1 });

    doc
      .fillColor(body)
      .font('Times-Bold')
      .fontSize(label.length > 28 ? 34 : 40)
      .text(label, 0, label.length > 28 ? 176 : 172, { width: W, align: 'center' });
    // Ornamental rule with diamond
    const ruleY = 218;
    doc.strokeColor(accent).lineWidth(0.8);
    doc
      .moveTo(cx - 105, ruleY)
      .lineTo(cx - 16, ruleY)
      .stroke();
    doc
      .moveTo(cx + 16, ruleY)
      .lineTo(cx + 105, ruleY)
      .stroke();
    doc
      .moveTo(cx, ruleY - 5.5)
      .lineTo(cx + 5.5, ruleY)
      .lineTo(cx, ruleY + 5.5)
      .lineTo(cx - 5.5, ruleY)
      .closePath()
      .fill(accent);
    doc.circle(cx - 22, ruleY, 1.4).fill(accent);
    doc.circle(cx + 22, ruleY, 1.4).fill(accent);

    doc
      .fillColor(MUTED)
      .font('Times-Italic')
      .fontSize(15)
      .text('This is to certify that', 0, 240, { width: W, align: 'center' });
    const nameText = input.recipientName.trim() || 'Recipient';
    const nameSize = nameText.length > 24 ? 26 : nameText.length > 16 ? 30 : 36;
    doc
      .fillColor(nameColor)
      .font('Times-BoldItalic')
      .fontSize(nameSize)
      .text(nameText, 60, 268, { width: W - 120, align: 'center' });
    const nameBottom = doc.y + 4;
    doc.strokeColor(accent).lineWidth(0.7);
    doc
      .moveTo(cx - 150, nameBottom)
      .lineTo(cx + 150, nameBottom)
      .stroke();
    doc
      .lineWidth(0.4)
      .moveTo(cx - 120, nameBottom + 3)
      .lineTo(cx + 120, nameBottom + 3)
      .stroke();

    doc
      .fillColor(INK)
      .font('Times-Roman')
      .fontSize(14)
      .text(
        input.kind === 'internship'
          ? 'has successfully completed a supervised internship under the'
          : 'has successfully completed all prescribed requirements of the',
        0,
        nameBottom + 22,
        { width: W, align: 'center' },
      );
    const titleText = input.title.trim() || 'the academy program';
    const titleSize = titleText.length > 70 ? 18 : 22;
    doc
      .fillColor(body)
      .font('Times-BoldItalic')
      .fontSize(titleSize)
      .text(titleText, 80, doc.y + 4, { width: W - 160, align: 'center', lineGap: 1 });
    doc
      .fillColor(MUTED)
      .font('Times-Roman')
      .fontSize(11.5)
      .text(
        'at 100% completion of every lesson, assessment, quiz, test and examination.',
        0,
        Math.min(doc.y + 6, 396),
        {
          width: W,
          align: 'center',
        },
      );

    // Signature blocks
    const signature = (sx: number, sy: number, role: string, org: string) => {
      doc.strokeColor(accent).lineWidth(0.9);
      doc
        .moveTo(sx - 90, sy)
        .bezierCurveTo(sx - 45, sy - 3, sx + 45, sy + 3, sx + 90, sy - 0.8)
        .stroke();
      doc
        .fillColor(INK)
        .font('Times-Italic')
        .fontSize(16)
        .text(role, sx - 120, sy - 22, { width: 240, align: 'center' });
      doc
        .fillColor(MUTED)
        .font('Times-Roman')
        .fontSize(7)
        .text(org, sx - 120, sy + 11, { width: 240, align: 'center', characterSpacing: 1.6 });
    };
    const sigY = 447;
    signature(225, sigY, 'Director of Learning', 'INTELLIGENCE SYSTEMS ACADEMY');
    signature(617, sigY, 'Registrar', 'OFFICE OF THE REGISTRAR');

    // Foil seal with ribbon
    const sealX = cx;
    const sealY = sigY - 2;
    const r = 38;
    doc.save();
    doc.fillColor(ribbon).strokeColor(ribbonEdge);
    doc.lineWidth(0.8);
    doc
      .moveTo(sealX - 22, sealY + 22)
      .lineTo(sealX - 30, sealY + 78)
      .lineTo(sealX - 18, sealY + 70.8)
      .lineTo(sealX - 6, sealY + 78)
      .lineTo(sealX - 10, sealY + 22)
      .closePath()
      .fillAndStroke();
    doc
      .moveTo(sealX + 22, sealY + 22)
      .lineTo(sealX + 10, sealY + 78)
      .lineTo(sealX + 6, sealY + 78)
      .lineTo(sealX + 18, sealY + 70.8)
      .lineTo(sealX + 30, sealY + 78)
      .lineTo(sealX + 22, sealY + 22)
      .closePath()
      .fillAndStroke();
    for (let i = 0; i < 28; i += 1) {
      const angle = (Math.PI * 2 * i) / 28;
      doc.circle(sealX + (r - 1) * Math.cos(angle), sealY + (r - 1) * Math.sin(angle), r * 0.075).fill(GOLD);
    }
    doc.circle(sealX, sealY, r * 0.93).fillAndStroke('#e2bf6e', '#7d5c17');
    doc.lineWidth(0.9).strokeColor('#6a4d12').dash(2.4, { space: 1.8 });
    doc.circle(sealX, sealY, r * 0.74).stroke();
    doc.undash();
    doc
      .lineWidth(0.6)
      .circle(sealX, sealY, r * 0.6)
      .stroke();
    doc
      .fillColor('#3b2a06')
      .font('Times-Bold')
      .fontSize(19)
      .text('ISA', sealX - 40, sealY - 14, { width: 80, align: 'center' });
    doc
      .font('Times-Roman')
      .fontSize(5)
      .text('OFFICIAL SEAL', sealX - 40, sealY + 7, { width: 80, align: 'center', characterSpacing: 1 });
    doc.restore();

    // Credential record and QR
    const issued = input.issuedAt.toISOString().slice(0, 10);
    const expires = input.expiresAt.toISOString().slice(0, 10);
    doc
      .fillColor(MUTED)
      .font('Times-Roman')
      .fontSize(6.5)
      .text('CREDENTIAL ID', 100, 496, { characterSpacing: 1.6 });
    doc.fillColor(body).font('Courier-Bold').fontSize(11).text(input.serial, 100, 508);
    doc
      .fillColor(MUTED)
      .font('Times-Roman')
      .fontSize(9)
      .text(`Issued ${issued}  ·  Valid until ${expires}`, 100, 523);
    doc.fontSize(8.5).text('Verify authenticity online · Registry signed with Ed25519', 100, 536);
    doc.fontSize(8).text(verifyUrl, 100, 547, { width: 500 });
    doc.strokeColor(accent).lineWidth(0.6).rect(640, 472, 66, 66).stroke();
    doc.image(qr, 643, 475, { width: 60, height: 60 });
    doc
      .fillColor(MUTED)
      .font('Times-Roman')
      .fontSize(6)
      .text('SCAN TO VERIFY', 620, 543, { width: 106, align: 'center', characterSpacing: 1.2 });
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
