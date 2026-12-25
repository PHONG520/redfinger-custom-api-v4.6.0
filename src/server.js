'use strict';
require('dotenv').config(); // Load local .env for development; production uses platform environment variables.
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ACCESS_CODE = process.env.ACCESS_CODE;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const SESSION_TTL_SECONDS = Math.max(300, Math.min(Number(process.env.SESSION_TTL_SECONDS || 86400), 604800));
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const PLACEHOLDER_SECRET = /^(CHANGE_THIS|GENERATE_|YOUR_|REPLACE_|example|changeme)/i;
if (IS_PRODUCTION) {
  for (const [name, value] of [['ADMIN_TOKEN', ADMIN_TOKEN], ['ACCESS_CODE', ACCESS_CODE]]) {
    if (!value || value.length < 32 || PLACEHOLDER_SECRET.test(value)) {
      console.error(`${name} must be a unique secret of at least 32 characters in production.`);
      process.exit(1);
    }
  }
}
const supabaseReady = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const supabase = supabaseReady ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
}) : null;
if (!ACCESS_CODE || !ADMIN_TOKEN) { console.error('Missing ACCESS_CODE or ADMIN_TOKEN environment variable.'); process.exit(1); }

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : 1);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], upgradeInsecureRequests: []
}}}));
const origins = (process.env.CORS_ORIGIN || '').split(',')
  .map(x => x.trim().replace(/\/$/, ''))
  .filter(x => /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(x));
if (IS_PRODUCTION && origins.length === 0) {
  console.warn('SECURITY WARNING: CORS_ORIGIN is empty/invalid; cross-origin dashboards will be blocked.');
}
// CORS: allow requests without Origin, same-origin dashboard requests, explicitly
// configured frontends, and localhost during development. Never reflect arbitrary origins.
app.use((req, res, next) => {
  const origin = String(req.get('origin') || '').replace(/\/$/, '');
  const ownOrigin = `${req.protocol}://${req.get('host')}`.replace(/\/$/, '');
  const localTrial = process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!origin || origin === ownOrigin || origins.includes(origin) || localTrial) {
    return cors({
      origin: origin || true,
      methods: ['GET','POST','DELETE','OPTIONS'],
      allowedHeaders: ['Content-Type','Authorization','x-admin-token'],
      optionsSuccessStatus: 204
    })(req, res, next);
  }
  return res.status(403).json({ ok: false, error: 'CORS_FORBIDDEN' });
});
app.use((req, res, next) => {
  // Never let browsers or shared proxies cache API responses containing session or admin data.
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  res.setHeader('X-Request-ID', crypto.randomUUID());
  next();
});
app.use(express.json({ limit: '20kb', strict: true }));
app.use(rateLimit({
  windowMs: 60_000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { ok: false, error: 'RATE_LIMITED', message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' }
}));
app.use('/api/login', rateLimit({
  windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { ok: false, error: 'LOGIN_RATE_LIMITED', message: 'Quá nhiều lần thử. Hãy đợi 15 phút.' }
}));
app.use('/api/admin/login', rateLimit({
  windowMs: 15 * 60_000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { ok: false, error: 'ADMIN_LOGIN_RATE_LIMITED', message: 'Quá nhiều lần đăng nhập quản trị. Hãy đợi 15 phút.' }
}));

// Memory fallback keeps the original starter runnable, but persistent storage requires Supabase.
const memory = { sessions: new Map(), devices: [], audits: [], keys: new Map() };
const nowIso = () => new Date().toISOString();
const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
function safeEqual(a,b) { const aa=Buffer.from(String(a||'')), bb=Buffer.from(String(b||'')); return aa.length===bb.length && crypto.timingSafeEqual(aa,bb); }
async function dbList(table, query='select=*') {
  if (!supabase) return null;
  const { data, error } = await supabase.from(table).select(query.replace(/^select=/, '')).order('created_at', { ascending: false }).limit(500);
  if (error) throw error; return data || [];
}
async function audit(action, req, detail={}) {
  const row={ action, actor: req.auth?.role || (req.headers['x-admin-token'] ? 'admin-token' : 'system'), ip: String(req.ip||'').slice(0,100), detail, created_at: nowIso() };
  if (supabase) { const { error }=await supabase.from('audit_logs').insert(row); if(error) console.error('Audit write failed:', error.message); }
  else { memory.audits.unshift({ id:crypto.randomUUID(), ...row }); memory.audits.length=Math.min(memory.audits.length,500); }
}
async function listKeys() {
  if (supabase) { const { data, error } = await supabase.from('access_keys').select('id,key_hash,label,duration_hours,device_limit,created_at,expires_at,revoked_at').order('created_at',{ascending:false}).limit(500); if(error) throw error; return data || []; }
  return [...memory.keys.values()].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
}
async function createAccessKey(label, durationHours, deviceLimit, req) {
  const raw = 'RF-' + crypto.randomBytes(18).toString('hex').toUpperCase();
  const row = { id: crypto.randomUUID(), key_hash: hash(raw), label, duration_hours: durationHours, device_limit: deviceLimit, created_at: nowIso(), expires_at: new Date(Date.now()+durationHours*3600000).toISOString(), revoked_at: null };
  if (supabase) { const { error } = await supabase.from('access_keys').insert(row); if(error) throw error; } else memory.keys.set(row.id,row);
  await audit('access_key_created', req, { id: row.id, label, duration_hours: durationHours, device_limit: deviceLimit });
  return { key: raw, record: { id:row.id,label:row.label,duration_hours:row.duration_hours,device_limit:row.device_limit,created_at:row.created_at,expires_at:row.expires_at,revoked_at:null } };
}
async function revokeAccessKey(id, req) {
  let row;
  if (supabase) { const { data, error } = await supabase.from('access_keys').update({ revoked_at:nowIso() }).eq('id',id).is('revoked_at',null).select('id,label').maybeSingle(); if(error) throw error; row=data; }
  else { row=memory.keys.get(id); if(row && !row.revoked_at) { row.revoked_at=nowIso(); memory.keys.set(id,row); } else row=null; }
  if(row) {
    if (supabase) { const {error}=await supabase.from('sessions').delete().eq('key_id',id); if(error) throw error; }
    else for (const [tokenHash,session] of memory.sessions.entries()) if(session.key_id===id) memory.sessions.delete(tokenHash);
    await audit('access_key_revoked',req,{id,label:row.label});
  }
  return Boolean(row);
}
async function verifyAccessCode(code) {
  if (safeEqual(code, ACCESS_CODE)) return { valid:true, key:null };
  const keyHash=hash(code);
  if (supabase) { const {data,error}=await supabase.from('access_keys').select('id,label,duration_hours,device_limit,expires_at,revoked_at').eq('key_hash',keyHash).maybeSingle(); if(error) throw error; if(!data || data.revoked_at || Date.parse(data.expires_at)<=Date.now()) return {valid:false}; return {valid:true,key:data}; }
  const row=[...memory.keys.values()].find(k=>safeEqual(k.key_hash,keyHash));
  if(!row || row.revoked_at || Date.parse(row.expires_at)<=Date.now()) return {valid:false};
  return {valid:true,key:row};
}
async function createSession(role, ttlSeconds = SESSION_TTL_SECONDS, keyId = null) {
  const token=crypto.randomBytes(32).toString('hex');
  const row={ token_hash:hash(token), role, key_id:keyId, created_at:nowIso(), expires_at:new Date(Date.now()+Math.max(1,Math.min(SESSION_TTL_SECONDS,ttlSeconds))*1000).toISOString() };
  if (supabase) { const { error }=await supabase.from('sessions').insert(row); if(error) throw error; }
  else memory.sessions.set(row.token_hash, row);
  return token;
}
async function getSession(token) {
  if (!token || token.length>256) return null;
  const tokenHash=hash(token); let row;
  if (supabase) { const { data,error }=await supabase.from('sessions').select('token_hash,role,key_id,created_at,expires_at').eq('token_hash',tokenHash).maybeSingle(); if(error) throw error; row=data; }
  else row=memory.sessions.get(tokenHash);
  if (!row || Date.parse(row.expires_at)<=Date.now()) { if(row) await revokeSession(tokenHash); return null; }
  if (row.key_id) { let key; if (supabase) { const {data,error}=await supabase.from('access_keys').select('expires_at,revoked_at').eq('id',row.key_id).maybeSingle(); if(error) throw error; key=data; } else key=memory.keys.get(row.key_id); if(!key || key.revoked_at || Date.parse(key.expires_at)<=Date.now()) { await revokeSession(tokenHash); return null; } }
  return row;
}
async function revokeSession(tokenHash) {
  if (supabase) { const { error }=await supabase.from('sessions').delete().eq('token_hash',tokenHash); if(error) throw error; }
  else memory.sessions.delete(tokenHash);
}
function bearer(req) { const m=String(req.headers.authorization||'').match(/^Bearer\s+(.+)$/i); return m ? m[1].trim() : ''; }
function requireSession(req,res,next) { Promise.resolve().then(async()=>{ const session=await getSession(bearer(req)); if(!session) return res.status(401).json({ok:false,error:'UNAUTHORIZED'}); req.auth=session; req.session=session; next(); }).catch(next); }
function requireAdminSession(req,res,next) { requireSession(req,res,()=>{ if(req.auth.role!=='admin') return res.status(403).json({ok:false,error:'FORBIDDEN'}); next(); }); }
function requireAdmin(req,res,next) { if(!safeEqual(req.headers['x-admin-token']||'',ADMIN_TOKEN)) return res.status(403).json({ok:false,error:'FORBIDDEN'}); req.auth={role:'admin'}; next(); }
async function listDevices() { if(supabase) return await dbList('devices'); return memory.devices.slice().reverse(); }
async function addDevice(name,note) {
  const row={ id:crypto.randomUUID(), name, note, created_at:nowIso() };
  if(supabase) { const {data,error}=await supabase.from('devices').insert(row).select().single(); if(error) throw error; return data; }
  memory.devices.push(row); return row;
}
async function deleteDevice(id) {
  if(supabase) { const {data,error}=await supabase.from('devices').delete().eq('id',id).select('id'); if(error) throw error; return data.length>0; }
  const i=memory.devices.findIndex(d=>d.id===id); if(i<0)return false; memory.devices.splice(i,1); return true;
}
function asyncRoute(fn) { return (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next); }

app.get('/', (_req,res)=>res.json({name:'Redfinger Custom API',status:'online',version:'4.3.0',note:'Independent metadata API; no real third-party cloud-phone connection.'}));
app.get('/api/health', asyncRoute(async(_req,res)=>{
  let database='memory'; if(supabase){ const {error}=await supabase.from('devices').select('id',{head:true,count:'exact'}); database=error?'error':'supabase'; }
  res.status(database==='error'?503:200).json({ok:database!=='error',status:database==='error'?'degraded':'healthy',database,persistence:database==='supabase'?'persistent':'ephemeral',timestamp:nowIso()});
}));
app.get('/api/system',(_req,res)=>res.json({ok:true,service:'redfinger-custom-api',version:'4.3.0',features:['legacy-api-compatible','generated-access-keys','key-expiry-hours','device-limit-metadata','session-expiry','admin-dashboard','device-metadata','audit-log','supabase-persistence'],database:supabaseReady?'supabase':'memory',realRedfingerConnection:false}));
app.post('/api/login',asyncRoute(async(req,res)=>{ const code=String(req.body?.code||'').trim(); const result=await verifyAccessCode(code); if(!result.valid) return res.status(401).json({ok:false,error:'INVALID_CODE',message:'Mã truy cập không hợp lệ, đã hết hạn hoặc bị thu hồi.'}); const keyExpiry=result.key?.expires_at ? Math.max(1,Math.floor((Date.parse(result.key.expires_at)-Date.now())/1000)) : SESSION_TTL_SECONDS; const token=await createSession('user',keyExpiry,result.key?.id||null); res.json({ok:true,token,tokenType:'Bearer',expiresIn:Math.min(SESSION_TTL_SECONDS,keyExpiry),key:result.key?{label:result.key.label,expiresAt:result.key.expires_at,deviceLimit:result.key.device_limit}:null}); }));
app.post('/api/admin/login',asyncRoute(async(req,res)=>{ const token=String(req.body?.token||''); if(!safeEqual(token,ADMIN_TOKEN)) { await audit('admin_login_failed',req); return res.status(401).json({ok:false,error:'INVALID_ADMIN_TOKEN'}); } const sessionToken=await createSession('admin'); req.auth={role:'admin'}; await audit('admin_login',req); res.json({ok:true,token:sessionToken,tokenType:'Bearer',expiresIn:SESSION_TTL_SECONDS,role:'admin'}); }));
app.post('/api/logout',requireSession,asyncRoute(async(req,res)=>{ await revokeSession(req.auth.token_hash); await audit('logout',req); res.json({ok:true}); }));
app.get('/api/verify',requireSession,(req,res)=>res.json({ok:true,valid:true,role:req.auth.role,issuedAt:req.auth.created_at}));
app.get('/api/devices',requireSession,asyncRoute(async(_req,res)=>res.json({ok:true,devices:await listDevices()})));
app.get('/api/admin/overview',requireAdminSession,asyncRoute(async(req,res)=>{ const devices=await listDevices(); let sessions=[], audits=[]; if(supabase){ sessions=await dbList('sessions'); audits=await dbList('audit_logs'); } else { sessions=[...memory.sessions.values()]; audits=memory.audits; } const activeSessions=sessions.filter(s=>Date.parse(s.expires_at)>Date.now()).length; const keys=await listKeys(); await audit('admin_overview_view',req); res.json({ok:true,version:'4.3.0',database:supabaseReady?'supabase':'memory',persistent:supabaseReady,devices:devices.length,activeSessions,keys:keys.filter(k=>!k.revoked_at&&Date.parse(k.expires_at)>Date.now()).length,events:audits.length,uptimeSeconds:Math.floor(process.uptime()),node:process.version,memory:Math.round(process.memoryUsage().heapUsed/1024/1024)}); }));
app.get('/api/admin/devices',requireAdminSession,asyncRoute(async(_req,res)=>res.json({ok:true,devices:await listDevices()})));
app.post('/api/admin/devices',requireAdmin,asyncRoute(async(req,res)=>{ const name=String(req.body?.name||'').trim().slice(0,80), note=String(req.body?.note||'').trim().slice(0,200); if(!name)return res.status(400).json({ok:false,error:'NAME_REQUIRED'}); const item=await addDevice(name,note); await audit('device_metadata_created',req,{id:item.id,name:item.name}); res.status(201).json({ok:true,device:item}); }));
app.post('/api/admin/dashboard/devices',requireAdminSession,asyncRoute(async(req,res)=>{ const name=String(req.body?.name||'').trim().slice(0,80), note=String(req.body?.note||'').trim().slice(0,200); if(!name)return res.status(400).json({ok:false,error:'NAME_REQUIRED'}); const item=await addDevice(name,note); await audit('device_metadata_created',req,{id:item.id,name:item.name}); res.status(201).json({ok:true,device:item}); }));
app.delete('/api/admin/devices/:id',requireAdminSession,asyncRoute(async(req,res)=>{ const id=String(req.params.id||''); if(!/^[a-zA-Z0-9-]{10,80}$/.test(id))return res.status(400).json({ok:false,error:'INVALID_ID'}); const removed=await deleteDevice(id); if(!removed)return res.status(404).json({ok:false,error:'NOT_FOUND'}); await audit('device_metadata_deleted',req,{id}); res.json({ok:true}); }));

app.get('/api/admin/keys',requireAdminSession,asyncRoute(async(_req,res)=>{ const rows=await listKeys(); res.json({ok:true,keys:rows.map(k=>({id:k.id,label:k.label,duration_hours:k.duration_hours,device_limit:k.device_limit,created_at:k.created_at,expires_at:k.expires_at,revoked_at:k.revoked_at,status:k.revoked_at?'revoked':Date.parse(k.expires_at)<=Date.now()?'expired':'active'}))}); }));
app.post('/api/admin/keys',requireAdminSession,asyncRoute(async(req,res)=>{ const label=String(req.body?.label||'').trim().slice(0,80); const durationHours=Number(req.body?.durationHours); const deviceLimit=Number(req.body?.deviceLimit); if(!Number.isSafeInteger(durationHours)||durationHours<1||durationHours>87600)return res.status(400).json({ok:false,error:'INVALID_DURATION_HOURS',message:'Thời hạn phải từ 1 đến 87600 giờ.'}); if(!Number.isSafeInteger(deviceLimit)||deviceLimit<0||deviceLimit>100000)return res.status(400).json({ok:false,error:'INVALID_DEVICE_LIMIT',message:'Giới hạn thiết bị phải từ 0 đến 100000; 0 nghĩa là không giới hạn trong metadata.'}); const created=await createAccessKey(label||'Access key',durationHours,deviceLimit,req); res.status(201).json({ok:true,key:created.key,record:created.record,note:'Device limit is license metadata only; this API does not register or control real cloud phones.'}); }));
app.delete('/api/admin/keys/:id',requireAdminSession,asyncRoute(async(req,res)=>{ const id=String(req.params.id||''); if(!/^[a-zA-Z0-9-]{10,80}$/.test(id))return res.status(400).json({ok:false,error:'INVALID_ID'}); const revoked=await revokeAccessKey(id,req); if(!revoked)return res.status(404).json({ok:false,error:'NOT_FOUND_OR_ALREADY_REVOKED'}); res.json({ok:true}); }));

app.get('/api/admin/sessions',requireAdminSession,asyncRoute(async(_req,res)=>{ let rows=supabase?await dbList('sessions'):Array.from(memory.sessions.values()); rows=rows.filter(s=>Date.parse(s.expires_at)>Date.now()).map(s=>({role:s.role,created_at:s.created_at,expires_at:s.expires_at,token_hint:'••••••••'})); res.json({ok:true,sessions:rows}); }));
app.get('/api/admin/audit',requireAdminSession,asyncRoute(async(_req,res)=>{ const rows=supabase?await dbList('audit_logs'):memory.audits; res.json({ok:true,events:rows.slice(0,100)}); }));
app.use(express.static(path.join(__dirname,'..','public'),{extensions:['html'],maxAge:process.env.NODE_ENV==='production'?'1h':0}));
app.use((req,res)=>res.status(404).json({ok:false,error:'NOT_FOUND'}));
app.use((err, req, res, _next) => {
  console.error('Request failed:', { requestId: res.getHeader('X-Request-ID'), path: req.path, message: String(err?.message || 'unknown').slice(0, 200) });
  if (res.headersSent) return;
  res.status(err?.message === 'CORS origin not allowed' ? 403 : 500)
    .json({ ok: false, error: err?.message === 'CORS origin not allowed' ? 'CORS_FORBIDDEN' : 'INTERNAL_SERVER_ERROR', requestId: res.getHeader('X-Request-ID') });
});
app.listen(PORT,'0.0.0.0',()=>{ console.log(`Custom API v4.3.0 listening on ${PORT}; database=${supabaseReady?'supabase':'memory'}`); if(!supabaseReady) console.warn('WARNING: Supabase is not configured; data is ephemeral and resets on restart.'); });
