export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'INTERNAL_ERROR';
    this.details = details;
  }
}

function buildUrl(path, query) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`/api-proxy${normalized}`, window.location.origin);
  if (query && typeof query === 'object') {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.pathname + url.search;
}

async function request(method, path, { query, body } = {}) {
  const url = buildUrl(path, query);
  const headers = {};
  const init = { method, headers, credentials: 'same-origin' };

  if (body !== undefined && body !== null) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server');
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const err = payload?.error;
    const code = err?.code || (response.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL_ERROR');
    const message = err?.message || `Request failed (${response.status})`;
    if (response.status === 401 && code === 'UNAUTHENTICATED' && !window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
    throw new ApiError(response.status, code, message, err?.details ?? null);
  }

  return payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
}

async function download(path, query, filename) {
  const url = buildUrl(path, query);
  let response;
  try {
    response = await fetch(url, { method: 'GET', credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server');
  }

  if (!response.ok) {
    let err = null;
    try {
      const json = await response.json();
      err = json?.error;
    } catch {
      err = null;
    }
    if (response.status === 401 && err?.code === 'UNAUTHENTICATED') {
      window.location.assign('/login');
    }
    throw new ApiError(response.status, err?.code || 'INTERNAL_ERROR', err?.message || 'Download failed');
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'download.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export const api = {
  get: (path, query) => request('GET', path, { query }),
  post: (path, body) => request('POST', path, { body }),
  patch: (path, body) => request('PATCH', path, { body }),
  put: (path, body) => request('PUT', path, { body }),
  del: (path) => request('DELETE', path),
  download
};

export default api;
