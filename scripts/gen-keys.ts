import { randomBytes } from 'node:crypto';
import { exportJWK, generateKeyPair } from 'jose';

/**
 * Generates the secrets a production deployment needs. Prints them to the terminal: paste them into
 * your secret manager (Render dashboard) and never commit them. Run: npm run gen:keys
 */
async function main() {
  const appSecret = randomBytes(48).toString('base64url');
  const { privateKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
  const jwk = await exportJWK(privateKey);
  console.log('# Copy each value into the matching environment variable (Render > Environment).');
  console.log(`APP_SECRET=${appSecret}`);
  console.log(`CREDENTIAL_SIGNING_JWK=${JSON.stringify(jwk)}`);
  console.log('');
  console.log(
    '# Back up CREDENTIAL_SIGNING_JWK somewhere safe: if it is lost, previously issued certificates can no longer be re-signed.',
  );
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
