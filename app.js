'use strict';

const { randomUUID, timingSafeEqual } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { normalizePhone } = require('./lib/cache');
const { createMetrics, createLogger } = require('./lib/logger');

const VERSION = '1.1.0';
const noMatch = { error: 'No match found' };
const unavailable = { error: 'Directory unavailable' };

function authorize(req, settings, enabled) {
  if (!enabled || !settings.adminToken) return 404;
  if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return 403;
  const actual = Buffer.from(req.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + settings.adminToken);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return 401;
  return 200;
}

function createApp({ service, settings, log = () => {}, now = Date.now, uptime = process.uptime,
  metrics = createMetrics(), express = require('express') }) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('trust proxy', false);
  app.use((req,res,next) => { res.set('Cache-Control','no-store'); next(); });
  let lastManual = -Infinity;

  app.get('/lookup/:number', (req,res) => {
    const start = performance.now();
    const requestId = randomUUID();
    let outcome = 'unavailable', recorded = false;
    const record = (aborted) => {
      if (recorded) return;
      recorded = true;
      const ms = Math.max(0, performance.now()-start);
      const result = aborted ? 'aborted' : outcome;
      metrics.record(result, ms, now());
      log('info','lookup',{ requestId, outcome:result, status:aborted ? null : res.statusCode, durationMs: Math.round(ms*1000)/1000 });
    };
    res.once('finish',()=>record(false));
    res.once('close',()=>record(!res.writableFinished));
    const phone = normalizePhone(req.params.number);
    if (!phone) { outcome='invalid'; return res.status(400).json({ error:'Invalid phone number' }); }
    const result = service.lookup(phone);
    outcome = result.outcome;
    if (outcome === 'hit') return res.type('text/plain').send(result.name);
    if (outcome === 'miss') return res.status(404).json(noMatch);
    return res.status(503).json(unavailable);
  });
  const admin = (enabled) => (req,res,next) => {
    const status = authorize(req, settings, enabled);
    if (status !== 200) return res.status(status).json({ error: status === 404 ? 'Endpoint disabled' : 'Access denied' });
    next();
  };
  app.head('/cache', admin(settings.enableCacheInspection), (_req,res)=>res.sendStatus(405));
  app.get('/cache', admin(settings.enableCacheInspection), (_req,res)=>res.json(service.inspect()));
  app.post('/refresh', admin(true), async (_req,res) => {
    if (service.state().refreshInProgress) return res.status(409).json({ error:'Refresh in progress' });
    if (now()-lastManual < 60000) return res.status(429).json({ error:'Refresh throttled' });
    lastManual = now();
    try {
      const result = await service.refresh('manual');
      if (result.outcome === 'busy') return res.status(409).json({ error:'Refresh in progress' });
      if (result.outcome !== 'success') return res.status(503).json({ error:result.error || 'Directory unavailable' });
      return res.json({ message:result.persisted ? 'Cache refreshed' : 'Memory refreshed; disk persistence failed', ...result });
    } catch { return res.status(503).json(unavailable); }
  });
  app.get('/health', (_req,res) => res.json({ version:VERSION, ...service.state(), uptimeSeconds:Math.floor(uptime()), lookup:metrics.snapshot() }));
  app.get('/ready', (_req,res) => {
    const { usable, cacheSize, lastPreloadAt, cacheAgeSeconds, state } = service.state();
    return res.status(usable ? 200 : 503).json({ status:usable ? 'ready' : 'not-ready', cacheSize, lastPreloadAt, cacheAgeSeconds, state });
  });
  app.use((_req,res)=>res.status(404).json({ error:'Unknown endpoint' }));
  // Express may produce URI errors before the lookup handler; never log the raw path or stack.
  app.use((err,req,res,_next) => {
    const invalid = err instanceof URIError || err.status === 400;
    if (invalid && req.path.startsWith('/lookup/')) {
      metrics.record('invalid',0,now());
      log('info','lookup',{requestId:randomUUID(),outcome:'invalid',status:400,durationMs:0});
    } else log('error','http_error',{ error:'HTTP_ERROR' });
    if (!res.headersSent) res.status(invalid ? 400 : 500).json({ error:invalid ? 'Invalid request' : 'Internal error' });
    else res.destroy();
  });
  return app;
}

async function main() {
  const path = require('node:path');
  require('dotenv').config({ path: process.env.ENV_FILE || path.join(__dirname,'.env') });
  const { config } = require('./lib/config');
  const { createStore } = require('./lib/snapshotStore');
  const { createBreezeClient } = require('./lib/breezeClient');
  const { createService } = require('./lib/refreshService');
  const log = createLogger();
  let settings;
  try { settings = config(); }
  catch (err) { log('error','startup_failed',{ error:err.code || 'INVALID_CONFIG' }); process.exitCode=1; return; }
  const service = createService({ settings, store:createStore(settings.cacheFile), fetchPeople:createBreezeClient(settings), log });
  await service.restore();
  const app = createApp({ service, settings, log });
  const server = app.listen(settings.port,settings.host,()=>{
    log('info','listening',{ port:settings.port, version:VERSION });
    void service.refresh('startup');
  });
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    log('info','shutdown');
    server.close();
    server.closeIdleConnections?.();
    const timeout = setTimeout(()=>{server.closeAllConnections?.(); process.exit(1);},10000);
    timeout.unref();
    await service.stop();
    clearTimeout(timeout);
  };
  server.on('error',async()=>{log('error','startup_failed',{error:'LISTEN_FAILED'}); await shutdown(); process.exitCode=1;});
  process.on('SIGINT',shutdown); process.on('SIGTERM',shutdown);
  process.on('message',(msg)=>{if(msg==='shutdown') void shutdown();});
}
if (require.main === module) main().catch(()=>{createLogger()('error','startup_failed',{error:'STARTUP_FAILED'});process.exitCode=1;});
module.exports = { createApp, authorize };
