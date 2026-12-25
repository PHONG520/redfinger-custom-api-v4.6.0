
/* Frontend-safe configuration. Never place API secrets in this file. */
(function () {
  const DEFAULT_API_BASE =
    'https://redfinger-custom-api-v4-6-0.onrender.com';

  const params = new URLSearchParams(window.location.search);
  const queryApi = params.get('api');

  let savedApi = '';
  try {
    savedApi = localStorage.getItem('REDFINGER_API_BASE') || '';
  } catch (_) {}

  const initial = queryApi || savedApi || DEFAULT_API_BASE;

  window.API_BASE = String(initial).trim().replace(/\/+$/, '');
})();
