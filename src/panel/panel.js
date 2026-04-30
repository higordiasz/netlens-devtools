const MAX_REQUESTS = 500;
const EXPORT_TOOL_NAME = 'NetLens DevTools Inspector';
const FALLBACK_EXTENSION_VERSION = '0.1.0';
const REDACTED_VALUE = '[REDACTED]';

const state = {
  requests: [],
  selectedId: null,
  section: 'request',
  tabs: {
    request: 'headers',
    response: 'headers'
  },
  formats: {
    request: 'text',
    response: 'text'
  }
};

const elements = {
  counter: document.querySelector('#counter'),
  clearButton: document.querySelector('#clearButton'),
  endpointFilter: document.querySelector('#endpointFilter'),
  methodFilter: document.querySelector('#methodFilter'),
  kindFilter: document.querySelector('#kindFilter'),
  statusFilter: document.querySelector('#statusFilter'),
  bodyFilter: document.querySelector('#bodyFilter'),
  authFilter: document.querySelector('#authFilter'),
  requestRows: document.querySelector('#requestRows'),
  emptyDetails: document.querySelector('#emptyDetails'),
  detailsContent: document.querySelector('#detailsContent'),
  selectedMethod: document.querySelector('#selectedMethod'),
  selectedStatus: document.querySelector('#selectedStatus'),
  selectedKind: document.querySelector('#selectedKind'),
  selectedHost: document.querySelector('#selectedHost'),
  selectedPath: document.querySelector('#selectedPath'),
  selectedUrl: document.querySelector('#selectedUrl'),
  copyCurlButton: document.querySelector('#copyCurlButton'),
  exportJsonButton: document.querySelector('#exportJsonButton'),
  exportTxtButton: document.querySelector('#exportTxtButton'),
  requestSection: document.querySelector('#requestSection'),
  responseSection: document.querySelector('#responseSection'),
  requestTabContent: document.querySelector('#requestTabContent'),
  responseTabContent: document.querySelector('#responseTabContent'),
  formatSwitcherTemplate: document.querySelector('#formatSwitcherTemplate')
};

const requestHeaderNamesWithSensitiveValues = [
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'cookie',
  'set-cookie',
  'token'
];

const authQueryKeys = [
  'access_token',
  'refresh_token',
  'id_token',
  'token',
  'api_key',
  'apikey',
  'client_secret',
  'password',
  'secret',
  'signature',
  'jwt'
];

const sensitiveNameFragments = [
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'token',
  'bearer',
  'access_token',
  'refresh_token',
  'password',
  'passwd',
  'secret',
  'sensitive_string_value'
];

const staticFileExtensions = new Set([
  'js', 'mjs', 'css', 'map', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp4', 'webm', 'mp3', 'wav', 'pdf', 'zip',
  'rar', '7z', 'gz', 'br', 'wasm', 'csv', 'xlsx', 'docx', 'pptx'
]);

boot();

function boot() {
  bindUiEvents();

  chrome.devtools.network.onRequestFinished.addListener(async (harRequest) => {
    const captured = await captureRequest(harRequest);
    addRequest(captured);
  });

  chrome.devtools.network.onNavigated.addListener(() => {
    // Keep captured data after navigation. Use Clear for explicit reset.
  });
}

function bindUiEvents() {
  elements.clearButton.addEventListener('click', () => {
    state.requests = [];
    state.selectedId = null;
    render();
  });

  for (const control of [
    elements.endpointFilter,
    elements.methodFilter,
    elements.kindFilter,
    elements.statusFilter,
    elements.bodyFilter,
    elements.authFilter
  ]) {
    control.addEventListener('input', renderList);
    control.addEventListener('change', renderList);
  }

  document.querySelectorAll('.section-tab').forEach((button) => {
    button.addEventListener('click', () => {
      state.section = button.dataset.section;
      renderDetails();
    });
  });

  document.querySelectorAll('.data-tab').forEach((button) => {
    button.addEventListener('click', () => {
      state.tabs[button.dataset.group] = button.dataset.tab;
      renderDetails();
    });
  });

  elements.copyCurlButton.addEventListener('click', async () => {
    const selected = getSelectedRequest();
    if (!selected) return;
    await navigator.clipboard.writeText(toCurl(selected));
    elements.copyCurlButton.textContent = 'Copied';
    setTimeout(() => {
      elements.copyCurlButton.textContent = 'Copy cURL';
    }, 1000);
  });

  elements.exportJsonButton.addEventListener('click', () => {
    exportSelectedRequest('json', elements.exportJsonButton);
  });

  elements.exportTxtButton.addEventListener('click', () => {
    exportSelectedRequest('txt', elements.exportTxtButton);
  });
}

async function captureRequest(harRequest) {
  const entry = cloneHarEntry(harRequest);
  const responseBody = await getResponseBody(harRequest);
  return normalizeHarEntry(entry, responseBody);
}

function cloneHarEntry(harRequest) {
  try {
    return JSON.parse(JSON.stringify(harRequest));
  } catch (error) {
    return harRequest;
  }
}

function getResponseBody(harRequest) {
  return new Promise((resolve) => {
    try {
      harRequest.getContent((content, encoding) => resolve({ content: content ?? '', encoding: encoding ?? '' }));
    } catch (error) {
      resolve({ content: '', encoding: '', error: error.message });
    }
  });
}

function normalizeHarEntry(entry, responseBody) {
  const request = entry.request ?? {};
  const response = entry.response ?? {};
  const url = safeUrl(request.url ?? '');
  const requestHeaders = normalizeHeaders(request.headers ?? []);
  const responseHeaders = normalizeHeaders(response.headers ?? []);
  const requestBodyText = request.postData?.text ?? '';
  const requestMimeType = request.postData?.mimeType ?? getHeader(requestHeaders, 'content-type') ?? '';
  const responseMimeType = response.content?.mimeType ?? getHeader(responseHeaders, 'content-type') ?? '';
  const decodedResponseText = decodeBody(responseBody.content, responseBody.encoding);
  const requestBodyType = detectBodyType(requestMimeType, requestBodyText);
  const responseBodyType = detectBodyType(responseMimeType, decodedResponseText);
  const bodyType = decodedResponseText ? responseBodyType : requestBodyType;
  const method = request.method ?? 'GET';
  const status = Number(response.status || 0);
  const resourceType = normalizeResourceType(entry._resourceType, responseMimeType);
  const kind = classifyRequest({
    url,
    method,
    resourceType: entry._resourceType,
    requestMimeType,
    responseMimeType,
    requestBodyText,
    responseBodyText: decodedResponseText
  });

  const model = {
    id: crypto.randomUUID(),
    startedAt: entry.startedDateTime ? new Date(entry.startedDateTime) : new Date(),
    timeMs: Math.round(entry.time || 0),
    method,
    url: request.url ?? '',
    host: url?.host ?? '',
    path: url ? `${url.pathname}${url.search}` : request.url ?? '',
    status,
    statusText: response.statusText ?? '',
    resourceType,
    resourceTypeFilter: resourceTypeToFilterValue(resourceType),
    kind,
    bodyType,
    har: entry,
    request: {
      headers: requestHeaders,
      params: extractParams(url),
      cookies: parseRequestCookies(request.cookies ?? [], requestHeaders),
      auth: extractAuth(requestHeaders, url),
      mimeType: requestMimeType,
      bodyType: requestBodyType,
      body: requestBodyText,
      raw: ''
    },
    response: {
      headers: responseHeaders,
      cookies: parseResponseCookies(response.cookies ?? [], responseHeaders),
      mimeType: responseMimeType,
      bodyType: responseBodyType,
      body: decodedResponseText,
      raw: '',
      bodyEncoding: responseBody.encoding,
      bodyReadError: responseBody.error
    }
  };

  model.request.raw = buildRawRequest(model);
  model.response.raw = buildRawResponse(model);
  return model;
}

function addRequest(request) {
  state.requests.unshift(request);
  if (state.requests.length > MAX_REQUESTS) {
    state.requests = state.requests.slice(0, MAX_REQUESTS);
  }
  if (!state.selectedId) {
    state.selectedId = request.id;
  }
  render();
}

function render() {
  elements.counter.textContent = `${state.requests.length} request${state.requests.length === 1 ? '' : 's'}`;
  renderList();
  renderDetails();
}

function renderList() {
  const filtered = getFilteredRequests();
  elements.counter.textContent = `${filtered.length}/${state.requests.length} request${state.requests.length === 1 ? '' : 's'}`;
  elements.requestRows.classList.toggle('empty-state', filtered.length === 0);

  if (filtered.length === 0) {
    elements.requestRows.textContent = state.requests.length === 0
      ? 'Open DevTools before loading the page, then reload to capture all requests.'
      : 'No requests match the current filters.';
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach((request) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `request-row ${request.id === state.selectedId ? 'active' : ''}`;
    row.addEventListener('click', () => {
      state.selectedId = request.id;
      render();
    });

    row.append(
      createPill(request.method, `method ${methodClass(request.method)}`),
      createPill(String(request.status || 'n/a'), `status-pill ${statusClass(request.status)}`),
      createUrlCell(request),
      createPill(request.resourceType, `kind-pill ${resourceTypeClass(request.resourceType)}`),
      createText('span', request.timeMs ? `${request.timeMs} ms` : 'n/a', 'time-cell')
    );

    fragment.append(row);
  });

  elements.requestRows.replaceChildren(fragment);
}

function renderDetails() {
  const request = getSelectedRequest();
  elements.emptyDetails.classList.toggle('hidden', Boolean(request));
  elements.detailsContent.classList.toggle('hidden', !request);

  if (!request) return;

  elements.selectedMethod.className = `badge method ${methodClass(request.method)}`;
  elements.selectedStatus.className = `badge status-pill ${statusClass(request.status)}`;
  elements.selectedKind.className = `badge kind-pill ${resourceTypeClass(request.resourceType)}`;
  elements.selectedMethod.textContent = request.method;
  elements.selectedStatus.textContent = request.status ? `${request.status} ${request.statusText}` : 'No status';
  elements.selectedKind.textContent = request.resourceType;
  elements.selectedHost.textContent = request.host || 'Unknown host';
  elements.selectedPath.textContent = request.path || request.url || '/';
  elements.selectedUrl.textContent = request.url;
  elements.selectedUrl.title = request.url;

  document.querySelectorAll('.section-tab').forEach((button) => {
    button.classList.toggle('active', button.dataset.section === state.section);
  });

  document.querySelectorAll('.data-tab').forEach((button) => {
    button.classList.toggle('active', button.dataset.group === state.section && button.dataset.tab === state.tabs[state.section]);
  });

  elements.requestSection.classList.toggle('hidden', state.section !== 'request');
  elements.responseSection.classList.toggle('hidden', state.section !== 'response');

  renderActiveTab(request);
}

function renderActiveTab(request) {
  if (state.section === 'request') {
    renderRequestTab(request);
  } else {
    renderResponseTab(request);
  }
}

function renderRequestTab(request) {
  const tab = state.tabs.request;
  if (tab === 'headers') return renderTable(elements.requestTabContent, request.request.headers, 'No request headers available.');
  if (tab === 'params') return renderTable(elements.requestTabContent, request.request.params, 'No query params available.');
  if (tab === 'cookies') return renderTable(elements.requestTabContent, request.request.cookies, 'No request cookies available.');
  if (tab === 'auth') return renderAuth(elements.requestTabContent, request.request.auth);
  if (tab === 'body') return renderBody(elements.requestTabContent, request.request.body, request.request.mimeType, 'request');
  if (tab === 'raw') return renderCode(elements.requestTabContent, request.request.raw || 'No raw request available.');
}

function renderResponseTab(request) {
  const tab = state.tabs.response;
  if (tab === 'headers') return renderTable(elements.responseTabContent, request.response.headers, 'No response headers available.');
  if (tab === 'cookies') return renderTable(elements.responseTabContent, request.response.cookies, 'No response cookies available.');
  if (tab === 'preview') return renderPreview(elements.responseTabContent, request);
  if (tab === 'body') return renderBody(elements.responseTabContent, request.response.body, request.response.mimeType, 'response', request.response.bodyReadError);
  if (tab === 'raw') return renderCode(elements.responseTabContent, request.response.raw || 'No raw response available.');
}

function renderTable(container, rows, emptyText = 'No data available.') {
  if (!rows || rows.length === 0) {
    container.replaceChildren(createEmptyBlock(emptyText));
    return;
  }

  const table = document.createElement('table');
  table.className = 'table';
  const tbody = document.createElement('tbody');

  rows.forEach((row) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    const td = document.createElement('td');
    th.textContent = row.name ?? row.key ?? '';
    td.textContent = maskIfSensitive(th.textContent, row.value ?? '');
    tr.append(th, td);
    tbody.append(tr);
  });

  table.append(tbody);
  container.replaceChildren(table);
}

function renderAuth(container, authItems) {
  if (!authItems || authItems.length === 0) {
    container.replaceChildren(createEmptyBlock('No obvious auth data found in Authorization headers, auth-like query params, cookies or URL credentials.'));
    return;
  }

  const rows = authItems.map((item) => ({
    name: `${item.source}: ${item.name}`,
    value: item.value
  }));
  renderTable(container, rows);
}

function renderBody(container, bodyText, mimeType, side, readError) {
  const wrapper = document.createElement('div');
  const switcher = elements.formatSwitcherTemplate.content.cloneNode(true);
  const content = document.createElement('div');
  content.className = 'body-rendered';
  wrapper.append(switcher, content);

  const formatButtons = wrapper.querySelectorAll('.format-button');
  formatButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.format === state.formats[side]);
    button.addEventListener('click', () => {
      state.formats[side] = button.dataset.format;
      renderActiveTab(getSelectedRequest());
    });
  });

  if (readError) {
    wrapper.append(createWarningBlock(`The response body could not be read: ${readError}`));
  }

  if (!bodyText) {
    content.replaceChildren(createEmptyBlock('No body available.'));
  } else {
    content.replaceChildren(renderBodyFormat(bodyText, mimeType, state.formats[side]));
  }

  container.replaceChildren(wrapper);
}

function renderBodyFormat(bodyText, mimeType, format) {
  try {
    if (format === 'json') return createHighlightedCodeBlock(formatJson(bodyText), 'json');
    if (format === 'form') return renderFormBody(bodyText);
    if (format === 'hex') return createCodeBlock(toHex(bodyText));
    if (format === 'xml') return createCodeBlock(formatXml(bodyText));
    if (format === 'javascript') return createHighlightedCodeBlock(bodyText, 'javascript');
    if (format === 'messagepack') return createWarningBlock('MessagePack decoding is planned for the next iteration. For now, inspect the payload using Hex or Raw.');
    return createCodeBlock(bodyText);
  } catch (error) {
    return createWarningBlock(`Could not render as ${format.toUpperCase()}: ${error.message}`);
  }
}

function renderPreview(container, request) {
  const body = request.response.body;
  const mimeType = request.response.mimeType;

  if (!body) {
    container.replaceChildren(createEmptyBlock('No preview available.'));
    return;
  }

  if (mimeType.startsWith('image/') && request.response.bodyEncoding === 'base64') {
    const image = document.createElement('img');
    image.src = `data:${mimeType};base64,${request.response.body}`;
    image.alt = 'Response image preview';
    image.style.maxWidth = '100%';
    image.style.borderRadius = '12px';
    container.replaceChildren(image);
    return;
  }

  if (isProbablyJson(mimeType, body)) {
    try {
      const tree = document.createElement('div');
      tree.className = 'preview-tree';
      tree.append(renderJsonTree(JSON.parse(body)));
      container.replaceChildren(tree);
      return;
    } catch (error) {
      // fallback below
    }
  }

  if (isProbablyXml(mimeType, body)) {
    container.replaceChildren(createCodeBlock(formatXml(body)));
    return;
  }

  if (isProbablyFormUrlEncoded(mimeType, body)) {
    container.replaceChildren(renderFormBody(body));
    return;
  }

  container.replaceChildren(createCodeBlock(body));
}

function renderFormBody(bodyText) {
  const rows = parseFormUrlEncoded(bodyText);

  if (rows.length === 0) {
    return createWarningBlock('Could not parse this body as application/x-www-form-urlencoded.');
  }

  return createFormTable(rows);
}

function createFormTable(rows) {
  const table = document.createElement('table');
  table.className = 'table form-table';
  const tbody = document.createElement('tbody');

  rows.forEach((row) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    const td = document.createElement('td');
    th.textContent = row.name;
    appendFormValue(td, row.name, row.value);
    tr.append(th, td);
    tbody.append(tr);
  });

  table.append(tbody);
  return table;
}

function appendFormValue(container, name, value) {
  if (isSensitiveName(name)) {
    container.textContent = REDACTED_VALUE;
    return;
  }

  if (isProbablyJson('', value)) {
    try {
      container.append(createHighlightedCodeBlock(redactFormValue(name, value), 'json'));
      return;
    } catch (error) {
      // Use plain text below when the value only looks like JSON.
    }
  }

  container.textContent = redactFormValue(name, value);
}

function getFilteredRequests() {
  const endpoint = elements.endpointFilter.value.trim().toLowerCase();
  const method = elements.methodFilter.value;
  const kind = elements.kindFilter.value;
  const statusFilter = elements.statusFilter.value;
  const bodyFilter = elements.bodyFilter.value;
  const onlyAuth = elements.authFilter.checked;

  return state.requests.filter((request) => {
    if (endpoint && !`${request.url} ${request.status} ${request.statusText}`.toLowerCase().includes(endpoint)) return false;
    if (method !== 'all' && request.method !== method) return false;
    if (kind !== 'all' && request.resourceTypeFilter !== kind) return false;
    if (!matchesStatusFilter(request.status, statusFilter)) return false;
    if (bodyFilter !== 'all' && !matchesBodyFilter(request, bodyFilter)) return false;
    if (onlyAuth && request.request.auth.length === 0) return false;
    return true;
  });
}

function matchesBodyFilter(request, filter) {
  return request.bodyType === filter
    || request.request.bodyType === filter
    || request.response.bodyType === filter;
}

function matchesStatusFilter(status, filter) {
  if (filter === 'all') return true;
  if (filter === 'failed') return !status || status >= 400;
  const family = Math.floor(status / 100);
  return `${family}xx` === filter;
}

function getSelectedRequest() {
  return state.requests.find((request) => request.id === state.selectedId) ?? null;
}

function normalizeHeaders(headers) {
  return headers.map((header) => ({
    name: header.name ?? header.key ?? '',
    value: header.value ?? ''
  })).filter((header) => header.name);
}

function getHeader(headers, name) {
  return headers.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value;
}

function safeUrl(value) {
  try {
    return new URL(value);
  } catch (error) {
    return null;
  }
}

function extractParams(url) {
  if (!url) return [];
  return Array.from(url.searchParams.entries()).map(([name, value]) => ({ name, value }));
}

function parseRequestCookies(harCookies, headers) {
  const result = [...(harCookies ?? []).map((cookie) => ({ name: cookie.name, value: cookie.value }))];
  const cookieHeader = getHeader(headers, 'cookie');
  if (!cookieHeader) return result;

  cookieHeader.split(';').map((item) => item.trim()).filter(Boolean).forEach((pair) => {
    const [name, ...rest] = pair.split('=');
    if (!result.some((cookie) => cookie.name === name)) {
      result.push({ name, value: rest.join('=') });
    }
  });

  return result;
}

function parseResponseCookies(harCookies, headers) {
  const result = [...(harCookies ?? []).map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain ?? '',
    path: cookie.path ?? '',
    expires: cookie.expires ?? ''
  }))];

  headers
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .forEach((header) => {
      const [pair] = header.value.split(';');
      const [name, ...rest] = pair.split('=');
      if (!result.some((cookie) => cookie.name === name)) {
        result.push({ name, value: rest.join('=') });
      }
    });

  return result;
}

function extractAuth(headers, url) {
  const result = [];

  headers.forEach((header) => {
    if (requestHeaderNamesWithSensitiveValues.includes(header.name.toLowerCase())) {
      result.push({ source: 'Header', name: header.name, value: maskSensitive(header.value) });
    }
  });

  if (url) {
    authQueryKeys.forEach((key) => {
      const value = url.searchParams.get(key);
      if (value) result.push({ source: 'Query', name: key, value: maskSensitive(value) });
    });

    if (url.username || url.password) {
      result.push({ source: 'URL', name: 'credentials', value: maskSensitive(`${url.username}:${url.password}`) });
    }
  }

  return result;
}

function detectBodyType(mimeType = '', body = '') {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes('application/x-www-form-urlencoded')) return 'form';
  if (normalized.includes('json') || isProbablyJson(normalized, body)) return 'json';
  if (normalized.includes('xml') || isProbablyXml(normalized, body)) return 'xml';
  if (normalized.includes('javascript') || normalized.includes('ecmascript')) return 'javascript';
  if (normalized.includes('msgpack') || normalized.includes('messagepack') || normalized.includes('x-msgpack')) return 'messagepack';
  if (isProbablyFormUrlEncoded('', body)) return 'form';
  if (normalized.startsWith('text/') || normalized.includes('html')) return 'text';
  if (!body) return 'text';
  return hasBinaryCharacters(body) ? 'binary' : 'text';
}

function classifyRequest({ url, method, resourceType, requestMimeType, responseMimeType, requestBodyText, responseBodyText }) {
  const path = url?.pathname ?? '';
  const extension = path.includes('.') ? path.split('.').pop().toLowerCase() : '';
  const mime = `${requestMimeType} ${responseMimeType}`.toLowerCase();
  const body = `${requestBodyText} ${responseBodyText}`;

  if (path.toLowerCase().includes('graphql') || body.includes('operationName') || body.includes('query')) return 'graphql';
  if (resourceType === 'document' || mime.includes('text/html')) return 'document';
  if (staticFileExtensions.has(extension)) return 'file';
  if (['script', 'stylesheet', 'image', 'font', 'media'].includes(resourceType) || mime.startsWith('image/') || mime.includes('font')) return 'asset';
  if (mime.includes('json') || ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || path.startsWith('/api/')) return 'api';
  return 'other';
}

function normalizeResourceType(resourceType = '', responseMimeType = '') {
  const normalized = String(resourceType || '').toLowerCase();
  const mime = String(responseMimeType || '').toLowerCase();

  if (normalized === 'xhr' || normalized === 'fetch' || normalized === 'xmlhttprequest') return 'xhr/fetch';
  if (normalized === 'stylesheet') return 'css';
  if (['document', 'script', 'image', 'font'].includes(normalized)) return normalized;
  if (mime.startsWith('image/')) return 'image';
  if (mime.includes('font')) return 'font';
  if (mime.includes('javascript') || mime.includes('ecmascript')) return 'script';
  if (mime.includes('css')) return 'css';
  if (mime.includes('html')) return 'document';
  return 'other';
}

function resourceTypeToFilterValue(resourceType) {
  return resourceType === 'xhr/fetch' ? 'xhr-fetch' : resourceType;
}

function decodeBody(content = '', encoding = '') {
  if (!content) return '';
  if (encoding === 'base64') {
    try {
      const binary = atob(content);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch (error) {
      return content;
    }
  }
  return content;
}

function buildRawRequest(model) {
  const url = safeUrl(model.url);
  const path = url ? `${url.pathname}${url.search}` : model.url;
  const lines = [`${model.method} ${path} HTTP/1.1`];
  model.request.headers.forEach((header) => lines.push(`${header.name}: ${header.value}`));
  lines.push('', model.request.body || '');
  return lines.join('\n');
}

function buildRawResponse(model) {
  const lines = [`HTTP/1.1 ${model.status || ''} ${model.statusText || ''}`.trim()];
  model.response.headers.forEach((header) => lines.push(`${header.name}: ${header.value}`));
  lines.push('', model.response.body || '');
  return lines.join('\n');
}

function exportSelectedRequest(format, triggerButton) {
  const selected = getSelectedRequest();
  if (!selected) return;

  const payload = buildExportPayload(selected, format);
  const blob = new Blob([payload.content], { type: payload.mimeType });
  const objectUrl = URL.createObjectURL(blob);

  setTemporaryButtonText(triggerButton, 'Preparing...');

  chrome.downloads.download({
    url: objectUrl,
    filename: buildExportFileName(selected, payload.extension),
    saveAs: true
  }, () => {
    const error = chrome.runtime.lastError;
    URL.revokeObjectURL(objectUrl);

    if (error) {
      console.warn('NetLens export failed:', error.message);
      setTemporaryButtonText(triggerButton, 'Export failed');
      return;
    }

    setTemporaryButtonText(triggerButton, 'Exported');
  });
}

function buildExportPayload(model, format) {
  const exportModel = buildExportModel(model);

  if (format === 'txt') {
    return {
      content: buildTxtExport(exportModel),
      extension: 'txt',
      mimeType: 'text/plain;charset=utf-8'
    };
  }

  return {
    content: JSON.stringify(exportModel, null, 2),
    extension: 'json',
    mimeType: 'application/json;charset=utf-8'
  };
}

function buildExportModel(model) {
  const requestBody = buildExportBody(model.request.body, model.request.mimeType);
  const responseBody = buildExportBody(model.response.body, model.response.mimeType);

  return {
    exportedAt: new Date().toISOString(),
    tool: EXPORT_TOOL_NAME,
    version: getExtensionVersion(),
    request: {
      method: model.method,
      url: redactUrlSensitiveParams(model.url),
      status: model.status,
      statusText: model.statusText,
      resourceType: model.resourceType,
      startedDateTime: model.startedAt.toISOString(),
      time: model.timeMs,
      headers: redactNameValueRows(model.request.headers),
      queryParams: redactNameValueRows(model.request.params),
      cookies: redactNameValueRows(model.request.cookies, { redactAllValues: true }),
      auth: {
        items: redactAuthItems(model.request.auth)
      },
      body: requestBody,
      raw: {
        text: redactInlineSensitiveText(model.request.raw)
      }
    },
    response: {
      status: model.status,
      statusText: model.statusText,
      headers: redactNameValueRows(model.response.headers),
      cookies: redactNameValueRows(model.response.cookies, { redactAllValues: true }),
      body: responseBody,
      raw: {
        text: redactInlineSensitiveText(model.response.raw)
      }
    }
  };
}

function buildExportBody(text, mimeType) {
  const parsedJson = parseJsonForExport(text, mimeType);
  const parsedForm = parseFormForExport(text, mimeType);

  if (parsedForm.ok) {
    return {
      mimeType: mimeType || '',
      text: serializeFormRows(parsedForm.rows),
      parsedJson: null,
      parsedForm: parsedForm.rows
    };
  }

  return {
    mimeType: mimeType || '',
    text: parsedJson.ok ? JSON.stringify(parsedJson.value, null, 2) : redactInlineSensitiveText(text || ''),
    parsedJson: parsedJson.ok ? parsedJson.value : null,
    parsedForm: null
  };
}

function parseJsonForExport(text, mimeType) {
  if (!text || !isProbablyJson(mimeType, text)) {
    return { ok: false, value: null };
  }

  try {
    return { ok: true, value: redactJsonValue(JSON.parse(text)) };
  } catch (error) {
    return { ok: false, value: null };
  }
}

function parseFormForExport(text, mimeType) {
  if (!text || !isProbablyFormUrlEncoded(mimeType, text)) {
    return { ok: false, rows: [] };
  }

  const rows = parseFormUrlEncoded(text).map((row) => ({
    name: row.name,
    value: redactFormValue(row.name, row.value)
  }));

  return { ok: rows.length > 0, rows };
}

function redactFormValue(name, value) {
  if (isSensitiveName(name)) return REDACTED_VALUE;

  if (isProbablyJson('', value)) {
    try {
      return JSON.stringify(redactJsonValue(JSON.parse(value)), null, 2);
    } catch (error) {
      // Use inline redaction below when the decoded value only looks like JSON.
    }
  }

  return redactInlineSensitiveText(value);
}

function serializeFormRows(rows) {
  const params = new URLSearchParams();
  rows.forEach((row) => params.append(row.name, row.value));
  return params.toString().replaceAll('%5BREDACTED%5D', REDACTED_VALUE);
}

function redactJsonValue(value, key = '') {
  if (isSensitiveName(key)) return REDACTED_VALUE;

  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValue(item));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redactJsonValue(childValue, childKey)
      ])
    );
  }

  if (typeof value === 'string' && hasSensitiveValue(value)) {
    return REDACTED_VALUE;
  }

  return value;
}

function redactNameValueRows(rows, options = {}) {
  return (rows ?? []).map((row) => {
    const name = row.name ?? row.key ?? '';
    const redacted = { ...row };

    if ('value' in redacted) {
      redacted.value = options.redactAllValues ? REDACTED_VALUE : redactValue(name, redacted.value);
    }

    return redacted;
  });
}

function redactAuthItems(items) {
  return (items ?? []).map((item) => ({
    ...item,
    value: REDACTED_VALUE
  }));
}

function buildTxtExport(exportModel) {
  const lines = [
    'NetLens Export',
    `Exported At: ${exportModel.exportedAt}`,
    `Method: ${exportModel.request.method}`,
    `URL: ${exportModel.request.url}`,
    `Status: ${formatStatus(exportModel.response.status, exportModel.response.statusText)}`,
    `Resource Type: ${exportModel.request.resourceType}`,
    `Time: ${exportModel.request.time} ms`,
    '',
    formatTxtSection('Request Headers', formatNameValueRows(exportModel.request.headers)),
    formatTxtSection('Request Query Params', formatNameValueRows(exportModel.request.queryParams)),
    formatTxtSection('Request Cookies', formatNameValueRows(exportModel.request.cookies)),
    formatTxtSection('Request Auth', formatAuthRows(exportModel.request.auth.items)),
    formatTxtSection('Request Body', formatBodyForTxt(exportModel.request.body)),
    formatTxtSection('Response Headers', formatNameValueRows(exportModel.response.headers)),
    formatTxtSection('Response Cookies', formatNameValueRows(exportModel.response.cookies)),
    formatTxtSection('Response Body', formatBodyForTxt(exportModel.response.body))
  ];

  return lines.join('\n');
}

function formatTxtSection(title, body) {
  return `== ${title} ==\n${body || 'No data available.'}\n`;
}

function formatNameValueRows(rows) {
  if (!rows || rows.length === 0) return 'No data available.';

  return rows.map((row) => {
    const name = row.name ?? row.key ?? '';
    const value = row.value ?? '';
    const extra = Object.entries(row)
      .filter(([key]) => !['name', 'key', 'value'].includes(key))
      .map(([key, itemValue]) => `${key}=${itemValue}`)
      .join(', ');
    return extra ? `${name}: ${value} (${extra})` : `${name}: ${value}`;
  }).join('\n');
}

function formatBodyForTxt(body) {
  if (!body) return 'No body available.';
  if (body.parsedForm) return formatNameValueRows(body.parsedForm);
  return body.text || 'No body available.';
}

function formatAuthRows(rows) {
  if (!rows || rows.length === 0) return 'No auth data found.';
  return rows.map((row) => `${row.source}: ${row.name}: ${row.value}`).join('\n');
}

function formatStatus(status, statusText) {
  if (!status) return 'No status';
  return statusText ? `${status} ${statusText}` : String(status);
}

function buildExportFileName(model, extension) {
  const url = safeUrl(model.url);
  const host = url?.host || 'unknown-host';
  const path = url?.pathname?.replace(/^\/+/, '').replace(/\/+/g, '_') || 'root';
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return sanitizeFileName(`netlens_${model.method}_${host}_${path}_${timestamp}.${extension}`);
}

function sanitizeFileName(fileName) {
  const cleaned = String(fileName)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/\s+/g, '-')
    .replace(/_+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '');

  const extensionMatch = cleaned.match(/\.([a-z0-9]+)$/i);
  const extension = extensionMatch ? extensionMatch[1] : 'txt';
  const base = extensionMatch ? cleaned.slice(0, -(extension.length + 1)) : cleaned;
  return `${base.slice(0, 140) || 'netlens_export'}.${extension}`;
}

function setTemporaryButtonText(button, text) {
  if (!button) return;
  const originalText = button.dataset.originalText || button.textContent;
  button.dataset.originalText = originalText;
  button.textContent = text;
  window.setTimeout(() => {
    button.textContent = originalText;
  }, 1200);
}

function getExtensionVersion() {
  try {
    return chrome.runtime.getManifest().version || FALLBACK_EXTENSION_VERSION;
  } catch (error) {
    return FALLBACK_EXTENSION_VERSION;
  }
}

function toCurl(model) {
  const parts = [`curl ${shellQuote(model.url)}`, `-X ${shellQuote(model.method)}`];
  model.request.headers.forEach((header) => {
    if (header.name.toLowerCase() === 'host') return;
    parts.push(`-H ${shellQuote(`${header.name}: ${header.value}`)}`);
  });
  if (model.request.body) {
    parts.push(`--data-raw ${shellQuote(model.request.body)}`);
  }
  return parts.join(' \\\n  ');
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function isProbablyJson(mimeType = '', body = '') {
  const trimmed = body.trim();
  return mimeType.includes('json') || (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

function isProbablyFormUrlEncoded(mimeType = '', body = '') {
  const normalized = String(mimeType || '').toLowerCase();
  if (normalized.includes('application/x-www-form-urlencoded')) return true;

  const trimmed = String(body || '').trim();
  if (!trimmed || !trimmed.includes('=')) return false;
  if (isProbablyJson('', trimmed) || isProbablyXml('', trimmed)) return false;

  try {
    const entries = parseFormUrlEncoded(trimmed);
    return entries.length > 0 && entries.some((entry) => entry.name.length > 0);
  } catch (error) {
    return false;
  }
}

function isProbablyXml(mimeType = '', body = '') {
  const trimmed = body.trim();
  return mimeType.includes('xml') || (trimmed.startsWith('<') && trimmed.endsWith('>'));
}

function hasBinaryCharacters(text) {
  return /[\u0000-\u0008\u000E-\u001F]/.test(text);
}

function formatJson(text) {
  return JSON.stringify(JSON.parse(text), null, 2);
}

function parseFormUrlEncoded(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return [];

  return Array.from(new URLSearchParams(trimmed).entries()).map(([name, value]) => ({
    name,
    value
  }));
}

function formatXml(text) {
  const compact = text.replace(/>\s+</g, '><').trim();
  const withBreaks = compact.replace(/></g, '>\n<');
  let pad = 0;
  return withBreaks.split('\n').map((line) => {
    const isClosing = /^<\//.test(line);
    const isSingle = /\/>$/.test(line) || /^<[^>]+>[^<]*<\/[^>]+>$/.test(line);
    if (isClosing) pad = Math.max(pad - 1, 0);
    const formatted = `${'  '.repeat(pad)}${line}`;
    if (!isClosing && !isSingle && /^<[^!?/][^>]*>$/.test(line)) pad += 1;
    return formatted;
  }).join('\n');
}

function toHex(text) {
  const bytes = new TextEncoder().encode(text);
  const lines = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const slice = bytes.slice(offset, offset + 16);
    const hex = Array.from(slice).map((byte) => byte.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const ascii = Array.from(slice).map((byte) => byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.').join('');
    lines.push(`${offset.toString(16).padStart(8, '0')}  ${hex}  ${ascii}`);
  }
  return lines.join('\n');
}

function renderJsonTree(value) {
  const root = document.createElement('ul');
  appendJsonTreeValue(root, value, 'root');
  return root;
}

function appendJsonTreeValue(parent, value, key) {
  const li = document.createElement('li');
  const keySpan = document.createElement('span');
  keySpan.className = 'key';
  keySpan.textContent = `${key}: `;
  li.append(keySpan);

  if (Array.isArray(value)) {
    li.append(createText('span', `Array(${value.length})`, 'type'));
    const child = document.createElement('ul');
    value.slice(0, 100).forEach((item, index) => appendJsonTreeValue(child, item, `[${index}]`));
    if (value.length > 100) child.append(createText('li', `...${value.length - 100} more items`, 'type'));
    li.append(child);
  } else if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    li.append(createText('span', `Object(${keys.length})`, 'type'));
    const child = document.createElement('ul');
    keys.slice(0, 100).forEach((childKey) => appendJsonTreeValue(child, value[childKey], childKey));
    if (keys.length > 100) child.append(createText('li', `...${keys.length - 100} more keys`, 'type'));
    li.append(child);
  } else {
    const valueSpan = document.createElement('span');
    valueSpan.className = typeof value;
    valueSpan.textContent = JSON.stringify(value);
    li.append(valueSpan);
  }

  parent.append(li);
}

function createPill(text, className) {
  return createText('span', text, className);
}

function createUrlCell(request) {
  const wrapper = document.createElement('span');
  wrapper.className = 'url-cell';
  wrapper.title = request.url;
  const strong = document.createElement('strong');
  const small = document.createElement('small');
  strong.textContent = request.path || request.url;
  small.textContent = request.host;
  wrapper.append(strong, small);
  return wrapper;
}

function createText(tagName, text, className) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function createCodeBlock(text) {
  const pre = document.createElement('pre');
  pre.className = 'code-block';
  pre.textContent = text;
  return pre;
}

function createHighlightedCodeBlock(text, language) {
  const pre = document.createElement('pre');
  pre.className = `code-block code-highlight language-${language}`;
  pre.innerHTML = language === 'json'
    ? highlightJson(text)
    : highlightJavaScript(text);
  return pre;
}

function highlightJson(code) {
  const tokenPattern = /"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\btrue\b|\bfalse\b|\bnull\b/g;

  return highlightByPattern(code, tokenPattern, (token, offset, source) => {
    if (token.startsWith('"') && /^\s*:/.test(source.slice(offset + token.length))) return 'token-json-key';
    if (token.startsWith('"')) return 'token-string';
    if (token === 'true' || token === 'false') return 'token-boolean';
    if (token === 'null') return 'token-null';
    return 'token-number';
  });
}

function highlightJavaScript(code) {
  const keywordPattern = /\b(?:async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|finally|for|from|function|get|if|import|in|instanceof|let|new|of|return|set|static|super|switch|this|throw|try|typeof|var|void|while|yield)\b/;
  const literalPattern = /\b(?:false|null|true|undefined)\b/;
  const tokenPattern = /\/\*[\s\S]*?\*\/|\/\/[^\n\r]*|`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\b(?:async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|finally|for|from|function|get|if|import|in|instanceof|let|new|of|return|set|static|super|switch|this|throw|try|typeof|var|void|while|yield|false|null|true|undefined)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;

  return highlightByPattern(code, tokenPattern, (token) => {
    if (token.startsWith('//') || token.startsWith('/*')) return 'token-comment';
    if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) return 'token-string';
    if (keywordPattern.test(token)) return 'token-keyword';
    if (literalPattern.test(token)) return 'token-literal';
    return 'token-number';
  });
}

function highlightByPattern(code, pattern, classNameForToken) {
  const source = String(code ?? '');
  let html = '';
  let lastIndex = 0;

  source.replace(pattern, (token, ...args) => {
    const offset = args[args.length - 2];
    html += escapeHtml(source.slice(lastIndex, offset));
    html += `<span class="${classNameForToken(token, offset, source)}">${escapeHtml(token)}</span>`;
    lastIndex = offset + token.length;
    return token;
  });

  return html + escapeHtml(source.slice(lastIndex));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function createEmptyBlock(text) {
  const div = document.createElement('div');
  div.className = 'empty-block';
  div.textContent = text;
  return div;
}

function createWarningBlock(text) {
  const div = document.createElement('div');
  div.className = 'warning-block';
  div.textContent = text;
  return div;
}

function statusClass(status) {
  if (!status) return 'neutral';
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 300 && status < 400) return 'redirect';
  if (status >= 400) return 'error';
  return 'neutral';
}

function methodClass(method) {
  return `method-${String(method || '').toLowerCase()}`;
}

function resourceTypeClass(resourceType) {
  return `resource-${resourceTypeToFilterValue(resourceType || 'other')}`;
}

function maskIfSensitive(name, value) {
  return redactValue(name, value);
}

function maskSensitive(value) {
  return REDACTED_VALUE;
}

function redactValue(name, value) {
  if (isSensitiveName(name) || hasSensitiveValue(value)) {
    return REDACTED_VALUE;
  }

  return value ?? '';
}

function isSensitiveName(name) {
  const normalized = String(name ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return sensitiveNameFragments.some((fragment) => normalized === fragment || normalized.includes(fragment));
}

function hasSensitiveValue(value) {
  return /\bbearer\s+[^\s,;]+/i.test(String(value ?? ''));
}

function redactUrlSensitiveParams(urlValue) {
  const url = safeUrl(urlValue);

  if (!url) {
    return redactInlineSensitiveText(urlValue);
  }

  url.searchParams.forEach((value, key) => {
    if (isSensitiveName(key) || hasSensitiveValue(value)) {
      url.searchParams.set(key, REDACTED_VALUE);
    }
  });

  if (url.username) url.username = REDACTED_VALUE;
  if (url.password) url.password = REDACTED_VALUE;

  return url.toString().replaceAll('%5BREDACTED%5D', REDACTED_VALUE);
}

function redactInlineSensitiveText(text) {
  return String(text ?? '')
    .replace(/^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|token):\s*.*$/gim, '$1: [REDACTED]')
    .replace(/\b(access_token|refresh_token|id_token|token|api_key|apikey|client_secret|password|passwd|secret|sensitive_string_value)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/(["']?(?:access_token|refresh_token|id_token|token|api_key|apikey|client_secret|password|passwd|secret|sensitive_string_value)["']?\s*:\s*)["'][^"']*["']/gi, '$1"[REDACTED]"')
    .replace(/\bbearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]');
}
