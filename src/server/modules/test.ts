import type { FastifyInstance } from 'fastify';
import { MemoryMailDriver } from '../mail/mailer';
import { HttpError } from '../lib/errors';
import { queryOf } from '../mappers';

/**
 * Test-only helpers used by Playwright E2E runs to read e-mails from the in-memory mail driver.
 * Registered only when TEST_HOOKS_TOKEN is set and NODE_ENV is not production.
 */
export async function testRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', async (req) => {
    const token = req.headers['x-test-token'];
    const provided = Array.isArray(token) ? token[0] : token;
    if (!app.ctx.config.testHooksToken || provided !== app.ctx.config.testHooksToken)
      throw new HttpError(401, 'unauthorized', 'Test token missing.');
  });

  app.get('/mails', async (req) => {
    const to = queryOf(req.query).to?.toLowerCase();
    await app.ctx.outbox.processDue(50);
    const driver = app.ctx.mailer;
    if (!(driver instanceof MemoryMailDriver))
      throw new HttpError(409, 'not_memory', 'Test hooks require MAIL_DRIVER=memory.');
    const items = driver.sent
      .filter((mail) => !to || mail.to.toLowerCase() === to)
      .map((mail) => ({ to: mail.to, subject: mail.subject, text: mail.text, html: mail.html }));
    return { items };
  });

  app.get('/last-mail', async (req) => {
    const to = queryOf(req.query).to;
    if (!to) throw new HttpError(400, 'bad_request', 'to is required.');
    await app.ctx.outbox.processDue(50);
    const driver = app.ctx.mailer;
    if (!(driver instanceof MemoryMailDriver))
      throw new HttpError(409, 'not_memory', 'Test hooks require MAIL_DRIVER=memory.');
    const mail = driver.lastTo(to);
    if (!mail) throw new HttpError(404, 'not_found', 'No mail for that recipient yet.');
    return { to: mail.to, subject: mail.subject, text: mail.text, html: mail.html };
  });

  app.post('/flush-outbox', async () => ({ processed: await app.ctx.outbox.processDue(50) }));
}
