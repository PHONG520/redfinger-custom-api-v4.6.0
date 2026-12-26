'use strict';
const $ = id => document.getElementById(id);
let API_BASE = String(window.API_BASE || '').replace(/\/$/, '');
let adminSession = '';
let cachedKeys = [];
let refreshTimer = null;
let noticeTimer = null;
function showNotice(message, bad = false) {
  const el = $('notice'); el.textContent = message; el.classList.toggle('bad', bad); el.hidden = false;
  clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { el.hidden = true; }, 6500);
}
function setApiStatus(message, bad = false) { const el = $('apiBaseStatus'); el.textContent = message; el.classList.toggle('error', bad); }
function normalizeApiBase(value) {
  const u = new URL(String(value || '').trim());
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw new Error('Nhập URL gốc, ví dụ https://ten-dich-vu.onrender.com');
  return u.origin;
}
(function initApiConfig() {
  const input = $('apiBaseInput'); if (input) input.value = API_BASE;
  $('saveApiBase').addEventListener('click', async () => {
    try {
      const value = normalizeApiBase(input.value); API_BASE = value; window.API_BASE = value;
      try { localStorage.setItem('REDFINGER_API_BASE', value); } catch (_) {}
      setApiStatus('Đang kiểm tra kết nối…');
      const r = await fetch(value + '/api/health', { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.message || d.error || `HTTP ${r.status}`);
      $('connection').textContent = 'API phản hồi'; $('connectionLight').style.background = '#9dbb74';
      setApiStatus(`Kết nối thành công · ${d.database || 'API online'} · ${d.persistence || 'status unknown'}`);
    } catch (e) { setApiStatus('Không thể kết nối: ' + e.message + '. Kiểm tra URL và CORS_ORIGIN.', true); }
  });
})();
async function api(path, options = {}) {
  if (!API_BASE) throw new Error('Chưa cấu hình URL API Render.');
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (adminSession) headers.Authorization = `Bearer ${adminSession}`;
  const res = await fetch(API_BASE + path, { ...options, headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `HTTP ${res.status}`);
    err.status = res.status; err.requestId = data.requestId || res.headers.get('X-Request-ID') || '';
    throw err;
  }
  return data;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function formatDate(s) { if (!s) return '—'; const d = new Date(s); return Number.isNaN(+d) ? '—' : d.toLocaleString('vi-VN'); }
function statusOf(k) { if (k.revoked_at || k.status === 'revoked') return 'revoked'; if (k.status === 'expired' || Date.parse(k.expires_at) <= Date.now()) return 'expired'; return 'active'; }
const statusLabels = { active: 'Đang hoạt động', expired: 'Đã hết hạn', revoked: 'Đã thu hồi' };
function renderStats() {
  const states = cachedKeys.map(statusOf);
  $('totalKeys').textContent = cachedKeys.length;
  $('activeKeys').textContent = states.filter(s => s === 'active').length;
  $('expiredKeys').textContent = states.filter(s => s === 'expired').length;
  $('revokedKeys').textContent = states.filter(s => s === 'revoked').length;
}
function renderKeys() {
  const q = $('keySearch').value.trim().toLocaleLowerCase('vi');
  const status = $('statusFilter').value;
  const rows = cachedKeys.filter(k => {
    const s = statusOf(k); return `${k.label || ''} ${k.id || ''}`.toLocaleLowerCase('vi').includes(q) && (status === 'all' || s === status);
  });
  $('resultsCount').textContent = `${rows.length} / ${cachedKeys.length} key`;
  $('keyRows').innerHTML = rows.length ? rows.map(k => {
    const s = statusOf(k);
    return `<tr><td><span class="key-name">${esc(k.label || 'Access key')}</span><span class="key-sub">ID · ${esc(String(k.id || '').slice(0, 8))}…</span></td><td>${esc(formatDate(k.created_at))}</td><td>${esc(k.duration_hours)} giờ</td><td>${Number(k.device_limit) === 0 ? 'Không giới hạn' : esc(k.device_limit)}</td><td>${esc(formatDate(k.expires_at))}</td><td><span class="status-pill ${s}">${statusLabels[s]}</span></td><td>${s === 'active' ? `<button class="button small-button revoke-button" type="button" data-revoke="${esc(k.id)}">Thu hồi</button>` : '<span class="muted">Không khả dụng</span>'}</td></tr>`;
  }).join('') : '<tr><td colspan="7" class="empty">Không tìm thấy key phù hợp.</td></tr>';
  renderStats();
}
async function login(e) {
  e.preventDefault(); const btn = $('loginForm').querySelector('button[type="submit"]');
  $('loginError').textContent = ''; if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Đang xác thực…';
  try {
    const data = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ token: $('adminToken').value }) });
    adminSession = data.token; $('adminToken').value = ''; $('login').hidden = true; $('dashboard').hidden = false;
    $('connection').textContent = 'Đã xác thực'; $('connectionLight').style.background = '#9dbb74';
    await refreshKeys(); if (refreshTimer) clearInterval(refreshTimer); refreshTimer = setInterval(() => { if (adminSession && !document.hidden) refreshKeys(true); }, 60000);
  } catch (e) {
    $('loginError').textContent = 'Đăng nhập thất bại: ' + e.message + (e.requestId ? ` · Mã yêu cầu: ${e.requestId}` : ''); $('adminToken').value = ''; $('adminToken').focus();
  } finally { btn.disabled = false; btn.innerHTML = '<span>Xác thực quản trị</span><span aria-hidden="true">↗</span>'; }
}
async function refreshKeys(silent = false) {
  const btn = $('refreshBtn'); if (btn) btn.disabled = true;
  try {
    const data = await api('/api/admin/keys'); cachedKeys = Array.isArray(data.keys) ? data.keys : [];
    renderKeys(); $('lastRefresh').textContent = 'Đồng bộ lúc ' + new Date().toLocaleTimeString('vi-VN');
    $('connection').textContent = 'API hoạt động'; $('connectionLight').style.background = '#9dbb74';
    if (!silent) showNotice('Đã đồng bộ ' + cachedKeys.length + ' key từ API.');
  } catch (e) {
    if (e.status === 401 || e.status === 403) { showNotice('Phiên quản trị hết hạn hoặc không có quyền. Vui lòng đăng nhập lại.', true); await logout(false); }
    else showNotice('Không tải được danh sách key: ' + e.message + (e.requestId ? ` · Request ID: ${e.requestId}` : ''), true);
  } finally { if (btn) btn.disabled = false; }
}
function safeCsvCell(value) { let v = String(value ?? ''); if (/^[=+@\-\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
function exportKeys() {
  const rows = [['id','label','duration_hours','device_limit','created_at','expires_at','status'], ...cachedKeys.map(k => [k.id,k.label,k.duration_hours,k.device_limit,k.created_at,k.expires_at,statusOf(k)])];
  const csv = rows.map(row => row.map(safeCsvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'redfinger-keys-' + new Date().toISOString().slice(0,10) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function createKey(e) {
  e.preventDefault(); const btn = $('keyForm').querySelector('button[type="submit"]'); if (btn.disabled) return; btn.disabled = true;
  try {
    const data = await api('/api/admin/keys', { method: 'POST', body: JSON.stringify({ label: $('keyLabel').value.trim(), durationHours: Number($('keyHours').value), deviceLimit: Number($('keyDevices').value) }) });
    const raw = String(data.key || ''); const record = data.record || {};
    if (!raw) throw new Error('Máy chủ không trả key mới. Hãy kiểm tra Render Logs trước khi thử lại.');
    $('newKey').hidden = false;
    $('newKey').innerHTML = `<strong>KEY MỚI · Sao chép ngay, key thô sẽ không hiển thị lần nữa</strong><code id="newKeyValue">${esc(raw)}</code><button type="button" id="copyKey" class="button button-quiet">Sao chép key</button><small>Hết hạn: ${esc(formatDate(record.expires_at))}</small>`;
    $('copyKey').addEventListener('click', async () => { try { await navigator.clipboard.writeText(raw); showNotice('Đã sao chép key vào clipboard.'); } catch (_) { const range = document.createRange(); range.selectNodeContents($('newKeyValue')); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); showNotice('Không thể tự sao chép. Key đã được chọn để bạn sao chép thủ công.', true); } });
    $('keyLabel').value = ''; showNotice('Tạo key thành công. Hãy lưu key ngay; hệ thống chỉ lưu hash và không thể hiển thị lại key thô.'); await refreshKeys(true);
  } catch (e) { showNotice('Không thể tạo key: ' + e.message + (e.requestId ? ` · Request ID: ${e.requestId}` : ''), true); }
  finally { btn.disabled = false; }
}
async function revokeKey(id) {
  const key = cachedKeys.find(k => k.id === id); if (!key) return;
  if (!confirm(`Thu hồi key “${key.label || 'Access key'}”? Người dùng sẽ không thể đăng nhập mới bằng key này và phiên liên kết có thể bị vô hiệu hóa.`)) return;
  try { await api('/api/admin/keys/' + encodeURIComponent(id), { method: 'DELETE' }); showNotice('Đã thu hồi key.'); await refreshKeys(true); }
  catch (e) { showNotice('Không thể thu hồi key: ' + e.message + (e.requestId ? ` · Request ID: ${e.requestId}` : ''), true); }
}
async function logout(callServer = true) {
  if (refreshTimer) clearInterval(refreshTimer); refreshTimer = null;
  if (callServer && adminSession) { try { await api('/api/logout', { method: 'POST' }); } catch (_) {} }
  adminSession = ''; cachedKeys = []; $('dashboard').hidden = true; $('login').hidden = false; $('connection').textContent = 'Chưa kết nối'; $('connectionLight').style.background = '#71816f'; $('loginError').textContent = ''; $('adminToken').focus();
}
$('loginForm').addEventListener('submit', login);
$('keyForm').addEventListener('submit', createKey);
$('keySearch').addEventListener('input', renderKeys);
$('statusFilter').addEventListener('change', renderKeys);
$('refreshBtn').addEventListener('click', () => refreshKeys());
$('exportKeys').addEventListener('click', exportKeys);
$('keyRows').addEventListener('click', e => { const b = e.target.closest('[data-revoke]'); if (b) revokeKey(b.dataset.revoke); });
$('logout').addEventListener('click', () => logout(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden && adminSession) refreshKeys(true); });
