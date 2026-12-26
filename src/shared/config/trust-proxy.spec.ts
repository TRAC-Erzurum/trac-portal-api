import * as express from 'express';
import * as request from 'supertest';
import { TRUSTED_PROXY_HOPS } from './trust-proxy';

describe('client IP behind the trusted proxies', () => {
  const visitor = '203.0.113.7';
  const chain = `${visitor}, 198.51.100.2, 10.0.0.3`;
  const app = express();
  app.set('trust proxy', TRUSTED_PROXY_HOPS);
  app.get('/', (req, res) => void res.send(req.ip));

  // The test client is the socket peer, as the UI nginx is in production.
  it.each([
    ['the chain of the three proxies', { 'X-Forwarded-For': chain }],
    [
      'an address the visitor put in front',
      { 'X-Forwarded-For': `192.0.2.66, ${chain}` },
    ],
    [
      'a CF-Connecting-IP header',
      { 'X-Forwarded-For': chain, 'CF-Connecting-IP': '192.0.2.66' },
    ],
  ])('is the visitor with %s', async (_, headers) => {
    const response = await request(app).get('/').set(headers);
    expect(response.text).toBe(visitor);
  });
});
