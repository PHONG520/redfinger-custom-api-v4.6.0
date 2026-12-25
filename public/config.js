/* Frontend-safe configuration. Never place API secrets in this file. */
(function () {
  const params = new URLSearchParams(window.location.search);
  const queryApi = params.get('api');
  let savedApi = '';
  try { savedApi = localStorage.getItem('REDFINGER_API_BASE') || ''; } catch (_) {}
  const initial = queryApi || savedApi || '';
  window.API_BASE = String(initial).trim().replace(/\/$/, '');
})();
