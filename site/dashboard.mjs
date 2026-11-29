import { loadActiveEquityAsOf, loadModule, loadSnapshot, queryFunds, queryResearch } from "./data.mjs?v=20261129.6";
import { renderClassResearch } from "./class-market.mjs?v=20261129.4";
import { renderPureMarket } from "./pure-market.mjs?v=20261128.5";
import { enhancedCells, industryWeights, managerNames, workspaceColumns, workspaceWidths } from "./class-table.mjs?v=20261128.5";
import { renderOverviewContext } from "./overview.mjs?v=20261128.5";
import { defaultSampleView, fundDetailLink, matchesAssetScale, pageSizes, periods, readWorkspace, sampleViews, scales, sortKeys,
  industryLevels, validDate, workspaceContains, workspaceListContains, workspaceParameters, workspaceRoute, workspaces } from "./workspace.mjs?v=20261129.6";

const byId = id => document.getElementById(id);
const countFormat = new Intl.NumberFormat("zh-CN");
const decimalFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTimeFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const names = new Intl.Collator("zh-Hans", { numeric: true });
const emptyValue = "—";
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
let equityAsOfPositions = null;
let categoryBasis = "products";
let showAllCategories = false;
let refreshController;
let sampleController;
let sampleDelay;
let sampleQueryCategories;
let headerController;
let headerDelay;
let carriedMarketQuery = "";
const selectedFunds = new Map();
const comparisonLimit = 4;
const overviewReturnKey = "fund.workbench.overview-return";
const initialList = new URLSearchParams(location.search);
const requestedVertical = initialList.has("scroll") ? Number(initialList.get("scroll")) : NaN;
let pendingListPosition = Number.isFinite(requestedVertical) && requestedVertical >= 0
  ? [requestedVertical, Number(initialList.get("scrollLeft"))] : null;
let locatedCode = initialList.get("locate") || "";
const hasInitialListLocation = Boolean(pendingListPosition || locatedCode);
let pendingComparisonCodes = [...new Set((initialList.get("compare") || "").split(","))].slice(0, comparisonLimit);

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
  const workspace = workspaces[filters.workspace];
  document.body.dataset.workspace = filters.workspace;
  byId("overview-title").textContent = workspace.label;
  byId("overview-notes").hidden = false;
  renderOverviewContext(byId("overview-notes"), snapshot, {
    fundHref: code => fundDetailLink(code, filters, location.search),
  });
  for (const id of ["market-metrics", "broad-overview"]) byId(id).hidden = true;
  const reportsDate = summary.assetsReportDate ? `资产净值报告期 ${summary.assetsReportDate}` : "净值日期按份额列示";
  byId("overview-date").textContent = "查找产品，核对数据，深入研究。";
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
  renderMarketContext();
}

function contextPanel(title) {
  const panel = node("section", "context-panel");
  panel.append(node("h3", null, title));
  return panel;
}

function contextSeries(series, { format = percent } = {}) {
  const chart = node("div", "context-series");
  const entryColors = ["#257786", "#ad6f25", "#6373a9", "#677c3b", "#a15277"];
  const lines = (Array.isArray(series) ? series : []).map(({ name, points }, listIndex) => ({ name, color: entryColors[listIndex % entryColors.length],
    points: (points ?? []).filter(point => validDate(point?.date) && Number.isFinite(point.value)).map(point => ({ ...point, timestamp: Date.parse(point.date) }))
      .sort((a, b) => a.timestamp - b.timestamp) })).filter(line => line.points.length > 1);
  if (!lines.length) {
    chart.append(node("p", "empty", "本区间没有可核验的指数或基金收益序列。"));
    return chart;
  }
  const points = lines.flatMap(line => line.points);
  const dates = [...new Set(points.map(point => point.timestamp))].sort((a, b) => a - b);
  const width = 750, height = 230, left = 54, right = 28, top = 10, bottom = 198;
  const limitLow = Math.min(0, ...points.map(point => point.value));
  const limitHigh = Math.max(0, ...points.map(point => point.value));
  const padding = Math.max((limitHigh - limitLow) * .06, .0005);
  const low = limitLow - padding, high = limitHigh + padding;
  const x = timestamp => left + (timestamp - dates[0]) / (dates.at(-1) - dates[0]) * (width - left - right);
  const y = value => bottom - (value - low) / (high - low) * (bottom - top);
  const element = (tag, properties, text) => {
    const child = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(properties)) child.setAttribute(key, value);
    if (text) child.textContent = text;
    return child;
  };
  const graphic = element("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", tabindex: 0, "aria-label": "收益走势，使用左右方向键查看具体估值日" });
  for (let index = 0; index <= 4; index++) {
    const value = low + (high - low) * index / 4;
    graphic.append(element("line", { x1: left, y1: y(value), x2: width - right, y2: y(value), stroke: "currentColor", opacity: .14 }),
      element("text", { x: left - 9, y: y(value) + 4, "text-anchor": "end", "font-size": 12, fill: "currentColor" }, format(value)));
  }
  for (const index of new Set([0, Math.floor((dates.length - 1) / 3), Math.floor((dates.length - 1) * 2 / 3), dates.length - 1])) {
    graphic.append(element("text", { x: x(dates[index]), y: bottom + 24, "text-anchor": index === 0 ? "start" : index === dates.length - 1 ? "end" : "middle",
      "font-size": 12, fill: "currentColor" }, new Date(dates[index]).toISOString().slice(5, 10)));
  }
  const legend = node("div", "context-chart-legend");
  for (const line of lines) {
    const path = element("polyline", { points: line.points.map(point => `${x(point.timestamp)},${y(point.value)}`).join(" "),
      fill: "none", stroke: line.color, "stroke-width": 2.1, "vector-effect": "non-scaling-stroke" });
    const toggle = node("button", null, line.name);
    toggle.type = "button";
    toggle.style.setProperty("--series-color", line.color);
    toggle.setAttribute("aria-pressed", "true");
    toggle.addEventListener("click", () => {
      line.filtered = !line.filtered;
      path.setAttribute("visibility", line.filtered ? "hidden" : "visible");
      toggle.setAttribute("aria-pressed", String(!line.filtered));
      showDate(dateIndex);
    });
    legend.append(toggle);
    graphic.append(path);
  }
  const marker = element("line", { x1: 0, y1: top, x2: 0, y2: bottom, stroke: "currentColor", opacity: .35, "stroke-dasharray": "4 4" });
  graphic.append(marker);
  const status = node("p", "context-chart-status");
  status.setAttribute("aria-live", "polite");
  let dateIndex = dates.length - 1;
  function showDate(index) {
    dateIndex = index;
    const current = dates[dateIndex];
    marker.setAttribute("x1", x(current));
    marker.setAttribute("x2", x(current));
    const display = lines.filter(line => !line.filtered).map(line => [line.name, line.points.find(point => point.timestamp === current)?.value]);
    status.textContent = [new Date(current).toISOString().slice(0, 10), ...display.map(([name, value]) => `${name} ${Number.isFinite(value) ? format(value) : emptyValue}`)].join(" · ");
  }
  graphic.addEventListener("pointermove", event => {
    const bounds = graphic.getBoundingClientRect();
    if (!bounds.width) return;
    const pixel = (event.clientX - bounds.left) / bounds.width * width;
    const nearest = dates.reduce((best, date, index) => Math.abs(x(date) - pixel) < Math.abs(x(dates[best]) - pixel) ? index : best, 0);
    if (nearest !== dateIndex) showDate(nearest);
  });
  graphic.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    showDate(Math.max(0, Math.min(dates.length - 1, dateIndex + (event.key === "ArrowLeft" ? -1 : 1))));
  });
  showDate(dateIndex);
  chart.append(legend, graphic, status);
  return chart;
}

function renderMarketContext() {
  const container = byId("market-context");
  if (!container) return;
  const group = snapshot.marketContext?.groups?.[filters.workspace];
  container.hidden = !group;
  if (!group) {
    container.replaceChildren();
    return;
  }
  if (filters.navDate !== "latest") {
    container.replaceChildren(node("p", "context-note", `当前按 ${filters.navDate} 回看净值。分类市场概览可切回最新净值日查看。`));
    return;
  }
  const header = node("div", "context-header");
  const title = node("div");
  const label = workspaces[filters.workspace].label;
  const researchTitle = `${label}市场概览`;
  title.append(node("p", "section-label", "分类市场研究"), node("h2", null, researchTitle));
  const viewFunds = node("a", "context-list-link", "查看基金列表 ↓");
  viewFunds.href = "#samples";
  viewFunds.addEventListener("click", () => {
    if (location.hash === "#samples") byId("samples")?.scrollIntoView({ block: "start" });
  });
  header.append(title, viewFunds);
  container.replaceChildren(header);
  if (filters.workspace !== "pure-bond") {
    renderClassResearch(container, filters.workspace, group, {
      node, panel: contextPanel, chart: contextSeries, card: metricCard, table: researchTable, percent,
    }, {
      period: filters.marketPeriod, category: filters.category, navDate: filters.navDate, query: carriedMarketQuery,
      disclosures: snapshot.marketContext?.disclosures,
      onPeriod(period) { filters.marketPeriod = period; saveFilters(); },
      onSubtype(category, code) {
        carriedMarketQuery = code || "";
        Object.assign(filters, { category, page: 1 });
        syncFilters(); renderMarketContext(); renderSamples();
      },
      fundLink: code => fundDetailLink(code, filters, location.search),
    });
    return;
  }
  renderPureMarket(container, group, {
    node, panel: contextPanel, table: researchTable,
  }, {
    period: filters.marketPeriod,
    onPeriod(period) { filters.marketPeriod = period; saveFilters(); },
    fundLink: code => fundDetailLink(code, filters, location.search),
  });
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
      byId("market-fund-search").focus({ preventScroll: true });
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

function searchText(row, source = snapshot) {
  const extra = source?.tableContext?.metricsByCode?.[row.code];
  const disclosure = source?.marketContext?.disclosures?.[row.code];
  const managers = managerNames(extra?.managers ?? disclosure?.managers);
  return [row.code, row.name, row.product, row.company, ...managers].filter(Boolean).join(" ").toLocaleLowerCase("zh-CN");
}

function indexPool(rows, source) {
  const grouped = new Map();
  const shares = rows.map(data => ({ data, search: searchText(data, source) }));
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

function returnPositions(products) {
  const peers = new Map();
  for (const { data } of products) {
    if (!data.category || !data.navDate || !Number.isFinite(data.ret1y)) continue;
    const key = `${data.category}|${data.navDate}`;
    if (!peers.has(key)) peers.set(key, []);
    peers.get(key).push(data);
  }
  const positions = new Map();
  for (const cohort of peers.values()) {
    if (cohort.length < 5) continue;
    cohort.sort((a, b) => b.ret1y - a.ret1y);
    cohort.forEach((row, index) => {
      const place = index && cohort[index - 1].ret1y === row.ret1y ? positions.get(cohort[index - 1].code) : [index + 1, cohort.length];
      positions.set(row.code, place);
    });
  }
  return positions;
}

function makeCatalog(rows, source) {
  const current = indexPool(rows.filter(row => row.active !== false), source);
  return {
    current, all: indexPool(rows, source), positions: returnPositions(current.products),
    codes: new Map(rows.map(row => [row.code, row])),
  };
}

function comparableReturnPosition(data) {
  const place = (equityAsOfPositions || catalog.positions).get(data.code);
  return place ? `同类前${Math.ceil(place[0] / place[1] * 100)}% · ${integer(place[1])}只` : "";
}

const filters = readWorkspace(location.search);

function setOptions(select, options) {
  select.replaceChildren(...options.map(([value, label]) => {
    const option = node("option", null, label);
    option.value = value;
    return option;
  }));
}

function syncWeightSort() {
  const available = filters.workspace === "active-equity" && !snapshot?.apiUrl;
  byId("industry-filter-fields").hidden = !available;
  if (!available) return;
  const disclosure = snapshot?.marketContext?.disclosures || {};
  const weights = level => [...new Set(catalog[filters.pool][filters.basis]
    .filter(({data}) => workspaceContains("active-equity", data.category))
    .flatMap(({data}) => (industryWeights(disclosure[data.code], level) || []).map(item => item.name)))]
    .sort(names.compare);
  const level = filters.industrySortLevel;
  const lists = [["sector", "sector", "全部板块"], ["industry", level, "全部行业"]];
  byId("industry-sort-level").value = level;
  for (const [id, key, label] of lists) {
    const select = byId(`${id}-sort-name`);
    const options = weights(key);
    setOptions(select, [["", label], ...options.map(name => [name, name])]);
    select.value = filters.weightLevel === key && options.includes(filters.weightName) ? filters.weightName : "";
    const direction = byId(`${id}-sort-direction`);
    direction.disabled = !select.value;
    direction.textContent = !select.value ? "↕" : filters.direction === "desc" ? "↓" : "↑";
    direction.title = filters.direction === "asc" ? "权重低→高，点击切换排序方向" : "权重高→低，点击切换排序方向";
  }
}

function equityAsOfSelection() {
  if (!snapshot || snapshot.apiUrl || filters.workspace !== "active-equity" || filters.navDate === "latest"
    || filters.navDate === snapshot.overview.summary.navDate) return null;
  return snapshot.equityHistory?.get(filters.navDate) || { status: "unavailable" };
}

function requestEquityAsOf() {
  if (!equityAsOfSelection()) return null;
  const source = snapshot;
  const cutoff = filters.navDate;
  if (!source.manifest.activeEquityAsOf?.[cutoff]) return equityAsOfSelection();
  source.equityHistory ||= new Map();
  if (!source.equityHistory.has(cutoff)) {
    const state = { status: "pending" };
    source.equityHistory.set(cutoff, state);
    loadActiveEquityAsOf(source, cutoff, AbortSignal.timeout(20000)).then(data => {
      Object.assign(state, data ? { status: "ready", data } : { status: "unavailable" });
    }, () => {
      state.status = "error";
    }).then(() => {
      if (snapshot === source && filters.workspace === "active-equity" && filters.navDate === cutoff) renderSamples();
    });
  }
  return source.equityHistory.get(cutoff);
}

function syncListControls() {
  const online = Boolean(snapshot?.apiUrl);
  const historical = filters.navDate !== "latest";
  const canFilterAsOf = equityAsOfSelection()?.status === "ready";
  const marketDate = snapshot?.overview?.summary?.navDate || snapshot?.overview?.summary?.marketNavDate;
  const date = byId("fund-nav-date");
  date.value = historical ? filters.navDate : validDate(marketDate) ? marketDate : "";
  date.max = validDate(marketDate) ? marketDate : "";
  date.disabled = online;
  byId("reset-nav-date").hidden = !historical || online;
  for (const id of ["fund-period", "fund-min-return", "fund-max-drawdown"]) byId(id).disabled = online || (historical && !canFilterAsOf && filters.navDate !== marketDate);
  const configured = filters.minReturn || filters.maxDrawdown || filters.scale;
  byId("joint-filter").querySelector("summary").textContent = `收益 / 回撤 / 规模${configured ? " · 已设" : ""}`;
  const count = [filters.pool === "all", filters.age, filters.dataRange, filters.weightName].filter(Boolean).length;
  byId("more-filters").querySelector("summary").textContent = `更多筛选${count ? `（${count}）` : ""}`;
  byId("joint-size-label").textContent = historical ? "合计规模（最新披露）" : "合计规模";
  const note = "条件同时生效。回撤输入损失幅度（如 5 表示不超过 5%）。缺失或区间不足显示“—”。规模采用各基金披露日。";
  byId("joint-filter-note").textContent = historical && !canFilterAsOf && filters.navDate !== marketDate ? `历史日期需要可核的净值指标。${note}` : note;
  byId("clear-joint-filter").disabled = online || (!filters.minReturn && !filters.maxDrawdown);
  for (const id of ["fund-assets-range", "fund-joint-assets"]) {
    const select = byId(id);
    if (select) {
      if (select.options.length !== Object.keys(scales).length) setOptions(select, Object.entries(scales).map(([key, [label]]) => [key, label]));
      select.value = filters.scale;
      select.disabled = online;
    }
  }
}

function syncFilters() {
  setSegments(byId("sample-view"), filters.basis);
  const online = Boolean(snapshot?.apiUrl);
  const available = online ? sampleQueryCategories ?? snapshot.overview.categories.map(item => item.name)
    : catalog[filters.pool][filters.basis].map(({ data }) => data.category);
  const categories = [...new Set(available.filter(value => typeof value === "string" && value
    && workspaceContains(filters.workspace, value)))].sort(names.compare);
  const selected = filters.category;
  if (selected && !categories.includes(selected)) categories.push(selected);
  setOptions(byId("fund-category"), [["", "全部分类"], ...categories.map(category => [category, category])]);
  setOptions(byId("fund-period"), Object.entries(periods).map(([key, [label]]) => [key, label]));
  byId("fund-category").value = selected;
  byId("fund-pool").value = filters.pool;
  byId("fund-period").value = filters.period;
  byId("fund-sort-metric").value = sortKeys.includes(filters.sort) ? filters.sort : "default";
  byId("fund-sort-direction").value = filters.direction;
  for (const [id, value] of [["fund-min-return", filters.minReturn], ["fund-max-drawdown", filters.maxDrawdown],
    ["fund-age", filters.age], ["fund-data-range", filters.dataRange]]) {
    byId(id).value = value;
    byId(id).disabled = online;
  }
  byId("sample-filters").toggleAttribute("data-query", online);
  byId("fund-page-size-field").hidden = online;
  if (online) filters.size = 25;
  const pageSize = byId("fund-page-size");
  setOptions(pageSize, pageSizes.map(size => [size, size]));
  pageSize.value = filters.size;
  const search = byId("market-fund-search");
  if (online) search.maxLength = 64;
  else search.removeAttribute("maxlength");
  search.value = filters.query;
  for (const button of byId("market-tabs")?.querySelectorAll("[data-market-category]") ?? []) {
    button.setAttribute("aria-current", button.dataset.marketCategory === filters.workspace ? "page" : "false");
    button.setAttribute("aria-pressed", String(button.dataset.marketCategory === filters.workspace));
  }
  for (const button of byId("sample-views")?.querySelectorAll("[data-metric-view]") ?? []) {
    button.setAttribute("aria-pressed", String(button.dataset.metricView === filters.view));
  }
  const industry = byId("fund-industry-view");
  industry.hidden = filters.workspace === "all" || filters.workspace === "pure-bond" || online;
  for (const button of industry.querySelectorAll("[data-industry]")) {
    button.setAttribute("aria-pressed", String(button.dataset.industry === filters.industryView));
  }
  syncWeightSort();
  if (byId("fund-group-level")) byId("fund-group-level").value = filters.level;
  const subtypes = byId("fund-subtypes");
  if (subtypes) {
    subtypes.hidden = !["pure-bond", "mixed-bond"].includes(filters.workspace);
    if (!subtypes.hidden) {
      const chips = filters.workspace === "pure-bond"
        ? [["", "全部"], ["中长期纯债型基金", "中长期纯债"], ["短期纯债型基金", "短期纯债"]]
        : [["", "全部"], ["混合债券型一级基金", "一级债基"], ["混合债券型二级基金", "二级债基"]];
      subtypes.replaceChildren(...chips.map(([category, label]) => {
        const n = category && !online ? available.filter(value => value === category).length : null;
        const button = node("button", null, Number.isFinite(n) ? `${label}（${integer(n)}）` : label);
        button.type = "button";
        button.dataset.subtype = category;
        button.setAttribute("aria-pressed", String(filters.category === category));
        return button;
      }));
    }
  }
}

function saveFilters() {
  const url = new URL(location.href);
  url.search = workspaceParameters(filters, url.search).toString();
  if (selectedFunds.size) url.searchParams.set("compare", [...selectedFunds.keys()].join(","));
  else url.searchParams.delete("compare");
  history.replaceState(null, "", url);
}

function compareRows(a, b) {
  const group = filters.level === "sector" && filters.workspace === "pure-bond" ? names.compare(a.data.category ?? "", b.data.category ?? "") : 0;
  if (group) return group;
  if (filters.sort === "default") return names.compare(a.data.code, b.data.code);
  const key = { return: periods[filters.period][1], volatility: "vol1y", drawdown: "mdd1y", assets: "assetsCny" }[filters.sort] || filters.sort;
  const valueFor = row => {
    if (key === "assetsCny") return displayedAssets(row);
    if (key === "industry") {
      const weights = industryWeights(fundDisclosure(row.code), filters.weightLevel);
      if (!weights?.length) return null;
      return weights.find(item => item.name === filters.weightName)?.value ?? 0;
    }
    return supplementaryMetrics(row)?.[key] ?? row[key];
  };
  const x = valueFor(a.data);
  const y = valueFor(b.data);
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

function fundDisclosure(code) {
  const source = snapshot?.marketContext?.disclosures;
  return source && Object.hasOwn(source, code) ? source[code] : undefined;
}

function supplementaryMetrics(row) {
  const historical = equityAsOfSelection()?.data?.rows[row.code];
  if (historical && historical.navDate === row.navDate) return historical;
  const extra = snapshot?.tableContext?.metricsByCode[row.code];
  return extra?.navDate === row.navDate ? extra : null;
}

function newestAssets(row) {
  const update = fundDisclosure(row.code);
  return update?.asOf && Number.isFinite(update.assetsCny) && (!row.assetsReportDate || update.asOf >= row.assetsReportDate)
    ? [update.assetsCny, update.asOf] : [row.assetsCny, row.assetsReportDate];
}

function displayedAssets(data) {
  if (filters.view === "changes") return fundDisclosure(data.code)?.change?.assetsCny;
  return newestAssets(data)[0];
}

function allTableColumns() {
  if (!snapshot?.apiUrl && (filters.workspace !== "pure-bond" || filters.view === "all")) {
    return workspaceColumns(filters.workspace, filters.view, filters.listPeriod);
  }
  const identity = [["name", "基金 / 代码", "name"], ["category", "基金分类", "category"]];
  const performance = [["return", `${periods[filters.period][0]}收益`, "return"], ["volatility", "近一年波动", "volatility"],
    ["drawdown", "近一年回撤", "drawdown"], ["navDate", "净值日期", "navDate"]];
  const portfolio = [["assets", "合计规模", "assets"], ["weights", "券种分布"], ["leverage", "杠杆"], ["duration", "披露久期"]];
  const changes = [["assets", "规模变化", "assets"], ["weightsChange", "券种权重变化"],
    ["leverageChange", "杠杆变化"], ["durationChange", "披露久期变化"]];
  if (filters.view === "portfolio") return [["name", "基金 / 经理", "name"], ...portfolio];
  if (filters.workspace === "pure-bond" && !snapshot?.apiUrl && filters.view === "performance") {
    return workspaceColumns(filters.workspace, filters.view, filters.listPeriod);
  }
  if (filters.workspace === "pure-bond" && !snapshot?.apiUrl && filters.view === "changes") {
    return [["name", "基金 / 经理", "name"], ...changes];
  }
  const groups = { performance: [...performance, portfolio[0]], changes, all: [...performance, ...portfolio] };
  return [...identity, ...groups[filters.view], ["compare", "对比"]];
}

function tableColumns() {
  return allTableColumns().filter(([key]) => key === "name" || !filters.hiddenColumns.includes(key));
}

function renderColumnSettings() {
  for (const button of byId("fund-column-periods").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.columnPeriod === filters.listPeriod));
  }
  const settings = byId("fund-column-choices");
  settings.parentElement.hidden = filters.view === "all";
  settings.replaceChildren(...allTableColumns().filter(([key]) => key !== "name").map(([key, label]) => {
    const item = node("label");
    const input = node("input");
    input.type = "checkbox";
    input.checked = !filters.hiddenColumns.includes(key);
    input.value = key;
    item.append(input, label);
    return item;
  }));
}

function renderSampleHeader() {
  const table = byId("sample-table");
  const asset = byId("fund-assets-range");
  const full = filters.view === "all" && !snapshot?.apiUrl;
  const columns = tableColumns();
  const mobile = byId("mobile-list-sort");
  const mobileOrders = columns.flatMap(([, label, primary, secondary]) => [[primary, label], [secondary, label]]
    .filter(([metric]) => metric && metric !== "industry").flatMap(([metric, caption]) => {
      const drawdown = metric.startsWith("mdd") || metric === "drawdown" || metric === "tenureDrawdown";
      const title = drawdown ? `${caption}回撤` : metric.startsWith("ret") || metric === "tenureReturn" ? `${caption}收益` : caption;
      return [[`${metric}:desc`, `${title} ${drawdown ? "损失较小优先" : "高→低"}`],
        [`${metric}:asc`, `${title} ${drawdown ? "损失较大优先" : "低→高"}`]];
    }));
  setOptions(mobile, [["", "默认排序"], ...mobileOrders, ...(filters.weightName ? [["classification", `${filters.weightName}权重`]] : [])]);
  const currentSort = filters.weightName ? "classification" : `${filters.sort}:${filters.direction}`;
  mobile.value = Array.from(mobile.options).some(option => option.value === currentSort) ? currentSort : "";
  const movingControls = byId("industry-sort-controls");
  const controlLabel = byId("industry-sort-label");
  const inlineIndustry = !snapshot?.apiUrl && filters.workspace === "active-equity" && filters.view === "portfolio"
    && columns.some(([key]) => key === "industry");
  if (!inlineIndustry) controlLabel.append(movingControls);
  controlLabel.hidden = inlineIndustry;
  const showSizeInHeader = full && columns.some(([key]) => key === "assets");
  byId("fund-assets-field").hidden = showSizeInHeader;
  if (!showSizeInHeader) byId("fund-assets-field").append(asset);
  const headers = columns.map(([key, label, sort, secondary]) => {
    const header = node("th", ["return", "volatility", "drawdown", "assets", "leverage", "duration", "leverageChange"].includes(key) ? "numeric" : null);
    header.scope = "col";
    header.dataset.column = key;
    if (secondary) {
      const controls = node("div", "period-sort");
      for (const [field, caption] of [[sort, "收益"], [secondary, "回撤"]]) {
        const button = node("button", null, `${caption} ↕`);
        button.type = "button";
        button.dataset.sort = field;
        button.dataset.sortCaption = caption;
        button.setAttribute("aria-label", `按${label}${caption}排序`);
        controls.append(button);
      }
      header.append(node("span", null, label), controls);
    } else if (key === "assets" && showSizeInHeader) {
      header.textContent = label;
    } else if (key === "industry" && inlineIndustry) {
      movingControls.className = "table-header-filter";
      header.append(node("span", null, "行业权重"), movingControls);
      if (filters.weightName) header.classList.add("is-active");
    } else if (sort) {
      if (key === "industry") header.append(node("span", null, label));
      const weight = key === "industry" && filters.workspace === "active-equity";
      const labelText = weight && filters.weightName ? `${filters.weightName}权重 ${filters.direction === "desc" ? "↓" : "↑"}` : key === "industry" ? "按权重排序" : label;
      const button = node("button", key === "industry" ? "column-action" : null, labelText);
      button.type = "button";
      if (full && filters.workspace === "all" && key.startsWith("ret")) button.dataset.sortCaption = label;
      if (weight) button.dataset.openWeightSort = "";
      else button.dataset.sort = sort;
      header.append(button);
    } else {
      header.textContent = label;
      if (key === "currentRisk") header.append(node("small", "fund-code", "近1年收益排名"));
    }
    if (key === "assets" && showSizeInHeader) header.append(asset);
    return header;
  });
  table.dataset.view = filters.view;
  table.dataset.workspace = filters.workspace;
  table.querySelector("colgroup")?.remove();
  if (full) {
    const widths = workspaceWidths(filters.workspace, columns);
    const group = node("colgroup");
    for (const width of widths) {
      const col = node("col");
      col.style.width = `${width}px`;
      group.append(col);
    }
    table.querySelector("caption").after(group);
    table.style.setProperty("--fund-table-width", `${widths.reduce((sum, width) => sum + width, 0)}px`);
  } else table.style.removeProperty("--fund-table-width");
  table.querySelector("thead tr").replaceChildren(...headers);
  renderColumnSettings();
}

function amountWithDate(value, date, className = "numeric") {
  const cell = dataCell(value, className);
  if (value !== emptyValue && date) cell.append(node("small", "fund-code", date));
  return cell;
}

function signedNumber(value, format) {
  return Number.isFinite(value) ? `${value > 0 ? "+" : ""}${format(value)}` : emptyValue;
}

function weightCell(weights, date, changes = false, all = false) {
  const cell = node("td", "holding-cell");
  const known = Array.isArray(weights) ? weights.filter(item => item?.name && Number.isFinite(item.value)) : [];
  if (!known.length) return dataCell(emptyValue);
  const sorted = [...known].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const leading = all ? sorted : sorted.slice(0, 3);
  for (const item of leading) {
    const value = changes ? signedNumber(item.value * 100, num => `${decimalFormat.format(num)} pp`) : percent(item.value);
    const line = node("span", `holding-line${all && item !== leading[0] ? " mobile-extra-bond" : ""}`);
    line.append(node("span", null, item.name), node("strong", changes ? signedClass(item.value) : null, value));
    cell.append(line);
  }
  if (date) cell.append(node("small", "fund-code", date));
  return cell;
}

function rowElement({ data }) {
  const line = node("tr");
  line.dataset.fundCode = data.code;
  const name = node("td", "fund-cell");
  const link = node("a", "fund-name-link", data.name || data.code);
  link.href = fundDetailLink(data.code, filters, location.search);
  link.dataset.code = data.code;
  const periodReturn = data[periods[filters.period][1]];
  const date = dataCell(data.navDate || emptyValue, "date-cell");
  if (data.navDate && data.navFresh === false) date.title = "该份额净值日期早于本版最新覆盖日";
  const toggle = node("input", "comparison-check");
  toggle.type = "checkbox";
  toggle.dataset.compareCode = data.code;
  toggle.setAttribute("aria-label", `对比 ${data.name || data.code} ${data.code}`);
  const compare = node("td");
  const disclosure = fundDisclosure(data.code);
  const extra = supplementaryMetrics(data);
  const currentManagers = managerNames(extra?.managers ?? disclosure?.managers ?? disclosure?.manager ?? data.managerName);
  const columns = tableColumns();
  if (!columns.some(([key]) => key === "compare")) {
    const heading = node("div", "fund-holding-identity");
    const identity = node("div", "fund-name-stack");
    const subtitle = [data.category, data.code].filter(Boolean).join(" · ");
    identity.append(link, node("small", "fund-code", subtitle));
    if (filters.workspace === "all" || filters.workspace === "active-equity" || filters.view !== "all") {
      const fields = node("div", "row-facts");
      if (currentManagers.length && filters.workspace === "active-equity") {
        const managerDate = extra?.managerAsOf ?? disclosure?.managerAsOf;
        for (const text of currentManagers) {
          const manager = node("small", null, text);
          if (managerDate) manager.title = `经理名单核对至 ${managerDate}`;
          fields.append(manager);
        }
      } else if (currentManagers.length) fields.append(node("small", null, `基金经理 ${currentManagers.join("、")}`));
      if (data.established && filters.workspace === "all") fields.append(node("small", null, `成立时间 ${data.established}`));
      if (data.company && filters.workspace === "all") fields.append(node("small", null, `基金公司 ${data.company}`));
      identity.append(fields);
    }
    const benchmark = disclosure?.benchmark || data.benchmark;
    if (filters.workspace === "active-equity" && filters.view === "all") {
      const more = node("details", "row-reference");
      const definitions = node("dl");
      for (const [key, value] of [["基金名称", data.name || data.code], ["基金经理", currentManagers.join("、")],
        ["基金公司", data.company], ["成立日期", data.established], ["业绩基准", benchmark], ["净值截至", data.navDate]]) {
        definitions.append(node("dt", null, key), node("dd", null, value || emptyValue));
      }
      more.append(node("summary", null, "资料与基准"), definitions);
      identity.append(more);
    }
    heading.append(toggle, identity);
    name.append(heading);
  } else {
    name.append(link, node("small", "fund-code", data.code));
    compare.append(toggle);
  }
  const reportSpan = disclosure?.priorAsOf && disclosure?.asOf ? `${disclosure.priorAsOf} → ${disclosure.asOf}` : null;
  const money = value => Math.abs(value) < 1e8 ? `${integer(Math.round(value / 1e4))}万元` : `${(value / 1e8).toFixed(1)}亿元`;
  const amount = displayedAssets(data);
  const assetValue = filters.view === "changes" ? signedNumber(amount, money) : Number.isFinite(amount) ? money(amount) : emptyValue;
  const assetDate = filters.view === "changes" ? reportSpan : newestAssets(data)[1];
  const cells = {
    name, category: dataCell(data.category || "未分类"), return: dataCell(percent(periodReturn), `numeric ${signedClass(periodReturn)}`),
    volatility: dataCell(percent(data.vol1y), "numeric"), drawdown: dataCell(percent(data.mdd1y), "numeric"),
    assets: amountWithDate(assetValue, assetDate), navDate: date, compare,
    weights: weightCell(disclosure?.bondWeights, disclosure?.asOf, false, true),
    weightsChange: weightCell(disclosure?.change?.bondWeights, reportSpan, true, true),
    leverage: amountWithDate(Number.isFinite(disclosure?.leverage) ? `${decimalFormat.format(disclosure.leverage)}倍` : emptyValue, disclosure?.asOf),
    duration: amountWithDate(Number.isFinite(disclosure?.disclosedDuration) ? `${decimalFormat.format(disclosure.disclosedDuration)}年` : emptyValue,
      disclosure?.disclosedDurationDate),
    leverageChange: amountWithDate(signedNumber(disclosure?.change?.leverage, num => `${decimalFormat.format(num)}倍`), reportSpan),
    reportDates: dataCell(reportSpan || emptyValue, "date-cell"),
    durationChange: amountWithDate(signedNumber(disclosure?.change?.disclosedDuration, num => `${decimalFormat.format(num)} 年`), reportSpan),
  };
  if (!snapshot?.apiUrl) {
    const enhanced = enhancedCells(data, disclosure, extra, filters, { node, dataCell, amountWithDate, weightCell, signedNumber, signedClass,
      percent, decimal: decimalFormat, position: comparableReturnPosition(data), empty: emptyValue });
    Object.assign(cells, enhanced.cells);
  }
  const primary = filters.view === "all" ? (filters.listPeriod === "long" ? ["assets", "ret1y", "ret3y", "ret5y"]
    : ["assets", "ret1m", "ret1y", "retYtd", ...(filters.workspace === "active-equity" ? ["industry"] : [])])
    : filters.view === "performance" ? ["riskReturn", "drawdown"]
    : filters.view === "changes" ? ["assets", "allocationChanges"]
    : { "pure-bond": ["weights", "duration"], "active-equity": ["industry", "stock", "top10"],
      "mixed-bond": ["allocations", "concentration", "durationHoldings"], convertible: ["allocations", "concentration"] }[filters.workspace]
      || ["allocations", "industry"];
  for (const [key, label] of columns) {
    const cell = cells[key];
    cell.dataset.column = key;
    cell.dataset.mobileLabel = label;
    if (key !== "name" && !primary.includes(key)) cell.classList.add("mobile-secondary");
    line.append(cell);
  }
  const expand = node("button", "mobile-card-toggle", "更多");
  expand.type = "button";
  expand.setAttribute("aria-expanded", "false");
  expand.setAttribute("aria-label", "展开更多指标");
  name.append(expand);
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
  if (selectedFunds.size < 2) return;
  const {top, left} = listPosition();
  const codes = [...selectedFunds.keys()].join(",");
  const from = workspaceParameters(filters, location.search);
  for (const [key, value] of Object.entries({compare: codes, scroll: Math.round(top), scrollLeft: Math.round(left), returnTo: "samples"})) from.set(key, value);
  const query = new URLSearchParams({codes, list: `index.html?${from}#samples`, navDate: filters.navDate,
    mode: filters.pool === "all" ? "history" : "current"});
  location.assign(`./compare.html?${query}`);
}

function renderSamples(debounce = false) {
  if (!snapshot) return;
  renderSampleHeader();
  if (snapshot.apiUrl) {
    syncListControls();
    requestSamplePage(debounce);
    return;
  }
  const history = requestEquityAsOf();
  syncListControls();
  equityAsOfPositions = null;
  if (history && history.status !== "ready") {
    const message = {
      pending: "正在读取所选日期的主动权益净值指标。",
      unavailable: "该日期还没有可用的主动权益净值指标快照。",
      error: "历史净值指标读取失败，可重新检查数据版本再试。",
    }[history.status];
    byId("sample-rows").replaceChildren(spanCell(message, tableColumns().length));
    byId("sample-count").textContent = message;
    byId("sample-basis").textContent = "";
    byId("page-status").textContent = "";
    byId("prev-page").disabled = true;
    byId("next-page").disabled = true;
    byId("sample-table").setAttribute("aria-busy", String(history.status === "pending"));
    renderFilterChips();
    syncTableScroll();
    saveFilters();
    return;
  }
  byId("sample-table").setAttribute("aria-busy", "false");
  const key = filters.query.trim().toLocaleLowerCase("zh-CN");
  const latestDate = snapshot.overview.summary.navDate || snapshot.overview.summary.marketNavDate;
  const historical = filters.navDate !== "latest" && filters.navDate !== latestDate;
  const targetDate = historical ? filters.navDate : latestDate;
  const pool = catalog[filters.pool][filters.basis].filter(({ data }) => workspaceListContains(filters.workspace, data)
    && (!history || ((!data.established || data.established <= targetDate)
      && (filters.pool !== "current" || !data.terminated || data.terminated > targetDate))));
  const ageLimit = targetDate && filters.age ? `${Number(targetDate.slice(0, 4)) - Number(filters.age)}${targetDate.slice(4)}` : null;
  const periodField = periods[filters.period][1];
  const datePool = [];
  for (const record of pool) {
    const { data } = record;
    if (filters.category && data.category !== filters.category) continue;
    if (history) {
      const actual = history.data.rows[data.code];
      if (!actual || actual.navDate !== targetDate) continue;
      datePool.push({ ...record, data: { ...data, ...actual, navFresh: true } });
    } else if ((!historical && filters.pool === "all") || !targetDate || data.navDate === targetDate) {
      datePool.push(record);
    }
  }
  if (history && filters.basis === "products") equityAsOfPositions = returnPositions(datePool);
  const available = datePool.filter(({ data, search }) => {
    if ((key && !search.includes(key))
      || (ageLimit && !(data.established && data.established <= ageLimit)) || !matchesAssetScale(filters.scale, newestAssets(data)[0])) return false;
    const disclosure = fundDisclosure(data.code);
    if (filters.dataRange === "summary" && !disclosure) return false;
    if (filters.dataRange === "holdings" && !(disclosure?.holdingsDate && disclosure.holdingsDate === disclosure.asOf)) return false;
    const nav = supplementaryMetrics(data);
    const ret = nav?.[periodField] ?? data[periodField], draw = nav?.[periodField.replace("ret", "mdd")] ?? data[periodField.replace("ret", "mdd")];
    return (historical && !history) || (filters.minReturn === "" || (Number.isFinite(ret) && ret * 100 >= Number(filters.minReturn)))
      && (filters.maxDrawdown === "" || (Number.isFinite(draw) && -draw * 100 <= Number(filters.maxDrawdown)));
  });
  available.sort(compareRows);
  const targetIndex = locatedCode ? available.findIndex(({data}) => data.code === locatedCode) : -1;
  if (targetIndex >= 0) filters.page = Math.floor(targetIndex / filters.size) + 1;
  const pages = Math.max(1, Math.ceil(available.length / filters.size));
  filters.page = Math.min(filters.page, pages);
  const first = (filters.page - 1) * filters.size;
  const visible = available.slice(first, first + filters.size);
  displaySamplePage(visible, available.length, pool.length, filters.page, filters.size, datePool.length);
}

function displaySamplePage(visible, total, poolTotal, page, size, dateTotal) {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = (page - 1) * size;
  filters.page = page;
  const rows = [];
  let group = null;
  const columns = tableColumns().length;
  for (const record of visible) {
    const category = record.data.category || "未分类";
    if (filters.level === "sector" && filters.workspace === "pure-bond" && group !== category) {
      const header = spanCell(category, columns);
      header.className = "fund-group-row";
      rows.push(header);
      group = category;
    }
    rows.push(rowElement(record));
  }
  byId("sample-rows").replaceChildren(...(rows.length ? rows : [spanCell("没有符合条件的基金，调整筛选后再试。", columns)]));
  restoreListLocation(rows);
  syncTableScroll();
  if (pendingComparisonCodes.length) {
    for (const code of pendingComparisonCodes) {
      const fund = catalog.codes.get(code);
      if (fund) selectedFunds.set(code, fund);
    }
    pendingComparisonCodes = [];
  }
  renderComparisonTray();
  const unit = filters.basis === "products" ? "个产品" : "个份额";
  const captionUnit = filters.workspace === "all" ? unit : filters.basis === "products" ? "只" : "份额";
  const available = Number.isFinite(dateTotal) && filters.workspace !== "all" ? ` · 净值日期范围可用 ${integer(dateTotal)}${captionUnit}` : "";
  byId("sample-count").textContent = `分类总数 ${integer(poolTotal)} ${captionUnit}${available} · 当前结果 ${integer(total)} ${captionUnit}`;
  const preferred = filters.basis === "products" ? "产品业绩使用主份额，无主份额时按代码选取。" : "每行对应一个份额，净资产按所属产品列示。";
  const report = snapshot.overview.summary.assetsReportDate;
  const notes = [preferred];
  if (filters.view === "performance" && report) notes.push(`本版资产净值报告期 ${report}。`);
  if (filters.view === "portfolio" || filters.view === "all") notes.push("披露项目按基金自己的报告期列示。— 表示缺少可核数据。");
  if (filters.view === "changes") notes.push("仅列示前后期均有可核数据的变化。权重变化单位为百分点。");
  if (equityAsOfSelection()?.status === "ready") notes.push(`区间收益和回撤用截至 ${filters.navDate} 的净值重算。披露字段使用基金的实际报告期。`);
  else if (filters.navDate !== "latest") notes.push(`净值截止日为 ${filters.navDate}。`);
  if (snapshot.apiUrl && filters.level === "sector") notes.push("限量查询按当前页分类分段。");
  byId("sample-basis").textContent = notes.join("");
  byId("list-sort-state").textContent = filters.sort === "industry" ? `${filters.weightName}权重 · ${filters.direction === "asc" ? "由低到高" : "由高到低"}`
    : filters.sort === "default" ? "当前使用默认基金顺序。" : `当前按${filters.direction === "asc" ? "升序" : "降序"}排列。`;
  byId("visible-range").textContent = visible.length ? `显示 ${integer(first + 1)}–${integer(first + visible.length)} 条` : "显示 0 条";
  byId("page-status").textContent = ` / ${pages} 页`;
  byId("prev-page").disabled = page <= 1;
  byId("next-page").disabled = page >= pages;
  const jump = byId("jump-number");
  if (jump) {
    jump.max = String(pages);
    jump.value = page;
    jump.title = `输入 1 至 ${pages} 页，按回车跳转`;
  }
  renderFilterChips();
  setSortHeaders();
  saveFilters();
}

function renderFilterChips() {
  const active = {
    query: filters.query, age: filters.age && `满 ${filters.age} 年`,
    pool: filters.pool === "all" && "含已退出 · 历史资料",
    dataRange: {summary: "有可用摘要", holdings: "完整持仓与配置同期"}[filters.dataRange],
    minReturn: filters.minReturn && `收益 ≥ ${filters.minReturn}%`,
    maxDrawdown: filters.maxDrawdown && `最大回撤 ≤ ${filters.maxDrawdown}%`,
    scale: filters.scale && scales[filters.scale]?.[0],
    weightName: filters.weightName && `${filters.weightName}权重`,
    navDate: filters.navDate !== "latest" && `截至 ${filters.navDate}`,
  };
  const chips = Object.entries(active).filter(([, text]) => text).map(([field, text]) => {
    const button = node("button", "button", `${text} ×`);
    button.type = "button";
    button.dataset.clearFilter = field;
    button.setAttribute("aria-label", `清除 ${text}`);
    return button;
  });
  const container = byId("selected-filters");
  container.replaceChildren(...chips);
  container.hidden = chips.length === 0;
  const note = byId("historical-date-note");
  note.hidden = filters.navDate === "latest";
  note.textContent = equityAsOfSelection()
    ? `净值截至 ${filters.navDate}。对账名单使用该日实际有净值的代表份额，资产和持仓各按实际报告期显示。`
    : `净值截至 ${filters.navDate}。资产和持仓按各自报告期显示。`;
}

function overviewReturnState() {
  try {
    return JSON.parse(sessionStorage.getItem(overviewReturnKey));
  } catch {
    return null;
  }
}

function listPosition() {
  return {top: window.scrollY, left: byId("fund-table-scroll").scrollLeft};
}

function restoreListLocation(rows) {
  byId("return-to-overview").hidden = filters.workspace === "all" || !overviewReturnState();
  const code = locatedCode;
  const position = pendingListPosition;
  pendingListPosition = null;
  locatedCode = "";
  if (!code && !position) return;
  const match = rows.find(row => row.dataset.fundCode === code);
  if (match) match.classList.add("located-fund-row");
  if (code) {
    const url = new URL(location.href);
    url.searchParams.delete("locate");
    history.replaceState(null, "", url);
  }
  requestAnimationFrame(() => {
    if (match) match.scrollIntoView({block: "center"});
    if (position) {
      if (Number.isFinite(position[1]) && position[1] >= 0) byId("fund-table-scroll").scrollLeft = position[1];
      window.scrollTo({ top: position[0], behavior: "instant" });
    }
  });
}

function syncTableScroll() {
  const top = byId("table-top-scroll");
  const scroller = byId("fund-table-scroll");
  const mobile = window.matchMedia("(max-width:620px)").matches;
  top.hidden = mobile || scroller.scrollWidth <= scroller.clientWidth + 1;
  byId("table-scroll-note").hidden = top.hidden && !mobile;
  if (!top.hidden) {
    top.firstElementChild.style.width = `${scroller.scrollWidth}px`;
    top.scrollLeft = scroller.scrollLeft;
  }
}

function setSortHeaders() {
  const target = filters.sort === "return" && filters.view === "all" && !snapshot?.apiUrl
    ? periods[filters.period][1] : filters.sort;
  for (const column of byId("sample-table").querySelectorAll("th[data-column]")) {
    const active = [...column.querySelectorAll("[data-sort]")].find(button => button.dataset.sort === target);
    for (const button of column.querySelectorAll("[data-sort]")) {
      button.classList.toggle("sort-active", button === active);
      button.setAttribute("aria-pressed", String(button === active));
      if (button.dataset.sortCaption) {
        button.textContent = `${button.dataset.sortCaption} ${button === active ? (filters.direction === "asc" ? "↑" : "↓") : "↕"}`;
      }
    }
    if (active) column.setAttribute("aria-sort", filters.direction === "asc" ? "ascending" : "descending");
    else column.removeAttribute("aria-sort");
  }
  const period = byId("sample-table").querySelector('[data-sort="return"]');
  if (period) period.textContent = `${periods[filters.period][0]}收益`;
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
  const groupCategories = workspaces[filters.workspace].categories;
  const category = filters.category || (groupCategories?.length === 1 ? groupCategories[0] : "");
  const unavailable = [
    ...(!category && (groupCategories?.length ?? 0) > 1 ? ["限量接口按单一基金分类查询，请先选择具体分类。"] : []),
    ...(filters.navDate !== "latest" || filters.scale ? ["当前限量接口仅支持最新份额记录及整段规模。可重置筛选后继续。"] : []),
    ...(filters.sort !== "default" && !sortKeys.includes(filters.sort) ? ["当前限量接口仅支持工具栏内的排序指标。"] : []),
  ];
  if (unavailable.length) {
    byId("sample-table").setAttribute("aria-busy", "false");
    byId("sample-count").textContent = "请选择限量查询条件。";
    byId("sample-rows").replaceChildren(spanCell(unavailable.join(""), tableColumns().length));
    byId("sample-query-error").hidden = true;
    byId("sample-basis").textContent = "";
    byId("visible-range").textContent = "";
    byId("page-status").textContent = "";
    byId("prev-page").disabled = true;
    byId("next-page").disabled = true;
    catalog.codes.clear();
    renderComparisonTray();
    saveFilters();
    return;
  }
  const parameters = {
    q: filters.query.trim(), category, pool: filters.pool, view: filters.basis === "shares" ? "share" : "product",
    period: ["1m", "3m", "1y"].includes(filters.period) ? periods[filters.period][1] : "ret1y",
    sort: filters.sort === "default" ? "return" : filters.sort, dir: filters.direction, page: Math.min(filters.page, 2500), limit: 25,
  };
  byId("sample-query-error").hidden = true;
  byId("sample-table").setAttribute("aria-busy", "true");
  byId("sample-count").textContent = "正在查询基金样本。";
  byId("visible-range").textContent = "";
  byId("page-status").textContent = "";
  byId("prev-page").disabled = true;
  byId("next-page").disabled = true;
  byId("sample-rows").replaceChildren(spanCell("稍候，正在读取结果。", tableColumns().length));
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
      const rows = data.rows.map(row => ({ data: row }));
      if (filters.level === "sector") rows.sort(compareRows);
      displaySamplePage(rows, data.total, data.poolTotal, data.page, data.limit);
    } catch (error) {
      if (controller.signal.aborted || source !== snapshot) return;
      byId("sample-count").textContent = "本次样本查询未完成。";
      byId("sample-rows").replaceChildren(spanCell("等待查询成功后显示基金数据。", tableColumns().length));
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
    for (const { key, format } of columns) {
      const value = row?.[key];
      const numeric = numericColumns.has(key) ? "numeric" : null;
      if (value instanceof Node) {
        const cell = node("td", numeric);
        cell.append(value);
        line.append(cell);
      } else {
        line.append(dataCell(formattedValue(value, format), numeric));
      }
    }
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

function scrollToCurrentAnchor() {
  if (!location.hash) return;
  const navigation = performance.getEntriesByType("navigation")[0];
  if (["reload", "back_forward"].includes(navigation?.type)) return;
  if (location.hash === "#samples" && new URLSearchParams(location.search).get("returnTo") !== "samples") {
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
    return;
  }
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
    const candidate = await loadSnapshot(controller.signal, { includeMarketExtensions: true });
    if (controller !== refreshController) return;
    const nextCatalog = makeCatalog(candidate.funds?.rows ?? [], candidate);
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
      if (!hasInitialListLocation) scrollToCurrentAnchor();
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
      byId("sample-rows").replaceChildren(spanCell("成功读取数据版本后会显示基金样本。", tableColumns().length));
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
  const links = [...(byId("site-nav")?.querySelectorAll("a[href^='#']") ?? [])];
  if (!links.length) return;
  const limit = (document.querySelector(".workbench-header, .topbar")?.getBoundingClientRect().bottom ?? 0) + 42;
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

function renderSearchResults(input, menu, scoped = false) {
  clearTimeout(headerDelay);
  headerController?.abort();
  const current = snapshot;
  const query = input.value.trim();
  menu.hidden = true;
  menu.replaceChildren();
  input.setAttribute("aria-expanded", "false");
  if (!current || !query) return;
  const controller = new AbortController();
  headerController = controller;
  const lower = query.toLocaleLowerCase("zh-CN");
  const publish = rows => {
    if (controller.signal.aborted || current !== snapshot) return;
    const top = [...rows].sort((a, b) => {
      const score = row => row.code.toLowerCase() === lower ? 0 : row.code.toLowerCase().startsWith(lower) ? 1
        : String(row.name ?? "").toLowerCase().startsWith(lower) ? 2 : 3;
      return score(a) - score(b) || names.compare(a.name ?? a.code, b.name ?? b.code);
    }).slice(0, 8);
    menu.replaceChildren(...(top.length ? top.map(row => {
      const link = node("a", "fund-search-result");
      link.href = fundDetailLink(row.code, filters, location.search);
      link.dataset.code = row.code;
      link.setAttribute("role", "option");
      link.setAttribute("aria-selected", "false");
      link.append(node("span", null, row.name || row.code), node("small", null, row.code));
      return link;
    }) : [node("p", "empty", "没有匹配的基金份额。") ]));
    menu.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  if (!current.apiUrl) {
    const items = scoped ? catalog[filters.pool].shares : catalog.all.shares;
    const candidates = items.filter(({ search, data }) => search.includes(lower)
      && (!scoped || workspaceContains(filters.workspace, data.category) && (!filters.category || data.category === filters.category)))
      .map(({ data }) => data);
    publish(candidates);
    return;
  }
  headerDelay = setTimeout(async () => {
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      const result = await queryFunds(current, { q: query.slice(0, 64), pool: scoped ? filters.pool : "all",
        category: scoped ? filters.category : "", view: "share", limit: 25, page: 1 }, signal);
      publish(result.rows);
    } catch (error) {
      if (!controller.signal.aborted) {
        menu.replaceChildren(node("p", "empty", requestError(error)));
        menu.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }
    }
  }, 240);
}

function setupSearch(input, menu, scoped = false) {
  const dismiss = () => {
    if (menu.hidden) return;
    clearTimeout(headerDelay);
    headerController?.abort();
    menu.hidden = true;
    input.setAttribute("aria-expanded", "false");
  };
  const update = event => { if (!event.isComposing) renderSearchResults(input, menu, scoped); };
  input.addEventListener("input", update);
  input.addEventListener("compositionend", update);
  input.addEventListener("focus", update);
  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape" || event.key === "Tab") dismiss();
    const first = menu.hidden ? null : menu.querySelector("a");
    if (event.key === "ArrowDown" && first) { event.preventDefault(); first.focus(); }
    if (event.key === "Enter" && first) { event.preventDefault(); first.click(); }
  });
  menu.addEventListener("keydown", event => {
    const choices = [...menu.querySelectorAll("a")];
    if (event.key === "Escape") { input.focus(); dismiss(); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = choices.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
      (choices[next] || input).focus();
    }
  });
  menu.addEventListener("click", event => {
    const link = event.target.closest("a[data-code]");
    if (link) link.href = fundDetailLink(link.dataset.code, filters, location.search, listPosition());
  });
  document.addEventListener("click", event => { if (event.target !== input && !menu.contains(event.target)) dismiss(); });
  return dismiss;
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
  const toolbar = byId("sample-filters");
  const table = byId("sample-table");
  const topScroll = byId("table-top-scroll");
  const tableScroll = byId("fund-table-scroll");
  const desktopTable = window.matchMedia("(min-width: 901px)");
  let headerShift = 0;
  let scrollbarShift = 0;
  let pendingFrame = false;
  function scheduleListPosition() {
    if (pendingFrame) return;
    pendingFrame = true;
    requestAnimationFrame(() => {
      pendingFrame = false;
      markCurrentSection();
      const head = table.tHead;
      const headerBox = head.getBoundingClientRect();
      const naturalTop = headerBox.top - headerShift;
      const moveScrollbar = desktopTable.matches && !topScroll.hidden;
      const scrollbarTop = moveScrollbar ? topScroll.getBoundingClientRect().top - scrollbarShift : naturalTop;
      const groupTop = Math.min(naturalTop, scrollbarTop);
      const maxShift = Math.max(0, table.getBoundingClientRect().bottom - headerBox.height - naturalTop);
      headerShift = desktopTable.matches ? Math.min(maxShift, Math.max(0, toolbar.getBoundingClientRect().bottom - groupTop)) : 0;
      scrollbarShift = moveScrollbar ? headerShift : 0;
      head.style.transform = headerShift ? `translateY(${headerShift}px)` : "";
      topScroll.style.transform = scrollbarShift ? `translateY(${scrollbarShift}px)` : "";
    });
  }
  window.addEventListener("scroll", scheduleListPosition, { passive: true });
  window.addEventListener("resize", scheduleListPosition, { passive: true });
  window.addEventListener("resize", syncTableScroll);
  const listResize = new ResizeObserver(scheduleListPosition);
  for (const item of [toolbar, table, topScroll]) listResize.observe(item);
  window.addEventListener("hashchange", markCurrentSection);
  window.addEventListener("popstate", () => {
    Object.assign(filters, readWorkspace(location.search));
    if (snapshot) {
      renderOverview();
      syncFilters();
      renderSamples();
    }
  });
  byId("market-tabs")?.addEventListener("click", event => {
    const target = event.target.closest("[data-market-category]");
    if (!target || !Object.hasOwn(workspaces, target.dataset.marketCategory)) return;
    event.preventDefault();
    const workspace = target.dataset.marketCategory;
    if (workspace === filters.workspace) return;
    const atList = location.hash === "#samples";
    carriedMarketQuery = "";
    Object.assign(filters, { workspace, category: "", query: "", view: atList ? filters.view : defaultSampleView(workspace), page: 1,
      sort: "default", weightName: "", direction: "desc", hiddenColumns: [] });
    showAllCategories = false;
    if (!snapshot) { saveFilters(); return; }
    renderOverview();
    syncFilters();
    renderSamples();
    if (atList) byId("samples").scrollIntoView({block: "start"});
    else window.location.hash = "overview";
  });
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
  byId("mobile-filter-toggle").addEventListener("click", event => {
    const open = byId("sample-filters").classList.toggle("mobile-filters-open");
    event.currentTarget.setAttribute("aria-expanded", String(open));
  });
  byId("mobile-list-sort").addEventListener("change", event => {
    if (event.target.value === "classification") return;
    const [sort, direction] = event.target.value.split(":");
    Object.assign(filters, {sort: sort || "default", direction: direction || "desc", weightName: "", page: 1});
    syncWeightSort();
    renderSamples();
  });
  function applySearch(event) {
    if (event.isComposing) return;
    Object.assign(filters, { query: event.target.value, page: 1 });
    renderSamples(true);
  }
  const marketSearch = byId("market-fund-search");
  setupSearch(marketSearch, byId("market-fund-results"), true);
  marketSearch.addEventListener("input", applySearch);
  marketSearch.addEventListener("compositionend", applySearch);
  marketSearch.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    renderSamples();
    window.location.hash = "samples";
  });
  const headerSearch = byId("header-fund-search");
  const headerMenu = byId("header-fund-results");
  if (headerSearch && headerMenu) {
    const dismiss = setupSearch(headerSearch, headerMenu);
    byId("clear-header-search").addEventListener("click", () => {
      headerSearch.value = "";
      headerSearch.focus({ preventScroll: true });
      dismiss();
    });
    headerSearch.addEventListener("keydown", event => {
      if (!event.defaultPrevented && !event.isComposing && event.key === "Enter") {
        event.preventDefault();
        applySearch(event);
        dismiss();
        window.location.hash = "samples";
        marketSearch.focus({ preventScroll: true });
      }
    });
  }
  for (const [id, field] of [["fund-category", "category"], ["fund-period", "period"], ["fund-page-size", "size"],
    ["fund-sort-metric", "sort"], ["fund-sort-direction", "direction"], ["fund-min-return", "minReturn"],
    ["fund-max-drawdown", "maxDrawdown"], ["fund-age", "age"], ["fund-data-range", "dataRange"]]) {
    byId(id).addEventListener("change", event => {
      if (!event.target.validity.valid) return;
      if (field === "sort") filters.weightName = "";
      Object.assign(filters, { [field]: field === "size" ? Number(event.target.value) : event.target.value, page: 1 });
      if (field === "sort" || field === "direction") syncWeightSort();
      if (field === "category" && filters.workspace === "mixed-bond") renderMarketContext();
      renderSamples();
    });
  }
  byId("fund-pool").addEventListener("change", event => {
    if (!snapshot) return;
    Object.assign(filters, { pool: event.target.value, page: 1 });
    syncFilters();
    renderSamples();
  });
  byId("sample-views")?.addEventListener("click", event => {
    const target = event.target.closest("[data-metric-view]");
    if (!target || !Object.hasOwn(sampleViews, target.dataset.metricView)) return;
    Object.assign(filters, { view: target.dataset.metricView, page: 1, hiddenColumns: [], sort: "default", weightName: "", direction: "desc" });
    syncFilters();
    renderSamples();
  });
  byId("fund-industry-view").addEventListener("click", event => {
    const level = event.target.closest("[data-industry]")?.dataset.industry;
    if (!Object.hasOwn(industryLevels, level)) return;
    Object.assign(filters, { industryView: level, page: 1, industrySortLevel: level === "sector" ? filters.industrySortLevel : level });
    syncFilters();
    renderSamples();
  });
  byId("industry-sort-level").addEventListener("change", event => {
    const level = event.target.value;
    Object.assign(filters, { industrySortLevel: level, industryView: level, page: 1 });
    if (filters.weightLevel !== "sector") Object.assign(filters, { weightName: "", weightLevel: level, sort: "default", direction: "desc" });
    syncFilters(); renderSamples();
  });
  for (const type of ["sector", "industry"]) {
    byId(`${type}-sort-name`).addEventListener("change", event => {
      const level = type === "sector" ? "sector" : filters.industrySortLevel;
      Object.assign(filters, { weightLevel: level, industryView: level, weightName: event.target.value,
        sort: event.target.value ? "industry" : "default", direction: "desc", page: 1 });
      syncFilters(); renderSamples();
    });
    byId(`${type}-sort-direction`).addEventListener("click", () => {
      if (filters.sort !== "industry" || !filters.weightName) return;
      if (filters.direction === "desc") filters.direction = "asc";
      else Object.assign(filters, { weightName: "", sort: "default", direction: "desc" });
      filters.page = 1;
      syncWeightSort(); renderSamples();
    });
  }
  byId("fund-column-periods").addEventListener("click", event => {
    const value = event.target.closest("[data-column-period]")?.dataset.columnPeriod;
    if (!value) return;
    filters.listPeriod = value;
    renderSamples();
  });
  byId("fund-column-choices").addEventListener("change", event => {
    const {value, checked} = event.target;
    if (checked) filters.hiddenColumns = filters.hiddenColumns.filter(column => column !== value);
    else if (!filters.hiddenColumns.includes(value)) filters.hiddenColumns.push(value);
    renderSamples();
  });
  byId("fund-reset-columns").addEventListener("click", () => {
    Object.assign(filters, {hiddenColumns: [], listPeriod: "short"});
    renderSamples();
  });
  for (const id of ["fund-assets-range", "fund-joint-assets"]) {
    byId(id).addEventListener("change", event => {
      const scale = event.target.value;
      if (!Object.hasOwn(scales, scale)) return;
      Object.assign(filters, { scale, page: 1 });
      renderSamples();
    });
  }
  byId("fund-nav-date")?.addEventListener("change", event => {
    if (!event.target.validity.valid) {
      syncListControls();
      return;
    }
    const navDate = event.target.value;
    Object.assign(filters, { navDate: validDate(navDate) && navDate !== event.target.max ? navDate : "latest", page: 1 });
    renderMarketContext();
    renderSamples();
  });
  byId("reset-nav-date").addEventListener("click", () => {
    filters.navDate = "latest";
    filters.page = 1;
    renderMarketContext();
    renderSamples();
    byId("fund-nav-date").focus({preventScroll: true});
  });
  byId("clear-joint-filter").addEventListener("click", () => {
    Object.assign(filters, {minReturn: "", maxDrawdown: "", page: 1});
    syncFilters();
    renderSamples();
  });
  byId("selected-filters").addEventListener("click", event => {
    const field = event.target.closest("[data-clear-filter]")?.dataset.clearFilter;
    if (!field) return;
    const defaults = {pool: "current", navDate: "latest"};
    filters[field] = defaults[field] || "";
    if (field === "weightName") Object.assign(filters, {sort: "default", direction: "desc"});
    filters.page = 1;
    syncFilters();
    if (field === "navDate") renderMarketContext();
    renderSamples();
    (byId("selected-filters").querySelector("button") || byId("more-filters").querySelector("summary")).focus({preventScroll: true});
  });
  byId("fund-group-level")?.addEventListener("change", event => {
    Object.assign(filters, { level: event.target.value === "sector" ? "sector" : "fund", page: 1 });
    renderSamples();
  });
  byId("fund-subtypes")?.addEventListener("click", event => {
    const target = event.target.closest("[data-subtype]");
    if (!target) return;
    Object.assign(filters, { category: target.dataset.subtype, page: 1 });
    syncFilters();
    if (filters.workspace === "mixed-bond") renderMarketContext();
    renderSamples();
    [...byId("fund-subtypes").querySelectorAll("button")].find(button => button.dataset.subtype === filters.category)?.focus();
  });
  byId("reset-filter").addEventListener("click", () => {
    const workspace = filters.workspace;
    Object.assign(filters, readWorkspace(`category=${workspace}`));
    carriedMarketQuery = "";
    syncFilters();
    renderMarketContext();
    renderSamples();
  });
  byId("sample-table").addEventListener("click", event => {
    if (event.target.closest("[data-open-weight-sort]")) {
      byId("more-filters").open = true;
      byId("industry-sort-name").focus({preventScroll: true});
      return;
    }
    const target = event.target.closest("[data-sort]");
    if (!target) return;
    const key = target.dataset.sort;
    const repeated = filters.sort === key;
    const next = repeated && filters.direction === "asc" ? "default" : key;
    const direction = repeated && next !== "default" ? "asc" : "desc";
    Object.assign(filters, { sort: next, direction, weightName: "", page: 1 });
    byId("fund-sort-direction").value = direction;
    byId("fund-sort-metric").value = sortKeys.includes(next) ? next : "default";
    syncWeightSort();
    renderSamples();
    byId("sample-table").querySelector(`[data-sort="${key}"]`)?.focus({ preventScroll: true });
  });
  const toolbarDetails = [...byId("sample-filters").querySelectorAll(".toolbar-detail")];
  for (const detail of toolbarDetails) {
    detail.addEventListener("toggle", () => {
      if (!detail.open) return;
      for (const other of toolbarDetails) if (other !== detail) other.open = false;
    });
  }
  document.addEventListener("click", event => {
    if (!event.target.closest(".toolbar-detail,[data-open-weight-sort]")) for (const detail of toolbarDetails) detail.open = false;
  });
  byId("sample-filters").addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const details = event.target.closest("details[open]");
    if (details) {
      details.open = false;
      details.querySelector("summary")?.focus();
    }
  });
  const sortHelp = byId("sort-help-trigger");
  const sortRules = byId("sort-rules-tooltip");
  const sortHelpBox = sortHelp.parentElement;
  let pinnedSortHelp = false;
  let hoveringSortHelp = false;
  const showSortHelp = open => {
    sortRules.hidden = !open;
    sortHelp.setAttribute("aria-expanded", String(open));
    if (!open) pinnedSortHelp = false;
  };
  sortHelpBox.addEventListener("pointerenter", event => {
    if (event.pointerType === "touch") return;
    hoveringSortHelp = true;
    showSortHelp(true);
  });
  sortHelpBox.addEventListener("pointerleave", () => {
    hoveringSortHelp = false;
    if (!pinnedSortHelp && document.activeElement !== sortHelp) showSortHelp(false);
  });
  sortHelp.addEventListener("focus", () => showSortHelp(true));
  sortHelp.addEventListener("blur", () => { if (!pinnedSortHelp && !hoveringSortHelp) showSortHelp(false); });
  sortHelp.addEventListener("click", () => showSortHelp(pinnedSortHelp = !pinnedSortHelp));
  document.addEventListener("click", event => { if (!sortHelpBox.contains(event.target)) showSortHelp(false); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") showSortHelp(false); });
  byId("return-to-overview").addEventListener("click", () => {
    const origin = overviewReturnState();
    if (!origin) return;
    try { sessionStorage.removeItem(overviewReturnKey); } catch { /* return still works */ }
    const query = new URLSearchParams(origin.search);
    query.set("returnTo", "samples");
    query.set("scroll", origin.top);
    query.set("scrollLeft", origin.left);
    location.assign(`./index.html?${query}#samples`);
  });
  byId("sample-rows").addEventListener("click", event => {
    const button = event.target.closest(".mobile-card-toggle");
    if (button) {
      const expanded = button.closest("tr").classList.toggle("mobile-expanded");
      button.setAttribute("aria-expanded", String(expanded));
      button.setAttribute("aria-label", expanded ? "收起更多指标" : "展开更多指标");
      button.textContent = expanded ? "收起" : "更多";
      return;
    }
    const locate = event.target.closest("[data-locate-code]");
    if (locate) {
      try {
        sessionStorage.setItem(overviewReturnKey, JSON.stringify({search: location.search, ...listPosition()}));
      } catch { /* the target link still works */ }
      const query = workspaceParameters({...filters, workspace: locate.dataset.locateWorkspace, category: "", query: "", page: 1,
        scale: "", age: "", dataRange: "", weightName: ""}, location.search);
      query.set("locate", locate.dataset.locateCode);
      query.set("returnTo", "samples");
      locate.href = `./index.html?${query}#samples`;
      return;
    }
    const fund = event.target.closest("a[data-code]");
    if (fund) fund.href = fundDetailLink(fund.dataset.code, filters, location.search, listPosition());
  });
  topScroll.addEventListener("scroll", () => { if (!topScroll.hidden) tableScroll.scrollLeft = topScroll.scrollLeft; });
  tableScroll.addEventListener("scroll", () => { if (!topScroll.hidden) topScroll.scrollLeft = tableScroll.scrollLeft; });
  byId("prev-page").addEventListener("click", () => { filters.page--; renderSamples(); });
  byId("next-page").addEventListener("click", () => { filters.page++; renderSamples(); });
  const jump = byId("jump-number");
  function jumpToPage() {
    const requested = Number(jump?.value);
    if (!Number.isSafeInteger(requested) || requested < 1) return;
    const pages = Number(jump.max);
    filters.page = pages > 0 ? Math.min(pages, requested) : requested;
    renderSamples();
  }
  byId("jump-page")?.addEventListener("click", jumpToPage);
  jump?.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); jumpToPage(); } });
  byId("sample-query-retry").addEventListener("click", () => renderSamples());
  byId("sample-rows").addEventListener("change", event => {
    const code = event.target.dataset.compareCode;
    if (!code) return;
    const row = catalog.codes.get(code);
    if (row && event.target.checked && selectedFunds.size < comparisonLimit) selectedFunds.set(code, row);
    if (!event.target.checked) selectedFunds.delete(code);
    renderComparisonTray();
    saveFilters();
  });
  byId("comparison-list").addEventListener("click", event => {
    const code = event.target.dataset.removeCode;
    if (!code) return;
    selectedFunds.delete(code);
    renderComparisonTray();
    saveFilters();
    (byId("comparison-list").querySelector("button") || marketSearch).focus({ preventScroll: true });
  });
  byId("comparison-clear").addEventListener("click", () => {
    selectedFunds.clear();
    renderComparisonTray();
    saveFilters();
    marketSearch.focus({ preventScroll: true });
  });
  byId("comparison-open").addEventListener("click", openComparison);
  byId("reload-data").addEventListener("click", refreshData);
}

const legacyFund = new URLSearchParams(location.search).get("fund");
if (legacyFund) location.replace(fundDetailLink(legacyFund, filters, location.search));
else {
  setupEvents();
  void refreshData();
}
