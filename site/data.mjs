const requiredFiles = ["overview", "funds", "research", "status"];
const supplementFiles = { marketContext: "workbench-context.json.gz", tableContext: "table-context.json.gz" };
const queryRetryUntil = new Map();

function webUrl(value, base) {
  if (typeof value !== "string" || !value.trim()) throw new Error("数据地址为空");
  const url = new URL(value, base);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("数据地址须通过 HTTP 或 HTTPS 访问");
  }
  return url;
}

function resourceUrl(manifestUrl, path) {
  const url = webUrl(path, manifestUrl);
  if (url.origin !== manifestUrl.origin) throw new Error("版本文件须与版本清单同源");
  return url;
}

async function json(url, { cache = "default", signal } = {}) {
  const response = await fetch(url, { cache, signal, credentials: "omit" });
  if (!response.ok) {
    const error = new Error(`数据请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    const retryAfter = response.headers.get("Retry-After");
    if (retryAfter !== null) {
      const retryAt = /^\d+$/.test(retryAfter) ? Date.now() + Number(retryAfter) * 1000 : Date.parse(retryAfter);
      if (Number.isFinite(retryAt)) error.retryAt = retryAt;
    }
    throw error;
  }
  try {
    if (new URL(url).pathname.endsWith(".json.gz")) {
      const bytes = await response.arrayBuffer();
      const magic = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
      if (magic[0] === 0x1f && magic[1] === 0x8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        return await new Response(stream).json();
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    return await response.json();
  } catch {
    throw new Error("数据响应无法解析为 JSON");
  }
}

function validateManifest(manifest) {
  if (manifest?.schemaVersion !== 1 || typeof manifest.releaseId !== "string" || !manifest.releaseId
    || (manifest.modules != null && !Array.isArray(manifest.modules))) {
    throw new Error("数据版本的结构与当前网页不兼容");
  }
}

function validateSnapshot({ manifest, overview, research, status }) {
  if (!overview?.summary || !Array.isArray(overview.categories)
    || !Array.isArray(research?.items) || !Array.isArray(status?.sources) || !Array.isArray(status?.checks)
    || [overview.categories, research.items, status.sources, status.checks, manifest.modules ?? []].some(rows => rows.some(row => !row || typeof row !== "object"))) {
    throw new Error("版本缺少市场统计、研究模块或校验记录");
  }
}

function validateFunds(rows) {
  if (!Array.isArray(rows) || rows.some(row => typeof row?.code !== "string" || !row.code)) throw new Error("基金样本格式异常");
}

function supplementalPaths(manifest, config) {
  if (!Object.hasOwn(manifest, "supplements")) return { ...config, pinned: false };
  if (!/^[0-9A-Za-z][0-9A-Za-z-]{2,79}$/.test(manifest.releaseId) || !manifest.supplements) {
    throw new Error("分类与指标补充文件未绑定有效的活动版本");
  }
  const paths = { pinned: true };
  for (const [key, name] of Object.entries(supplementFiles)) {
    const expected = `./releases/${manifest.releaseId}/${name}`;
    if (manifest.supplements[key] !== expected) throw new Error("分类与指标补充文件路径和活动版本不一致");
    paths[key] = expected;
  }
  return paths;
}

async function loadSupplement(manifestUrl, path, signal, validate, pinned = false) {
  if (!path) return null;
  try {
    const context = await json(resourceUrl(manifestUrl, path), { cache: pinned ? "default" : "no-cache", signal });
    if (!validate(context)) throw new Error("分类与指标补充文件内容和活动版本不一致");
    return context;
  } catch (error) {
    if (pinned || signal?.aborted) throw error;
    return null;
  }
}

async function requestQuery(apiUrl, endpoint, parameters, signal) {
  const url = new URL(endpoint, apiUrl);
  const retryKey = url.href;
  const retryAt = queryRetryUntil.get(retryKey);
  if (retryAt > Date.now()) {
    const error = new Error("查询频率已达上限");
    error.status = 429;
    error.retryAt = retryAt;
    throw error;
  }
  for (const [key, value] of Object.entries(parameters)) {
    if (value !== "" && value != null) url.searchParams.set(key, value);
  }
  try {
    return await json(url, { cache: "no-store", signal });
  } catch (error) {
    if (error.status === 429 && error.retryAt > Date.now()) queryRetryUntil.set(retryKey, error.retryAt);
    throw error;
  }
}

export async function loadSnapshot(signal, { includeTable = true, includeMarketExtensions = false } = {}) {
  if (location.protocol === "file:") throw new Error("请通过本地预览服务或站点地址打开页面");
  const config = await json(new URL("data-config.json", import.meta.url), { cache: "no-store", signal });
  if (config.mode === "query") {
    const apiUrl = webUrl(config.apiUrl, import.meta.url);
    apiUrl.pathname = `${apiUrl.pathname.replace(/\/+$/, "")}/`;
    const { manifest, overview, research, status } = await requestQuery(apiUrl, "bootstrap", {}, signal);
    validateManifest(manifest);
    if (manifest.mode !== "query") throw new Error("数据版本与线上查询模式不匹配");
    validateSnapshot({ manifest, overview, research, status });
    return { manifest, apiUrl, overview, research, status };
  }

  const manifestUrl = webUrl(config.manifestUrl, import.meta.url);
  const manifest = await json(manifestUrl, { cache: "no-store", signal });
  validateManifest(manifest);
  if (!manifest.files) throw new Error("数据版本缺少文件地址");
  const supplements = supplementalPaths(manifest, config);
  const belongsToVersion = data => data?.schemaVersion === 1 && data.releaseId === manifest.releaseId;
  const fixedSamplePath = `./releases/${manifest.releaseId}/convertible-fixed-sample.json`;
  const fixedSampleEnabled = includeMarketExtensions && supplements.pinned
    && manifest.convertibleFixedSample?.path === fixedSamplePath;
  const files = await Promise.all([...requiredFiles.map(async key => {
    const file = await json(resourceUrl(manifestUrl, manifest.files[key]), { signal });
    return [key, file];
  }), loadSupplement(manifestUrl, supplements.marketContext, signal,
    file => file?.groups && file?.disclosures && (!supplements.pinned || belongsToVersion(file)), supplements.pinned).then(file => ["marketContext", file]),
  loadSupplement(manifestUrl, includeTable ? supplements.tableContext : null, signal,
    file => belongsToVersion(file) && file.metricsByCode, supplements.pinned).then(file => ["tableContext", file]),
  loadSupplement(manifestUrl, fixedSampleEnabled ? fixedSamplePath : null, signal,
    file => belongsToVersion(file) && file.periods && typeof file.periods === "object").then(file => ["convertibleSample", file])]);
  const { overview, funds, research, status, marketContext, tableContext, convertibleSample } = Object.fromEntries(files);
  const convertiblePeriods = marketContext?.groups?.convertible?.periods;
  if (convertiblePeriods && convertibleSample) {
    for (const [key, period] of Object.entries(convertiblePeriods)) {
      const source = convertibleSample.periods[key];
      if (source && source.start === period.start && source.end === period.end && Object.hasOwn(source, "fixedSample")) {
        period.fixedSample = source.fixedSample;
      }
    }
  }
  validateSnapshot({ manifest, overview, research, status });
  validateFunds(funds?.rows);
  return { manifest, manifestUrl, overview, funds, research, status, marketContext, tableContext, profileCache: new Map() };
}

export async function loadActiveEquityAsOf(snapshot, cutoff, signal) {
  const { manifest, manifestUrl } = snapshot;
  if (!manifestUrl || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)
    || !/^[0-9A-Za-z][0-9A-Za-z-]{2,79}$/.test(manifest.releaseId)) return null;
  const path = `./releases/${manifest.releaseId}/active-equity-asof-${cutoff}.json.gz`;
  if (manifest.activeEquityAsOf?.[cutoff]?.path !== path) return null;
  return loadSupplement(manifestUrl, path, signal, data => data?.schemaVersion === 1
    && data.releaseId === manifest.releaseId && data.asOf === cutoff && data.rows
    && !Array.isArray(data.rows) && typeof data.rows === "object", true);
}

export async function queryFunds(snapshot, parameters, signal) {
  const { releaseId } = snapshot.manifest;
  const data = await requestQuery(snapshot.apiUrl, "funds", { ...parameters, version: releaseId }, signal);
  validateFunds(data?.rows);
  if (data.releaseId !== releaseId) {
    const error = new Error("基金查询结果来自其他数据版本");
    error.status = 409;
    throw error;
  }
  if (!parameters.code && (!Array.isArray(data.categories) || !Number.isSafeInteger(data.total) || data.total < 0
    || !Number.isSafeInteger(data.poolTotal) || data.poolTotal < data.total || !Number.isSafeInteger(data.page) || data.page < 1
    || (parameters.page != null && data.page !== parameters.page) || data.limit !== 25
    || data.rows.length > data.limit)) throw new Error("基金查询结果的页码或范围有误");
  if (parameters.code && (data.rows.length > 1 || data.rows.some(row => row.code !== parameters.code))) throw new Error("基金查询结果与所选代码不匹配");
  return data;
}

export async function queryResearch(snapshot, id, page, signal = AbortSignal.timeout(20000)) {
  const data = await requestQuery(snapshot.apiUrl, "research", { id, page, limit: 25, version: snapshot.manifest.releaseId }, signal);
  if (!Array.isArray(data?.columns) || !data.columns.length || !Array.isArray(data.rows) || data.rows.length > 25
    || data.limit !== 25 || data.page !== page
    || !Number.isSafeInteger(data.total) || data.total < 0) throw new Error("专题查询结果格式有误");
  return data;
}

export async function loadProfile(snapshot, path, code) {
  if (snapshot.apiUrl) {
    const profile = await requestQuery(snapshot.apiUrl, "profile", { code, version: snapshot.manifest.releaseId }, AbortSignal.timeout(20000));
    if (!profile || profile.code !== code || !Array.isArray(profile.nav)) throw new Error("基金画像与所选份额不匹配");
    return profile;
  }
  const url = resourceUrl(snapshot.manifestUrl, path);
  const hashCode = decodeURIComponent(url.hash.slice(1));
  url.hash = "";
  const cache = snapshot.profileCache;
  if (!cache.has(url.href)) {
    const request = json(url, { signal: AbortSignal.timeout(20000) }).catch(error => {
      cache.delete(url.href);
      throw error;
    });
    cache.set(url.href, request);
  }
  const file = await cache.get(url.href);
  const profile = hashCode ? file?.profiles?.[hashCode] : file;
  if (!profile || profile.code !== code || !Array.isArray(profile.nav)) throw new Error("基金画像与所选份额不匹配");
  return profile;
}

export function loadModule(snapshot, path) {
  return json(resourceUrl(snapshot.manifestUrl, path), { signal: AbortSignal.timeout(20000) });
}
