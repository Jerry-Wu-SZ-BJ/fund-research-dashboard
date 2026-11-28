import { loadModule, loadProfile, loadSnapshot, queryFunds, queryResearch } from "./data.mjs";
import { mountNavChart } from "./chart.mjs";

const byId = id => document.getElementById(id);
const countFormat = new Intl.NumberFormat("zh-CN");
const decimalFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTimeFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const names = new Intl.Collator("zh-Hans", { numeric: true });
const emptyValue = "—";
const periods = { "1m": ["近一月", "ret1m"], "3m": ["近三月", "ret3m"], "1y": ["近一年", "ret1y"] };
const sortKeys = ["name", "category", "return", "volatility", "drawdown", "assets", "navDate"];
const modeNames = { local: "本地研究快照", demo: "链路演示", approved: "已批准发布", query: "线上查询" };
const coreModules = {
  overview: "市场总览", funds: "基金筛选", profile: "基金画像", profiles: "基金画像", research: "专题研究", status: "数据更新",
};
const moduleStates = {
  ready: ["可用", "ok"], available: ["可用", "ok"], published: ["已发布", "ok"], ok: ["通过", "ok"], pass: ["通过", "ok"], passed: ["通过", "ok"],
  active: ["可用", "ok"], complete: ["完整", "ok"], partial: ["部分覆盖", "warning"], stale: ["待刷新", "warning"], warning: ["需关注", "warning"],
  pending: ["待接入", "muted"], planned: ["待接入", "muted"], unavailable: ["缺少数据", "warning"], missing: ["缺少数据", "warning"],
  blocked: ["待核验", "warning"], not_run: ["未运行", "muted"], skipped: ["未运行", "muted"], failed: ["失败", "warning"], error: ["异常", "warning"],
  demo: ["演示", "warning"], local: ["本地", "muted"], unchanged: ["无增量", "muted"], not_applicable: ["不适用", "muted"],
  snapshot: ["快照", "muted"], info: ["信息", "muted"],
};

let snapshot = null;
let catalog = makeCatalog([]);
let categoryBasis = "products";
let showAllCategories = false;
let refreshController;
let sampleController;
let sampleDelay;
let sampleQueryCategories;
let profileSequence = 0;
let clearChart = () => {};
const selectedFunds = new Map();
const comparisonLimit = 3;

function node(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined && content !== null) element.textContent = String(content);
  return element;
}

function integer(value) {
  return Number.isFinite(value) ? countFormat.format(value) : emptyValue;
}

function percent(value) {
  return Number.isFinite(value) ? percentFormat.format(value) : emptyValue;
}

function assets(value) {
  return Number.isFinite(value) ? decimalFormat.format(value / 1e8) : emptyValue;
}

function dateTime(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? `${dateTimeFormat.format(timestamp)}（北京时间）` : emptyValue;
}

function badge(status) {
  const [label, tone] = Object.hasOwn(moduleStates, status) ? moduleStates[status] : [status || "待核验", "muted"];
  const item = node("span", "badge", label);
  item.dataset.tone = tone;
  return item;
}

function definitionList(target, entries) {
  target.replaceChildren(...entries.map(([label, value]) => {
    const pair = node("div");
    pair.append(node("dt", null, label), node("dd", null, value || emptyValue));
    return pair;
  }));
}

function metricCard(label, value, note, isDate = false) {
  const card = node("div", "metric-card");
  card.append(node("span", null, label), node("strong", isDate ? "metric-date" : null, value));
  if (note) card.append(node("small", null, note));
  return card;
}

function notice(message) {
  const banner = byId("data-notice");
  banner.hidden = !message;
  banner.textContent = message;
}

function setHeaderStatus(label, state) {
  const status = byId("top-status");
  status.dataset.state = state;
  const dot = node("span");
  dot.setAttribute("aria-hidden", "true");
  status.replaceChildren(dot, document.createTextNode(label));
}

function requestError(error) {
  if (error.status === 400) return "查询条件超出支持范围，请检查搜索词、基金代码或页码。";
  if (error.status === 403) return "查询服务拒绝了本次访问，请检查访问授权或站点配置。";
  if (error.status === 404) return "当前版本没有对应明细。";
  if (error.status === 409) return "查询数据版本已切换，请在数据更新中重新检查版本。";
  if (error.status === 429) {
    const seconds = Math.ceil((error.retryAt - Date.now()) / 1000);
    return seconds > 0 ? `查询频率已达上限，请在 ${integer(seconds)} 秒后重试。` : "查询频率已达上限，请稍后重试。";
  }
  if (["AbortError", "TimeoutError"].includes(error.name)) return "数据请求超时，请稍后重试。";
  return `${error.message}。`;
}

function renderOverview() {
  const { manifest, overview } = snapshot;
  const { summary } = overview;
  const reportsDate = summary.assetsReportDate ? `资产净值报告期 ${summary.assetsReportDate}` : "净值日期按份额列示";
  byId("overview-date").textContent = summary.navDate ? `个别份额最晚净值日 ${summary.navDate}` : "本版暂未提供净值日期";
  const hasMarketDate = Object.hasOwn(summary, "marketNavDate");
  byId("market-metrics").replaceChildren(
    metricCard("基金产品", integer(summary.products), "按产品分组"),
    metricCard("基金份额", integer(summary.shares), "按份额代码统计"),
    metricCard("有净值记录的份额", integer(summary.navShares), Number.isFinite(summary.shares) && summary.shares > 0 && Number.isFinite(summary.navShares)
      ? `占已收录份额 ${percent(summary.navShares / summary.shares)}` : "依当前快照覆盖"),
    hasMarketDate
      ? metricCard("市场净值覆盖日", summary.marketNavDate || emptyValue, "至少 90% 存续份额的末日达到该日", true)
      : metricCard("净值最新覆盖", summary.navDate || emptyValue, reportsDate, true),
  );
  const entries = [
    ["快照版本", manifest.releaseId], ["生成时间", dateTime(manifest.generatedAt)],
    ["快照范围", typeof manifest.scope === "string" ? manifest.scope : emptyValue],
  ];
  if (Number.isFinite(summary.latestNavShares)) entries.push(["最晚净值日份额数", integer(summary.latestNavShares)]);
  if (Number.isFinite(summary.classifiedShares)) entries.push(["有分类的基金份额", integer(summary.classifiedShares)]);
  if (Number.isFinite(summary.assetsCny)) entries.push(["已覆盖资产净值", `${assets(summary.assetsCny)} 亿元`]);
  definitionList(byId("snapshot-details"), entries);
  byId("snapshot-subtitle").textContent = modeNames[manifest.mode] || "数据快照";
  byId("sidebar-version").textContent = manifest.releaseId;
  setHeaderStatus(modeNames[manifest.mode] || "已加载快照", manifest.mode || "ready");
  if (manifest.mode === "demo") notice("当前为发布链路演示快照。数据与指标仅供核验网页功能。");
  else if (manifest.mode === "local") notice("当前读取本地研究快照。净值日期随份额更新覆盖而异。");
  else notice("");
  renderCategories();
}

function setSegments(container, selected) {
  for (const button of container.querySelectorAll("[data-basis]")) button.setAttribute("aria-pressed", String(button.dataset.basis === selected));
}

function renderCategories() {
  setSegments(byId("category-view"), categoryBasis);
  const chart = byId("category-chart");
  const categories = [...(snapshot?.overview.categories ?? [])]
    .filter(row => row.name && Number.isFinite(row[categoryBasis]))
    .sort((a, b) => b[categoryBasis] - a[categoryBasis] || names.compare(a.name, b.name));
  if (!categories.length) {
    chart.replaceChildren(node("p", "empty", "本版暂无基金分类统计。"));
    return;
  }
  const max = Math.max(1, categories[0][categoryBasis]);
  const visible = showAllCategories ? categories : categories.slice(0, 6);
  const rows = visible.map(category => {
    const button = node("button", "category-row");
    button.type = "button";
    const bar = node("span", "bar-track");
    bar.setAttribute("aria-hidden", "true");
    const fill = node("span", "bar-fill");
    fill.style.width = `${Math.max(0, category[categoryBasis]) / max * 100}%`;
    bar.append(fill);
    button.append(node("span", null, category.name), bar, node("span", "category-number", integer(category[categoryBasis])));
    button.addEventListener("click", () => {
      Object.assign(filters, { category: category.name, basis: categoryBasis, pool: "current", query: "", page: 1 });
      syncFilters();
      renderSamples();
      window.location.hash = "samples";
      byId("fund-search").focus({ preventScroll: true });
    });
    return button;
  });
  if (categories.length > 6) {
    const toggle = node("button", "category-more", showAllCategories ? "收起分类" : `查看全部 ${integer(categories.length)} 个分类`);
    toggle.id = "category-more";
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", String(showAllCategories));
    toggle.addEventListener("click", () => {
      showAllCategories = !showAllCategories;
      renderCategories();
      byId("category-more").focus({ preventScroll: true });
    });
    rows.push(toggle);
  }
  chart.replaceChildren(...rows);
}

function searchText(row) {
  return [row.code, row.name, row.product, row.company].filter(Boolean).join(" ").toLocaleLowerCase("zh-CN");
}

function indexPool(rows) {
  const grouped = new Map();
  const shares = rows.map(data => ({ data, search: searchText(data) }));
  for (const { data, search } of shares) {
    const key = data.product || data.code;
    if (!grouped.has(key)) grouped.set(key, { candidates: [], searches: new Set() });
    const product = grouped.get(key);
    product.candidates.push(data);
    product.searches.add(search);
  }
  const products = Array.from(grouped.values(), ({ candidates, searches }) => {
    candidates.sort((a, b) => Number(b.isPrimary === true) - Number(a.isPrimary === true) || names.compare(a.code, b.code));
    return { data: candidates[0], search: [...searches].join(" ") };
  });
  return { products, shares };
}

function makeCatalog(rows) {
  return {
    current: indexPool(rows.filter(row => row.active !== false)), all: indexPool(rows),
    codes: new Map(rows.map(row => [row.code, row])),
  };
}

function initialFilters() {
  const parameters = new URLSearchParams(location.search);
  const period = parameters.get("period");
  const sort = parameters.get("sort");
  const size = Number(parameters.get("perPage"));
  const page = Number(parameters.get("p"));
  return {
    basis: parameters.get("basis") === "shares" ? "shares" : "products",
    pool: parameters.get("pool") === "all" ? "all" : "current",
    category: parameters.get("category") || "", query: parameters.get("q") || "",
    period: Object.hasOwn(periods, period) ? period : "1y", sort: sortKeys.includes(sort) ? sort : "return",
    direction: parameters.get("dir") === "asc" ? "asc" : "desc",
    size: [25, 50, 100].includes(size) ? size : 25, page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

const filters = initialFilters();

function setOptions(select, options) {
  select.replaceChildren(...options.map(([value, label]) => {
    const option = node("option", null, label);
    option.value = value;
    return option;
  }));
}

function syncFilters() {
  setSegments(byId("sample-view"), filters.basis);
  const online = Boolean(snapshot?.apiUrl);
  const available = online ? sampleQueryCategories ?? snapshot.overview.categories.map(item => item.name)
    : catalog[filters.pool][filters.basis].map(({ data }) => data.category);
  const categories = [...new Set(available.filter(value => typeof value === "string" && value))].sort(names.compare);
  const selected = filters.category;
  if (selected && !categories.includes(selected)) categories.push(selected);
  setOptions(byId("fund-category"), [["", "全部分类"], ...categories.map(category => [category, category])]);
  setOptions(byId("fund-period"), Object.entries(periods).map(([key, [label]]) => [key, label]));
  byId("fund-category").value = selected;
  byId("fund-pool").value = filters.pool;
  byId("fund-period").value = filters.period;
  byId("sample-filters").toggleAttribute("data-query", online);
  byId("fund-page-size-field").hidden = online;
  if (online) filters.size = 25;
  byId("fund-page-size").value = filters.size;
  const search = byId("fund-search");
  if (online) search.maxLength = 64;
  else search.removeAttribute("maxlength");
  search.value = filters.query;
}

function saveFilters() {
  const url = new URL(location.href);
  const fields = {
    basis: filters.basis === "shares" ? "shares" : "", pool: filters.pool === "all" ? "all" : "", category: filters.category, q: filters.query,
    period: filters.period !== "1y" ? filters.period : "", sort: filters.sort !== "return" ? filters.sort : "",
    dir: filters.direction === "asc" ? "asc" : "", perPage: filters.size !== 25 ? filters.size : "", p: filters.page !== 1 ? filters.page : "",
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(null, "", url);
}

function compareRows(a, b) {
  const key = { return: periods[filters.period][1], volatility: "vol1y", drawdown: "mdd1y", assets: "assetsCny" }[filters.sort] || filters.sort;
  const x = a.data[key];
  const y = b.data[key];
  const missing = value => value === null || value === undefined || value === "";
  if (missing(x) !== missing(y)) return missing(x) ? 1 : -1;
  const difference = typeof x === "number" && typeof y === "number" ? x - y : names.compare(x ?? "", y ?? "");
  return difference * (filters.direction === "asc" ? 1 : -1) || names.compare(a.data.code, b.data.code);
}

function dataCell(content, className) {
  return node("td", className, content ?? emptyValue);
}

function spanCell(content, length) {
  const line = node("tr");
  const cell = dataCell(content, "empty");
  cell.colSpan = length;
  line.append(cell);
  return line;
}

function signedClass(value) {
  return value > 0 ? "value-positive" : value < 0 ? "value-negative" : "";
}

function rowElement({ data }) {
  const line = node("tr");
  const name = node("td", "fund-cell");
  const button = node("button", null, data.name || data.code);
  button.type = "button";
  button.dataset.code = data.code;
  name.append(button, node("small", "fund-code", data.code));
  const periodReturn = data[periods[filters.period][1]];
  const date = dataCell(data.navDate || emptyValue, "date-cell");
  if (data.navDate && data.navFresh === false) date.title = "该份额净值日期早于本版最新覆盖日";
  const toggle = node("input", "comparison-check");
  toggle.type = "checkbox";
  toggle.dataset.compareCode = data.code;
  toggle.setAttribute("aria-label", `对比 ${data.name || data.code} ${data.code}`);
  const compare = node("td");
  compare.append(toggle);
  line.append(name, dataCell(data.category || "未分类"), dataCell(percent(periodReturn), `numeric ${signedClass(periodReturn)}`),
    dataCell(percent(data.vol1y), "numeric"), dataCell(percent(data.mdd1y), "numeric"), dataCell(assets(data.assetsCny), "numeric"), date, compare);
  return line;
}

function renderComparisonTray() {
  const selected = [...selectedFunds.values()];
  const count = selected.length;
  byId("comparison-tray").hidden = count === 0;
  byId("comparison-count").textContent = `已选 ${count} / ${comparisonLimit} 个份额`;
  byId("comparison-open").disabled = count < 2;
  byId("comparison-list").replaceChildren(...selected.map(({ code, name }) => {
    const button = node("button", null, `${code} ×`);
    button.type = "button";
    button.dataset.removeCode = code;
    button.setAttribute("aria-label", `取消对比 ${name || code} ${code}`);
    return button;
  }));
  for (const input of byId("sample-rows").querySelectorAll("[data-compare-code]")) {
    input.checked = selectedFunds.has(input.dataset.compareCode);
    input.disabled = !input.checked && count >= comparisonLimit;
  }
}

function openComparison() {
  const funds = [...selectedFunds.values()];
  if (funds.length < 2) return;
  const measures = [
    ["基金分类", row => row.category || "未分类"], ["净值日期", row => row.navDate || emptyValue],
    ["近一月收益", row => percent(row.ret1m)], ["近三月收益", row => percent(row.ret3m)], ["近一年收益", row => percent(row.ret1y)],
    ["近一年年化波动", row => percent(row.vol1y)], ["近一年最大回撤", row => percent(row.mdd1y)],
    ["产品净资产（亿元）", row => assets(row.assetsCny)], ["净资产报告期", row => row.assetsReportDate || emptyValue],
  ];
  const columns = [{ key: "measure", label: "对比指标" }, ...funds.map(row => ({ key: row.code, label: `${row.name || row.code} ${row.code}` }))];
  const rows = measures.map(([measure, format]) => ({ measure, ...Object.fromEntries(funds.map(row => [row.code, format(row)])) }));
  const table = researchTable("基金对比", columns, rows);
  table.querySelector("table").classList.add("comparison-table");
  byId("comparison-body").replaceChildren(table);
  byId("comparison-dialog").showModal();
}

function renderSamples(debounce = false) {
  if (!snapshot) return;
  if (snapshot.apiUrl) {
    requestSamplePage(debounce);
    return;
  }
  const pool = catalog[filters.pool][filters.basis];
  const key = filters.query.trim().toLocaleLowerCase("zh-CN");
  const available = pool.filter(({ data, search }) => (!filters.category || data.category === filters.category) && (!key || search.includes(key)));
  available.sort(compareRows);
  const pages = Math.max(1, Math.ceil(available.length / filters.size));
  filters.page = Math.min(filters.page, pages);
  const first = (filters.page - 1) * filters.size;
  const visible = available.slice(first, first + filters.size);
  displaySamplePage(visible, available.length, pool.length, filters.page, filters.size);
}

function displaySamplePage(visible, total, poolTotal, page, size) {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = (page - 1) * size;
  filters.page = page;
  byId("sample-rows").replaceChildren(...(visible.length ? visible.map(rowElement) : [spanCell("没有符合条件的基金，调整筛选后再试。", 8)]));
  renderComparisonTray();
  const unit = filters.basis === "products" ? "个产品" : "个份额";
  byId("sample-count").textContent = `符合条件 ${integer(total)} ${unit}，当前样本池 ${integer(poolTotal)} ${unit}。`;
  const preferred = filters.basis === "products" ? "产品业绩使用主份额，无主份额时按代码选取。" : "每行对应一个份额，净资产按所属产品列示。";
  const report = snapshot.overview.summary.assetsReportDate;
  byId("sample-basis").textContent = report ? `${preferred}资产净值报告期 ${report}。` : preferred;
  byId("visible-range").textContent = visible.length ? `显示 ${integer(first + 1)}–${integer(first + visible.length)} 条` : "显示 0 条";
  byId("page-status").textContent = `第 ${page} / ${pages} 页`;
  byId("prev-page").disabled = page <= 1;
  byId("next-page").disabled = page >= pages;
  setSortHeaders();
  saveFilters();
}

function setSortHeaders() {
  for (const column of byId("sample-table").querySelectorAll("th[data-column]")) {
    if (column.dataset.column === filters.sort) column.setAttribute("aria-sort", filters.direction === "asc" ? "ascending" : "descending");
    else column.removeAttribute("aria-sort");
  }
  byId("sample-table").querySelector('[data-sort="return"]').textContent = `${periods[filters.period][0]}收益`;
}

function cancelSampleRequest() {
  clearTimeout(sampleDelay);
  sampleController?.abort();
}

function requestSamplePage(debounce) {
  cancelSampleRequest();
  const source = snapshot;
  const controller = new AbortController();
  sampleController = controller;
  const parameters = {
    q: filters.query.trim(), category: filters.category, pool: filters.pool, view: filters.basis === "shares" ? "share" : "product",
    period: periods[filters.period][1], sort: filters.sort, dir: filters.direction, page: Math.min(filters.page, 2500), limit: 25,
  };
  byId("sample-query-error").hidden = true;
  byId("sample-table").setAttribute("aria-busy", "true");
  byId("sample-count").textContent = "正在查询基金样本。";
  byId("visible-range").textContent = "";
  byId("page-status").textContent = "";
  byId("prev-page").disabled = true;
  byId("next-page").disabled = true;
  byId("sample-rows").replaceChildren(spanCell("稍候，正在读取结果。", 8));
  catalog.codes.clear();
  renderComparisonTray();
  setSortHeaders();
  saveFilters();

  async function run() {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    try {
      const data = await queryFunds(source, parameters, signal);
      if (controller.signal.aborted || source !== snapshot) return;
      const lastPage = Math.max(1, Math.ceil(data.total / data.limit));
      if (data.page > lastPage) {
        filters.page = lastPage;
        requestSamplePage(false);
        return;
      }
      catalog.codes = new Map(data.rows.map(row => [row.code, row]));
      sampleQueryCategories = data.categories;
      syncFilters();
      displaySamplePage(data.rows.map(row => ({ data: row })), data.total, data.poolTotal, data.page, data.limit);
    } catch (error) {
      if (controller.signal.aborted || source !== snapshot) return;
      byId("sample-count").textContent = "本次样本查询未完成。";
      byId("sample-rows").replaceChildren(spanCell("等待查询成功后显示基金数据。", 8));
      byId("sample-query-message").textContent = requestError(error);
      byId("sample-query-retry").hidden = error.status === 409;
      byId("sample-query-update").hidden = error.status !== 409;
      byId("sample-query-error").hidden = false;
    } finally {
      if (sampleController === controller) byId("sample-table").setAttribute("aria-busy", "false");
    }
  }
  if (debounce) sampleDelay = setTimeout(run, 350);
  else void run();
}

function formattedValue(value, format) {
  if (value === null || value === undefined || value === "") return emptyValue;
  if (["percent", "pct", "ratio"].includes(format)) return percent(value);
  if (["assetsCny", "cny_billion", "cny_100m"].includes(format)) return assets(value);
  if (format === "integer") return integer(value);
  if (typeof value === "number") return decimalFormat.format(value);
  if (typeof value === "boolean") return value ? "是" : "否";
  if (Array.isArray(value)) return value.join("、");
  return typeof value === "string" ? value : emptyValue;
}

function moduleAnchor(id) {
  return `research-${encodeURIComponent(String(id)).replaceAll("%", "_")}`;
}

function researchTable(title, columns, rows) {
  const wrapper = node("div", "table-scroll module-table");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", `${title}，可横向滚动`);
  const table = node("table", "research-table");
  const caption = node("caption", "visually-hidden", title);
  const head = node("thead");
  const headRow = node("tr");
  const body = node("tbody");
  const numericColumns = new Set(columns.filter(column => column.format && !["text", "date"].includes(column.format)).map(column => column.key));
  for (const { key, label } of columns) {
    const header = node("th", numericColumns.has(key) ? "numeric" : null, label || key);
    header.scope = "col";
    headRow.append(header);
  }
  for (const row of rows) {
    const line = node("tr");
    for (const { key, format } of columns) line.append(dataCell(formattedValue(row?.[key], format), numericColumns.has(key) ? "numeric" : null));
    body.append(line);
  }
  head.append(headRow);
  table.append(caption, head, body);
  wrapper.append(table);
  return wrapper;
}

function mountQueryResearch(details, result, item, source) {
  let loaded = false;
  let loading = false;

  async function readPage(page) {
    if (loading) return;
    loading = true;
    result.replaceChildren(node("p", "empty", "正在查询专题明细。"));
    result.setAttribute("aria-busy", "true");
    try {
      const data = await queryResearch(source, item.id, page);
      loaded = true;
      if (!data.rows.length) {
        result.replaceChildren(node("p", "empty", "本版暂无专题明细。"));
        return;
      }
      const table = researchTable(item.title, data.columns, data.rows);
      const pager = node("div", "module-pagination");
      const previous = node("button", "button", "上一页");
      const next = node("button", "button", "下一页");
      const pages = Math.max(1, Math.ceil(data.total / data.limit));
      previous.type = next.type = "button";
      previous.disabled = data.page <= 1;
      next.disabled = data.page >= pages;
      previous.addEventListener("click", () => void readPage(data.page - 1));
      next.addEventListener("click", () => void readPage(data.page + 1));
      pager.append(previous, node("span", null, `第 ${data.page} / ${pages} 页 · ${integer(data.total)} 行`), next);
      result.replaceChildren(table, pager);
    } catch (error) {
      const detail = node("p", "empty", requestError(error));
      detail.setAttribute("role", "status");
      if (error.status === 409) {
        const update = node("a", "text-link", "前往数据更新");
        update.href = "#updates";
        result.replaceChildren(detail, update);
      } else {
        const retry = node("button", "button", "重试查询");
        retry.type = "button";
        retry.addEventListener("click", () => void readPage(page));
        result.replaceChildren(detail, retry);
      }
    } finally {
      loading = false;
      result.setAttribute("aria-busy", "false");
    }
  }

  details.addEventListener("toggle", () => {
    if (details.open && !loaded) void readPage(1);
  });
}

function researchCard(item, source) {
  const card = node("article", "panel research-module");
  card.id = moduleAnchor(item.id);
  const heading = node("div", "module-head");
  heading.append(node("h3", null, item.title || item.id), badge(item.status));
  card.append(heading);
  const horizon = [item.asOf && `数据日期 ${item.asOf}`, typeof item.scope === "string" ? item.scope : null].filter(Boolean).join(" · ");
  if (horizon) card.append(node("p", null, horizon));
  if (item.description || item.reason) card.append(node("p", null, item.description || item.reason));
  if (item.description && item.reason && item.reason !== item.description) card.append(node("p", null, item.reason));
  const embedded = Array.isArray(item.columns) && item.columns.length && Array.isArray(item.rows) && item.rows.length;
  if (source.apiUrl && item.rowCount > 0) {
    card.dataset.hasRows = "";
    const details = node("details", "module-details");
    const result = node("div");
    details.append(node("summary", null, `明细数据（${integer(item.rowCount)} 行）`), result);
    card.append(details);
    mountQueryResearch(details, result, item, source);
    return card;
  }
  if (embedded || item.path) {
    card.dataset.hasRows = "";
    const details = node("details", "module-details");
    details.append(node("summary", null, embedded ? `明细数据（${integer(item.rows.length)} 行）` : "读取明细"));
    const result = node("div");
    details.append(result);
    let requested = false;
    details.addEventListener("toggle", async () => {
      if (!details.open || requested) return;
      requested = true;
      result.replaceChildren(node("p", "empty", "正在读取专题明细。"));
      try {
        const data = embedded ? item : await loadModule(source, item.path);
        if (!Array.isArray(data.columns) || !data.columns.length || !Array.isArray(data.rows)) throw new Error("明细结构与当前页面不兼容");
        result.replaceChildren(data.rows.length ? researchTable(item.title, data.columns, data.rows) : node("p", "empty", "本版暂无明细行。"));
      } catch (error) {
        requested = false;
        result.replaceChildren(node("p", "empty", `专题明细读取失败。${error.message}，折叠后重新展开可以重试。`));
      }
    });
    card.append(details);
  }
  return card;
}

function renderResearch() {
  const { manifest, research } = snapshot;
  const items = new Map();
  for (const item of (manifest.modules ?? [])) {
    if (item.id && !Object.hasOwn(coreModules, item.id)) items.set(item.id, item);
  }
  for (const item of research.items) {
    if (item.id) items.set(item.id, { ...items.get(item.id), ...item });
  }
  const all = [...items.values()];
  const container = byId("research-modules");
  const researchNav = byId("research-nav");
  for (const link of researchNav.querySelectorAll(".nav-sublink")) link.remove();
  if (!all.length) {
    const empty = node("article", "panel empty-card");
    empty.append(node("p", "empty", "本版暂无已登记的专题数据。"));
    container.replaceChildren(empty);
    return;
  }
  container.replaceChildren(...all.map(item => researchCard(item, snapshot)));
  for (const item of all) {
    const link = node("a", "nav-sublink", item.title || item.id);
    link.href = `#${moduleAnchor(item.id)}`;
    researchNav.append(link);
  }
}

function coverageRow(name, asOf, status, detail) {
  const line = node("tr");
  const state = node("td");
  state.append(badge(status));
  line.append(dataCell(name), dataCell(asOf || emptyValue, "date-cell"), state, dataCell(detail || emptyValue));
  return line;
}

function renderCoverage() {
  const { manifest, overview, status } = snapshot;
  const latest = overview.summary.navDate || (typeof manifest.asOf === "string" ? manifest.asOf : null);
  const coverageDate = overview.summary.marketNavDate;
  definitionList(byId("update-meta"), [["数据版本", manifest.releaseId], ["生成时间", dateTime(manifest.generatedAt)],
    Object.hasOwn(overview.summary, "marketNavDate") ? ["市场净值覆盖日", coverageDate] : ["份额最晚净值日", latest]]);
  const researchById = new Map(snapshot.research.items.map(item => [item.id, item]));
  const lines = [];
  for (const row of (manifest.modules ?? [])) {
    const source = researchById.get(row.id);
    lines.push(coverageRow(row.title || coreModules[row.id] || row.id, row.asOf || source?.asOf, row.status, row.reason || row.scope || source?.scope));
  }
  for (const row of status.sources) {
    const sizeNote = Number.isFinite(row.rows) ? `记录 ${integer(row.rows)} 条` : null;
    lines.push(coverageRow(row.name, row.asOf, row.status, [row.detail, sizeNote].filter(Boolean).join(" · ")));
  }
  for (const row of status.checks) lines.push(coverageRow(row.name, null, row.status, row.detail));
  byId("coverage-rows").replaceChildren(...(lines.length ? lines : [spanCell("本版未附模块覆盖记录。", 4)]));
  byId("update-notes")?.remove();
  if (Array.isArray(status.notes) && status.notes.length) {
    const notes = node("ul", "update-notes");
    notes.id = "update-notes";
    for (const note of status.notes) notes.append(node("li", null, note));
    byId("coverage").append(notes);
  }
}

function profileMetricCards(metrics) {
  const group = node("div", "profile-metrics");
  for (const [key, label] of [["ret1m", "近一月收益"], ["ret3m", "近三月收益"], ["ret1y", "近一年收益"], ["vol1y", "近一年年化波动"], ["mdd1y", "近一年最大回撤"]]) {
    group.append(metricCard(label, percent(metrics[key])));
  }
  return group;
}

function profileUrl(code) {
  const url = new URL(location.href);
  if (code) {
    url.searchParams.set("fund", code);
    if (!url.hash) url.hash = "samples";
  } else url.searchParams.delete("fund");
  history.replaceState(null, "", url);
}

async function openFund(code) {
  if (!snapshot) return;
  if (snapshot.apiUrl) code = code.trim().toUpperCase();
  let row = catalog.codes.get(code) || selectedFunds.get(code);
  const source = snapshot;
  if (!row && !source.apiUrl) {
    profileUrl(null);
    return;
  }
  const sequence = ++profileSequence;
  clearChart();
  const dialog = byId("fund-dialog");
  const body = byId("fund-body");
  function showDialog() {
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    profileUrl(code);
  }
  if (!row) {
    byId("fund-title").textContent = "正在查询基金画像";
    byId("fund-subtitle").textContent = code;
    body.replaceChildren(node("p", "empty", "正在查询基金份额。"));
    showDialog();
    try {
      const answer = await queryFunds(source, { code }, AbortSignal.timeout(20000));
      if (!dialog.open || profileSequence !== sequence || source !== snapshot) return;
      row = answer.rows[0];
    } catch (error) {
      if (!dialog.open || profileSequence !== sequence || source !== snapshot) return;
      byId("fund-title").textContent = "基金画像暂不可用";
      const note = node("p", "empty", requestError(error));
      note.setAttribute("role", "status");
      body.replaceChildren(note);
      return;
    }
    if (!row) {
      byId("fund-title").textContent = "暂无该基金画像";
      body.replaceChildren(node("p", "empty", "当前数据版本未收录该份额。"));
      return;
    }
  }
  byId("fund-title").textContent = row.name || code;
  const type = row.type !== row.category ? row.type : null;
  byId("fund-subtitle").textContent = [code, row.category, type, row.company, row.established ? `成立 ${row.established}` : null].filter(Boolean).join(" · ");
  body.replaceChildren(profileMetricCards(row), node("p", "profile-context", row.navDate ? `该份额净值日 ${row.navDate}` : "本版无该份额净值日期。"));
  const series = node("section", "profile-chart");
  const note = node("p", "empty", row.profile ? "正在读取净值历史。" : "本版未发布该份额净值历史。");
  note.setAttribute("role", "status");
  series.append(node("h3", null, "净值与回撤"), note);
  body.append(series);
  showDialog();
  if (!row.profile) return;
  try {
    const profile = await loadProfile(source, row.profile, code);
    if (!dialog.open || profileSequence !== sequence || source !== snapshot) return;
    note.remove();
    clearChart = mountNavChart(series, profile.nav, profile.navBasis);
    for (const study of (profile.research ?? [])) {
      if (!Array.isArray(study.items) || !study.items.length) continue;
      const group = node("section", "profile-research");
      const list = node("dl", "snapshot-list");
      definitionList(list, study.items.map(item => [item.label, formattedValue(item.value, item.format)]));
      group.append(node("h3", null, study.title || "研究指标"), list);
      body.append(group);
    }
  } catch (error) {
    if (!dialog.open || profileSequence !== sequence || source !== snapshot) return;
    note.textContent = `净值历史读取失败。${requestError(error)}`;
    if (!note.isConnected) series.append(note);
  }
}

function scrollToCurrentAnchor() {
  if (!location.hash) return;
  const target = byId(location.hash.slice(1));
  if (!target) return;
  if (target.closest("details")) target.closest("details").open = true;
  target.scrollIntoView({ block: "start", behavior: "instant" });
}

async function refreshData() {
  refreshController?.abort();
  const controller = new AbortController();
  refreshController = controller;
  const timeout = setTimeout(() => controller.abort(), 30000);
  const button = byId("reload-data");
  button.disabled = true;
  button.textContent = "正在检查版本";
  byId("main").setAttribute("aria-busy", "true");
  const firstLoad = !snapshot;
  const priorRelease = snapshot?.manifest.releaseId;
  const result = byId("refresh-result");
  try {
    const candidate = await loadSnapshot(controller.signal);
    if (controller !== refreshController) return;
    const nextCatalog = makeCatalog(candidate.funds?.rows ?? []);
    if (Boolean(snapshot?.apiUrl) !== Boolean(candidate.apiUrl) || (candidate.apiUrl && priorRelease !== candidate.manifest.releaseId)) selectedFunds.clear();
    cancelSampleRequest();
    sampleQueryCategories = undefined;
    byId("sample-query-error").hidden = true;
    byId("sample-table").setAttribute("aria-busy", "false");
    snapshot = candidate;
    catalog = nextCatalog;
    if (!candidate.apiUrl) {
      for (const code of selectedFunds.keys()) {
        const row = catalog.codes.get(code);
        if (row) selectedFunds.set(code, row);
        else selectedFunds.delete(code);
      }
    }
    renderOverview();
    syncFilters();
    renderSamples();
    renderResearch();
    renderCoverage();
    if (firstLoad) {
      scrollToCurrentAnchor();
      const code = new URLSearchParams(location.search).get("fund");
      if (code) void openFund(code);
    } else {
      result.hidden = false;
      result.dataset.state = "ok";
      result.textContent = priorRelease === candidate.manifest.releaseId ? `当前已是活动版本 ${priorRelease}。` : `已切换至活动版本 ${candidate.manifest.releaseId}。`;
    }
    markCurrentSection();
  } catch (error) {
    if (controller !== refreshController) return;
    const detail = requestError(error);
    setHeaderStatus(snapshot ? "沿用已载入版本" : "数据未加载", "error");
    result.hidden = false;
    result.dataset.state = "error";
    result.textContent = snapshot ? `检查版本失败。${detail}继续显示已加载版本 ${snapshot.manifest.releaseId}。` : `数据未加载。${detail}`;
    notice(result.textContent);
    if (!snapshot) {
      byId("overview-date").textContent = "暂无可用数据版本";
      byId("sidebar-version").textContent = "数据未加载";
      byId("category-chart").replaceChildren(node("p", "empty", "未加载分类数据。"));
      byId("sample-count").textContent = "未加载基金样本。";
      byId("sample-rows").replaceChildren(spanCell("成功读取数据版本后会显示基金样本。", 8));
      byId("research-modules").replaceChildren(node("p", "panel empty empty-card", "未加载专题清单。"));
      byId("coverage-rows").replaceChildren(spanCell("未加载模块覆盖记录。", 4));
    }
  } finally {
    clearTimeout(timeout);
    if (controller === refreshController) {
      button.disabled = false;
      button.textContent = "重新检查版本";
      byId("main").setAttribute("aria-busy", "false");
    }
  }
}

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const toggle = byId("theme-toggle");
  toggle.setAttribute("aria-label", dark ? "切换浅色主题" : "切换深色主题");
  toggle.setAttribute("aria-pressed", String(dark));
  byId("theme-label").textContent = dark ? "浅色" : "深色";
}

function setMenu(open, restoreFocus = false) {
  const sidebar = byId("site-sidebar");
  sidebar.toggleAttribute("data-open", open);
  const toggle = byId("menu-toggle");
  toggle.setAttribute("aria-expanded", String(open));
  byId("nav-scrim").hidden = !open;
  if (open) sidebar.querySelector("a").focus();
  else if (restoreFocus) toggle.focus();
}

function markCurrentSection() {
  const links = [...byId("site-nav").querySelectorAll("a[href^='#']")];
  const limit = document.querySelector(".topbar").getBoundingClientRect().bottom + 42;
  let active = links[0];
  for (const link of links) {
    const target = byId(link.getAttribute("href").slice(1));
    if (target && target.getBoundingClientRect().top <= limit) active = link;
  }
  for (const link of links) {
    if (link === active) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

function setupEvents() {
  let theme = "light";
  try { theme = localStorage.getItem("fund-research-theme") || "light"; } catch { /* Storage is optional. */ }
  setTheme(theme === "dark");
  byId("theme-toggle").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme !== "dark";
    setTheme(dark);
    try { localStorage.setItem("fund-research-theme", dark ? "dark" : "light"); } catch { /* Storage is optional. */ }
  });
  byId("menu-toggle").addEventListener("click", () => setMenu(!byId("site-sidebar").hasAttribute("data-open"), true));
  byId("nav-scrim").addEventListener("click", () => setMenu(false, true));
  byId("site-sidebar").addEventListener("click", event => {
    if (event.target.closest("a") && byId("site-sidebar").hasAttribute("data-open")) setMenu(false, true);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && byId("site-sidebar").hasAttribute("data-open")) setMenu(false, true);
  });
  window.matchMedia("(max-width: 900px)").addEventListener("change", event => { if (!event.matches) setMenu(false); });
  let pendingFrame = false;
  window.addEventListener("scroll", () => {
    if (pendingFrame) return;
    pendingFrame = true;
    requestAnimationFrame(() => { pendingFrame = false; markCurrentSection(); });
  }, { passive: true });
  window.addEventListener("resize", markCurrentSection);
  window.addEventListener("hashchange", markCurrentSection);
  byId("category-view").addEventListener("click", event => {
    const target = event.target.closest("[data-basis]");
    if (!target || !snapshot) return;
    categoryBasis = target.dataset.basis;
    renderCategories();
  });
  byId("sample-view").addEventListener("click", event => {
    const target = event.target.closest("[data-basis]");
    if (!target) return;
    Object.assign(filters, { basis: target.dataset.basis, page: 1 });
    syncFilters();
    renderSamples();
  });
  byId("sample-filters").addEventListener("submit", event => {
    event.preventDefault();
    if (snapshot?.apiUrl) renderSamples();
  });
  function applySearch(event) {
    if (event.isComposing) return;
    Object.assign(filters, { query: event.target.value, page: 1 });
    renderSamples(true);
  }
  byId("fund-search").addEventListener("input", applySearch);
  byId("fund-search").addEventListener("compositionend", applySearch);
  for (const [id, field] of [["fund-category", "category"], ["fund-period", "period"], ["fund-page-size", "size"]]) {
    byId(id).addEventListener("change", event => {
      Object.assign(filters, { [field]: field === "size" ? Number(event.target.value) : event.target.value, page: 1 });
      renderSamples();
    });
  }
  byId("fund-pool").addEventListener("change", event => {
    if (!snapshot) return;
    Object.assign(filters, { pool: event.target.value, page: 1 });
    syncFilters();
    renderSamples();
  });
  byId("reset-filter").addEventListener("click", () => {
    Object.assign(filters, { category: "", query: "", pool: "current", period: "1y", sort: "return", direction: "desc", size: 25, page: 1 });
    syncFilters();
    renderSamples();
  });
  for (const sort of byId("sample-table").querySelectorAll("[data-sort]")) {
    sort.addEventListener("click", () => {
      const key = sort.dataset.sort;
      const direction = filters.sort === key ? (filters.direction === "asc" ? "desc" : "asc") : (["name", "category"].includes(key) ? "asc" : "desc");
      Object.assign(filters, { sort: key, direction, page: 1 });
      renderSamples();
    });
  }
  byId("prev-page").addEventListener("click", () => { filters.page--; renderSamples(); });
  byId("next-page").addEventListener("click", () => { filters.page++; renderSamples(); });
  byId("sample-query-retry").addEventListener("click", () => renderSamples());
  byId("sample-rows").addEventListener("click", event => {
    const button = event.target.closest("button[data-code]");
    if (button) void openFund(button.dataset.code);
  });
  byId("sample-rows").addEventListener("change", event => {
    const code = event.target.dataset.compareCode;
    if (!code) return;
    const row = catalog.codes.get(code);
    if (row && event.target.checked && selectedFunds.size < comparisonLimit) selectedFunds.set(code, row);
    if (!event.target.checked) selectedFunds.delete(code);
    renderComparisonTray();
  });
  byId("comparison-list").addEventListener("click", event => {
    const code = event.target.dataset.removeCode;
    if (!code) return;
    selectedFunds.delete(code);
    renderComparisonTray();
    (byId("comparison-list").querySelector("button") || byId("fund-search")).focus({ preventScroll: true });
  });
  byId("comparison-clear").addEventListener("click", () => {
    selectedFunds.clear();
    renderComparisonTray();
    byId("fund-search").focus({ preventScroll: true });
  });
  byId("comparison-open").addEventListener("click", openComparison);
  byId("fund-dialog").addEventListener("close", () => {
    profileSequence++;
    clearChart();
    clearChart = () => {};
    profileUrl(null);
  });
  byId("reload-data").addEventListener("click", refreshData);
}

setupEvents();
void refreshData();
