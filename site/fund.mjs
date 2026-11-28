import { loadProfile, loadSnapshot, queryFunds } from "./data.mjs";
import { mountNavChart } from "./chart.mjs";
import { readWorkspace, workspaceContains, workspaces } from "./workspace.mjs";

const codePattern = /^[A-Z0-9!._-]{1,30}$/;
const empty = "—";
const assetFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const detailFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pointChangeFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const modeNames = { local: "本地研究快照", query: "线上数据版本", approved: "已发布数据版本", demo: "链路演示" };
const timingLabels = new Set(["报告期", "报告期末", "披露久期报告期", "对比报告期", "实际估计日", "估计日", "模型估计日", "模型日期", "回归区间", "估计区间", "样本估计区间", "计算区间", "财报区间"]);
const bondTypes = ["国债", "金融债", "企业债等", "可转债", "央票", "资产支持证券", "同业存单", "其他债券", "地方政府债"];
const performanceKeys = [
  ["ret1m", "近一月收益"], ["ret3m", "近三月收益"], ["ret1y", "近一年收益"],
  ["vol1y", "近一年年化波动"], ["mdd1y", "近一年最大回撤"],
];

export function safeListUrl(list, detailUrl) {
  const index = new URL("./index.html#samples", detailUrl);
  let value = list?.trim();
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/)|\\/i.test(value)) return index;
  if (value.startsWith("?")) value = `./index.html${value}`;
  else if (/^[a-z][a-z0-9_-]*=/i.test(value)) value = `./index.html?${value}`;
  try {
    const target = new URL(value, index);
    if (target.origin !== index.origin || target.pathname !== index.pathname || target.username || target.password) return index;
    target.searchParams.delete("fund");
    if (!target.hash) target.hash = "samples";
    return target;
  } catch {
    return index;
  }
}

export async function findFund(snapshot, code, signal) {
  if (snapshot.apiUrl) {
    const { rows } = await queryFunds(snapshot, { code }, signal);
    return rows[0];
  }
  return snapshot.funds.rows.find(row => row.code.toUpperCase() === code);
}

export function fundAssets(row, disclosure) {
  const latest = disclosure && /^\d{4}-\d{2}-\d{2}$/.test(disclosure.asOf) && Number.isFinite(disclosure.assetsCny)
    && (!row.assetsReportDate || disclosure.asOf >= row.assetsReportDate);
  return latest ? { value: disclosure.assetsCny, asOf: disclosure.asOf } : { value: row.assetsCny, asOf: row.assetsReportDate };
}

function amount(value) {
  return Number.isFinite(value) ? `${assetFormat.format(value / 1e8)} 亿元` : empty;
}

function detail(value, unit) {
  return Number.isFinite(value) ? `${detailFormat.format(value)}${unit}` : empty;
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content != null) node.textContent = String(content);
  return node;
}

function byId(id) {
  return document.getElementById(id);
}

function definitions(container, items) {
  container.replaceChildren(...items.map(([label, value]) => {
    const row = element("div");
    row.append(element("dt", null, label), element("dd", null, value ?? empty));
    return row;
  }));
}

function status(message, state = "loading", canRetry = false) {
  const banner = byId("fund-state");
  banner.hidden = !message;
  banner.dataset.state = state;
  byId("fund-message").textContent = message;
  byId("fund-retry").hidden = !canRetry;
}

function errorText(error) {
  if (error.status === 403) return "当前站点未获查询授权。";
  if (error.status === 404) return "当前发布版本没有对应的基金画像。";
  if (error.status === 409) return "数据版本已切换，重新读取会加载最新版本。";
  if (error.status === 429) {
    const seconds = Math.ceil((error.retryAt - Date.now()) / 1000);
    return seconds > 0 ? `查询频率已达上限，请在 ${seconds} 秒后重试。` : "查询频率已达上限，请稍后重试。";
  }
  if (["AbortError", "TimeoutError"].includes(error.name)) return "本次读取超时，请稍后重试。";
  if (error instanceof TypeError) return "无法连接基金数据服务，请稍后重试。";
  return `${error.message}。`;
}

function renderMetrics(row, profileMetrics = {}) {
  for (const id of ["fund-metrics", "fund-performance-metrics"]) {
    byId(id).replaceChildren(...performanceKeys.map(([key, label]) => {
      const value = Number.isFinite(profileMetrics[key]) ? profileMetrics[key] : row[key];
      const card = element("div", "metric-card");
      card.append(element("span", null, label), element("strong", null, Number.isFinite(value) ? percentFormat.format(value) : empty));
      return card;
    }));
  }
}

export function fundWorkspace(category) {
  return Object.keys(workspaces).find(key => key !== "all" && workspaceContains(key, category)) || "all";
}

function setMarketNavigation(workspace, context) {
  for (const link of byId("fund-market-nav").querySelectorAll("[data-market-category]")) {
    if (link.dataset.marketCategory === workspace) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  byId("fund-market-context").textContent = context;
}

function renderFund(row, manifest, disclosure) {
  const name = row.name || row.code;
  const assets = fundAssets(row, disclosure);
  document.title = `${name} · 基金详情`;
  byId("fund-name").textContent = name;
  const context = byId("fund-context");
  const marker = element("span", "fund-life-status", typeof row.active !== "boolean" ? "基金份额" : row.active ? "存续" : "历史目录");
  context.replaceChildren(marker, element("span", "fund-share-code", row.code), element("span", null, row.category || "暂无基金分类"));
  context.hidden = false;
  setMarketNavigation(fundWorkspace(row.category), [row.code, row.category].filter(Boolean).join(" · "));
  const facts = byId("fund-head-facts");
  definitions(facts, [
    ["基金管理人", row.company || empty], ["份额最新净值日", row.navDate || empty],
    ["产品净资产", amount(assets.value)], ["净资产报告期", assets.asOf || empty],
  ]);
  facts.hidden = false;
  definitions(byId("fund-identity"), [
    ["份额代码", row.code], ["基金分类", row.category || empty], ["产品类型", row.type || empty],
    ["基金管理人", row.company || empty], ["成立日期", row.established || empty],
    ["份额状态", typeof row.active !== "boolean" ? empty : row.active ? "存续" : "历史目录"],
    ["资产杠杆", detail(disclosure?.leverage, " 倍")], ["杠杆报告期", Number.isFinite(disclosure?.leverage) ? disclosure.asOf : empty],
    ["披露反推久期", detail(disclosure?.disclosedDuration, " 年")], ["披露久期报告期", disclosure?.disclosedDurationDate || empty],
  ]);
  definitions(byId("fund-dates"), [
    ["份额最新净值日", row.navDate || empty],
    ["净资产报告期", assets.asOf || empty],
    [modeNames[manifest.mode] || "数据版本", manifest.releaseId],
  ]);
  renderMetrics(row);
  byId("fund-data").hidden = false;
}

function studyValue(value) {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return assetFormat.format(value);
  if (typeof value === "boolean") return value ? "是" : "否";
  if (Array.isArray(value)) return value.filter(item => typeof item === "string").join("、") || empty;
  return empty;
}

function renderStudyCards(target, studies, bondTable, emptyText) {
  const cards = [];
  for (const study of Array.isArray(studies) ? studies : []) {
    if (!Array.isArray(study?.items)) continue;
    const items = study.items.filter(item => typeof item?.label === "string" && item.label).map(item => [item.label, studyValue(item.value)]);
    if (!items.length) continue;
    const card = element("article", "panel fund-study-card");
    card.append(element("h3", null, study.title || "研究结果"));
    const dates = items.filter(([label]) => timingLabels.has(label));
    if (dates.length) {
      const timeline = element("dl", "fund-meta fund-study-time");
      definitions(timeline, dates);
      card.append(timeline);
    }
    const fields = element("dl", "fund-meta");
    definitions(fields, items.filter(([label]) => !timingLabels.has(label)));
    card.append(fields);
    cards.push(card);
  }
  if (bondTable) cards.unshift(bondTable);
  target.replaceChildren(...(cards.length ? cards : [element("p", "panel empty fund-study-empty", emptyText)]));
}

function disclosureStudies(disclosure) {
  if (!disclosure) return [];
  const items = [];
  if (disclosure.asOf && (Number.isFinite(disclosure.assetsCny) || Number.isFinite(disclosure.leverage))) {
    items.push({ id: "report-asset-allocation", title: "季度净资产与杠杆", items: [
      { label: "报告期末", value: disclosure.asOf }, { label: "产品净资产", value: amount(disclosure.assetsCny) },
      { label: "资产杠杆（总资产÷净资产）", value: detail(disclosure.leverage, " 倍") },
      { label: "口径与来源", value: "课题 3 已核 Choice 季度资产配置。" },
    ] });
  }
  if (disclosure.disclosedDurationDate && Number.isFinite(disclosure.disclosedDuration)) {
    items.push({ id: "report-disclosed-duration", title: "财报披露反推久期", items: [
      { label: "披露久期报告期", value: disclosure.disclosedDurationDate },
      { label: "披露反推久期", value: detail(disclosure.disclosedDuration, " 年") },
      { label: "口径与来源", value: "课题 3 依据该期基金财报的利率敏感性披露反推。" },
    ] });
  }
  return items;
}

function weightMap(rows) {
  return new Map((Array.isArray(rows) ? rows : []).filter(row => typeof row?.name === "string" && Number.isFinite(row.value)).map(row => [row.name, row.value]));
}

function bondDisclosureTable(disclosure) {
  const weights = weightMap(disclosure?.bondWeights);
  if (!disclosure?.asOf || !weights.size) return null;
  const changes = weightMap(disclosure.change?.bondWeights);
  const card = element("article", "panel fund-study-card fund-bond-disclosure");
  const dateList = element("dl", "fund-meta fund-study-time");
  definitions(dateList, [["券种报告期", disclosure.asOf], ["对比报告期", disclosure.priorAsOf || empty]]);
  const scroller = element("div", "table-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("aria-label", "券种披露结果，可横向滚动");
  scroller.setAttribute("role", "region");
  const table = element("table", "research-table fund-bond-table");
  const header = element("thead");
  const labels = element("tr");
  for (const [index, label] of ["券种", "占当期基金净资产", "较上期变化（百分点）"].entries()) {
    const heading = element("th", index ? "numeric" : null, label);
    heading.scope = "col";
    labels.append(heading);
  }
  header.append(labels);
  const body = element("tbody");
  for (const name of new Set([...bondTypes, ...weights.keys()])) {
    const row = element("tr");
    const caption = element("th", null, name);
    caption.scope = "row";
    row.append(caption,
      element("td", "numeric", weights.has(name) ? percentFormat.format(weights.get(name)) : empty),
      element("td", "numeric", changes.has(name) ? pointChangeFormat.format(changes.get(name) * 100) : empty));
    body.append(row);
  }
  table.append(header, body);
  scroller.append(table);
  card.append(element("h3", null, "基金定期报告券种配置"), dateList, scroller, element("p", "fund-disclosure-note",
    `比例为券种金额除以同报告期基金净资产。缺失显示为 —。${disclosure.completeBondWeights ? "已核八个券种科目与债券市值合计闭合。" : "八个券种科目与债券市值合计的闭合状态未获确认。逐项展示已有数据。"}`));
  return card;
}

function studyGroup(study) {
  const id = study?.id || "";
  if (/allocation|industry/.test(id)) return "allocation";
  if (/duration|bond-structure|bond-type|security-type/.test(id)) return "bond-structure";
  if (/correlation/.test(id)) return "correlation";
  if (/attribution|financial/.test(id)) return "attribution";
  if (/announcement|notice/.test(id)) return "announcements";
  return null;
}

function renderStudies(studies, disclosure, emptyText) {
  const list = [...disclosureStudies(disclosure), ...(Array.isArray(studies) ? studies : [])];
  const missing = "当前数据版本暂无该份额的对应指标。";
  renderStudyCards(byId("fund-study-cards"), list, bondDisclosureTable(disclosure), emptyText || missing);
  for (const target of document.querySelectorAll("[data-studies]")) {
    const group = target.dataset.studies;
    const coverageMessage = { announcements: "当前数据版本暂无该份额的公告原文或原文链接。", correlation: "当前数据版本暂无该份额的相关性分析结果。" }[group];
    renderStudyCards(target, list.filter(study => studyGroup(study) === group), group === "bond-structure" ? bondDisclosureTable(disclosure) : null,
      emptyText || coverageMessage || missing);
  }
}

function showProfileText(chartText, studyText, disclosure) {
  byId("fund-curve").replaceChildren(element("p", "empty", chartText));
  renderStudies([], disclosure, studyText);
}

function setupTabs() {
  const tablist = document.querySelector(".fund-nav");
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];

  function select(tab, updateUrl) {
    for (const item of tabs) {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      byId(item.getAttribute("aria-controls")).hidden = !active;
    }
    const chart = byId("fund-nav-chart");
    const chartSlot = byId(tab.id === "tab-performance" ? "fund-performance-chart" : "fund-overview-chart");
    if (chart.parentElement !== chartSlot) chartSlot.prepend(chart);
    if (updateUrl) {
      const anchor = new URL(location.href);
      anchor.hash = tab.getAttribute("aria-controls");
      history.replaceState(null, "", anchor);
    }
  }

  function followHash() {
    const target = byId(location.hash.slice(1));
    const panel = target?.closest('[role="tabpanel"]');
    select(tabs.find(item => item.getAttribute("aria-controls") === panel?.id) || tabs[0], false);
  }

  tablist.addEventListener("click", event => {
    const current = event.target.closest('[role="tab"]');
    if (current) select(current, true);
  });
  tablist.addEventListener("keydown", event => {
    const current = tabs.indexOf(event.target);
    if (current < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
      : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    select(tabs[index], true);
    tabs[index].focus();
  });
  window.addEventListener("hashchange", followHash);
  followHash();
}

function launch() {
  const url = new URL(location.href);
  const code = (url.searchParams.get("code") || "").trim().toUpperCase();
  const back = safeListUrl(url.searchParams.get("list"), url);
  byId("back-to-list").href = back.href;
  const originWorkspace = readWorkspace(back.search).workspace;
  setMarketNavigation(originWorkspace, codePattern.test(code) ? code : "");
  try {
    document.documentElement.dataset.theme = localStorage.getItem("fund-research-theme") === "dark" ? "dark" : "light";
  } catch { /* The default theme works without storage. */ }
  setupTabs();
  let disposeChart;
  let loading = false;

  async function load() {
    if (loading) return;
    if (!codePattern.test(code)) {
      byId("fund-name").textContent = "基金链接不可用";
      status(code ? "链接中的份额代码格式有误，请从基金列表打开。" : "链接缺少份额代码，请从基金列表打开。", "empty");
      return;
    }
    loading = true;
    const retry = byId("fund-retry");
    retry.disabled = true;
    const profileRoot = byId("fund-data");
    profileRoot.setAttribute("aria-busy", "true");
    disposeChart?.();
    disposeChart = undefined;
    status("正在读取基金资料。");
    let shown = false;
    let disclosure;
    try {
      const signal = AbortSignal.timeout(30000);
      const snapshot = await loadSnapshot(signal);
      const row = await findFund(snapshot, code, signal);
      if (!row) {
        byId("fund-name").textContent = "当前版本未收录该份额";
        profileRoot.hidden = true;
        byId("fund-context").hidden = true;
        byId("fund-head-facts").hidden = true;
        setMarketNavigation(originWorkspace, code);
        status(`未找到份额 ${code}。可以返回列表搜索基金名称或代码。`, "empty");
        return;
      }
      const disclosures = snapshot.marketContext?.disclosures;
      disclosure = disclosures && Object.hasOwn(disclosures, row.code) ? disclosures[row.code] : null;
      renderFund(row, snapshot.manifest, disclosure);
      shown = true;
      if (!row.profile) {
        showProfileText("当前发布版本没有该份额的净值历史可供绘图。", undefined, disclosure);
        status("");
        return;
      }
      showProfileText("正在读取净值历史。", "正在读取研究指标。", disclosure);
      status("");
      const profile = await loadProfile(snapshot, row.profile, row.code);
      const chart = byId("fund-curve");
      chart.replaceChildren();
      disposeChart = mountNavChart(chart, profile.nav, profile.navBasis);
      renderMetrics(row, profile.metrics || {});
      renderStudies(profile.research, disclosure);
    } catch (error) {
      if (shown) showProfileText("本次净值历史读取未完成。", "本次研究指标读取未完成。", disclosure);
      else if (profileRoot.hidden) byId("fund-name").textContent = "基金资料暂不可用";
      status(errorText(error), "error", true);
    } finally {
      retry.disabled = false;
      loading = false;
      profileRoot.setAttribute("aria-busy", "false");
    }
  }

  byId("fund-retry").addEventListener("click", load);
  void load().then(() => {
    const target = byId(url.hash.slice(1));
    if (target && !target.closest("[hidden]")) target.scrollIntoView({ block: "start" });
  });
}

if (typeof document !== "undefined") launch();
