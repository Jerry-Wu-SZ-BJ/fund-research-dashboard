import { loadProfile, loadSnapshot, queryFunds } from "./data.mjs";
import { dailyPoints, mountNavChart } from "./chart.mjs?v=20261128.6";
import { renderPerformanceResearch } from "./fund-performance.mjs?v=20261128.6";
import { selectionPanel } from "./fund-selection.mjs";
import { campisiPanel } from "./fund-attribution.mjs";
import { evaluationPanel } from "./fund-evaluation.mjs?v=20261128.4";
import { holdingsPanel } from "./fund-holdings.mjs?v=20261129.6";
import { announcementsPanel } from "./fund-documents.mjs?v=20261128.5";
import { trackingPanel } from "./fund-tracking.mjs?v=20261128.6";
import { fundInvestmentsPanel } from "./fund-funds.mjs?v=20261128.6";
import { allocationPanel } from "./fund-allocation.mjs?v=20261129.6";
import { correlationsPanel } from "./fund-correlations.mjs?v=20261128.6";
import { peerComparePanel } from "./fund-peer-compare.mjs?v=20261128.6";
import { readWorkspace, workspaceContains, workspaces } from "./workspace.mjs";

const codePattern = /^[A-Z0-9!._-]{1,30}$/;
const empty = "—";
const assetFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const detailFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pointChangeFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const modeNames = { local: "本地研究快照", query: "线上数据版本", approved: "已发布数据版本", demo: "链路演示" };
const timingLabels = new Set(["报告期", "报告期末", "披露久期报告期", "对比报告期", "持仓报告期", "行业报告期", "实际估计日", "估计日", "模型估计日", "模型日期", "回归区间", "估计区间", "样本估计区间", "计算区间", "财报区间"]);
const bondTypes = ["国债", "金融债", "企业债等", "可转债", "央票", "资产支持证券", "同业存单", "其他债券", "地方政府债"];
const allocationMeasures = [
  ["stockWeight", "股票仓位"], ["hkStockWeight", "港股仓位"], ["bondWeight", "债券仓位"],
  ["convertibleWeight", "转债仓位"], ["cashWeight", "现金仓位"],
];
const industryLevels = [["sector", "板块"], ["level1", "一级行业"], ["level2", "二级行业"], ["level3", "三级行业"]];
const studyTabs = {
  overview: "研究概览", performance: "业绩表现", profile: "基金画像", evaluation: "五维评价", selection: "基金优选",
  allocation: "资产配置", "bond-structure": "券种结构", convertibles: "转债穿透", ipo: "打新分析",
  industries: "行业分析", holdings: "持股分析", simulation: "持仓模拟", rebalancing: "调仓跟踪",
  funds: "持基金分析", correlation: "相关性分析", attribution: "业绩归因", announcements: "公告原文",
};
const closingTabs = ["correlation", "attribution", "announcements"];
const tabsByWorkspace = {
  "pure-bond": ["overview", "performance", "allocation", "bond-structure", ...closingTabs],
  "active-equity": ["overview", "performance", "profile", "allocation", "industries", "holdings", "simulation", "rebalancing", ...closingTabs],
  "mixed-bond": ["overview", "performance", "allocation", "selection", "holdings", "bond-structure", "funds", ...closingTabs],
  convertible: ["overview", "performance", "allocation", "holdings", "bond-structure", "funds", ...closingTabs],
};
const legacyTabs = {
  perf: "performance", assets: "allocation", alloc: "allocation", bonds: "bond-structure",
  bond: "bond-structure", corr: "correlation", campisi: "attribution", documents: "announcements", consistency: "announcements",
  manager: "announcements",
  portrait: "profile", stocks: "holdings", industry: "industries", rebalance: "rebalancing", tracking: "rebalancing",
  dimensions: "evaluation", "five-dimensions": "evaluation",
};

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

export function findDisclosure(snapshot, row) {
  const disclosures = snapshot.marketContext?.disclosures;
  if (!disclosures) return null;
  const direct = Object.hasOwn(disclosures, row.code) ? disclosures[row.code] : null;
  if (!row.product || row.isPrimary || direct?.asOf || direct?.industryDate || direct?.disclosedDurationDate) return direct;
  const representative = snapshot.funds?.rows.find(fund => fund.isPrimary && fund.product === row.product);
  if (!representative || !Object.hasOwn(disclosures, representative.code)) return direct;
  return { ...disclosures[representative.code], ...direct, representativeCode: representative.code };
}

function amount(value) {
  return Number.isFinite(value) ? `${assetFormat.format(value / 1e8)} 亿元` : empty;
}

function detail(value, unit) {
  return Number.isFinite(value) ? `${detailFormat.format(value)}${unit}` : empty;
}

function percent(value) {
  return Number.isFinite(value) ? percentFormat.format(value) : empty;
}

function managersText(managers) {
  return (Array.isArray(managers) ? managers : []).filter(item => typeof item?.name === "string" && item.name)
    .map(item => {
      const start = item.start || item.startDate;
      return start ? `${item.name}（${start} 起任）` : item.name;
    }).join("、");
}

function reportDate(disclosure, key) {
  return disclosure[`${key}Date`] || (["stockWeight", "hkStockWeight"].includes(key) && disclosure.stockWeightDate) || disclosure.asOf;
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

function renderMetrics(row, disclosure, metrics = {}) {
  const values = { ...row, ...metrics };
  const workspace = fundWorkspace(row.category);
  const items = [["近1年收益", percent(values.ret1y)], ["近1年最大回撤", percent(values.mdd1y)],
    ["合计规模", amount(fundAssets(row, disclosure).value)]];
  if (workspace === "pure-bond") items.push(["披露久期", detail(disclosure?.disclosedDuration, " 年")]);
  else if (workspace === "convertible") items.push(["转债仓位", percent(disclosure?.convertibleWeight)]);
  else items.push(["股票仓位", percent(disclosure?.stockWeight)]);
  byId("fund-overview-summary").textContent = [row.category, Number.isFinite(values.ret1y) && `近一年收益 ${percent(values.ret1y)}`,
    Number.isFinite(values.currentDrawdown) && `当前回撤 ${percent(values.currentDrawdown)}`].filter(Boolean).join(" · ");
  byId("fund-metrics").replaceChildren(...items.map(([label, value]) => {
    const card = element("div", "metric-card");
    card.append(element("span", null, label), element("strong", null, value));
    return card;
  }));
}

function configureTabs(workspace) {
  for (const panel of document.querySelectorAll("[data-generated-study]")) panel.remove();
  const tabs = tabsByWorkspace[workspace] || tabsByWorkspace["active-equity"];
  const root = byId("fund-data");
  const insertionPoint = byId("fund-notes");
  const fixedIncome = workspace === "mixed-bond" || workspace === "convertible";
  const names = {
    profile: fixedIncome ? "权益画像" : studyTabs.profile,
    "bond-structure": fixedIncome ? "持债分析" : studyTabs["bond-structure"],
  };
  const tabNodes = tabs.map((name, index) => {
    const title = names[name] || studyTabs[name];
    const panelId = `fund-${name}`;
    const tabId = `tab-${name}`;
    let panel = byId(panelId);
    if (!panel) {
      panel = element("section", "fund-section fund-subpanel");
      panel.id = panelId;
      panel.dataset.generatedStudy = "";
      panel.tabIndex = 0;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tabId);
      const target = element("div", "fund-study-grid");
      target.dataset.studies = name;
      panel.append(element("h2", null, title), target);
      root.insertBefore(panel, insertionPoint);
    } else if (!["overview", "performance", "announcements"].includes(name)) panel.querySelector("h2").textContent = title;
    panel.hidden = index !== 0;
    const tab = element("button", null, title);
    tab.type = "button";
    tab.id = tabId;
    tab.tabIndex = index === 0 ? 0 : -1;
    tab.dataset.route = { allocation: "assets", announcements: "documents",
      "bond-structure": fixedIncome ? "bonds" : "bond",
      holdings: fixedIncome ? "stocks" : "holdings" }[name] || name;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panelId);
    tab.setAttribute("aria-selected", String(index === 0));
    return tab;
  });
  document.querySelector(".fund-nav").replaceChildren(...tabNodes);
}

export function fundWorkspace(category) {
  return Object.keys(workspaces).find(key => key !== "all" && workspaceContains(key, category)) || "all";
}

function setMarketNavigation(workspace) {
  for (const link of byId("fund-market-nav").querySelectorAll("[data-market-category]")) {
    if (link.dataset.marketCategory === workspace) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

function renderFund(row, manifest, disclosure, metrics) {
  const name = row.name || row.code;
  const shareMatch = row.code.endsWith(".OF") ? name.match(/^(.+?)([ACEFHIY])(?:类)?$/) : null;
  const displayName = shareMatch ? shareMatch[1] : name;
  const assets = fundAssets(row, disclosure);
  const managers = managersText(disclosure?.managers);
  const managerNames = (disclosure?.managers || []).map(manager => manager.name).filter(Boolean).join("、");
  document.title = `${displayName} · 基金详细分析`;
  byId("fund-name").textContent = displayName;
  const context = byId("fund-context");
  const life = typeof row.active !== "boolean" ? "状态待核" : row.active ? "存续" : "历史目录";
  const workspace = fundWorkspace(row.category);
  context.replaceChildren(element("span", "fund-share-code", row.code), element("span", null, row.category || workspaces[workspace].label));
  byId("fund-life-title").textContent = `基金状态：${life}`;
  definitions(byId("fund-life-details"), [
    ["类型", row.category || empty], ["成立日期", row.established || empty], ["终止日期", row.terminated || empty],
    ["资料来源", row.classificationSource || empty], ["数据版本", manifest.releaseId],
  ]);
  byId("fund-life-disclosure").hidden = false;
  byId("fund-hero-description").textContent = `净值及收益：${shareMatch ? `${shareMatch[2]}类` : row.isPrimary ? "代表份额" : "本份额"}（${row.code}）`;
  byId("fund-hero-company").textContent = row.company || "";
  context.hidden = false;
  setMarketNavigation(workspace);
  const facts = byId("fund-head-facts");
  definitions(facts, [
    [managerNames ? "现任经理" : "基金管理人", managerNames || row.company || empty],
    [assets.asOf ? `合计规模 · ${assets.asOf}` : "合计规模",
      Number.isFinite(assets.value) ? `${(assets.value / 1e8).toFixed(1)}亿元` : empty],
  ]);
  facts.hidden = false;
  const identity = [
    ["份额代码", row.code], ["基金分类", row.category || empty], ["产品类型", row.type || empty],
    ["基金管理人", row.company || empty], ["成立日期", row.established || empty],
    ["份额状态", typeof row.active !== "boolean" ? empty : row.active ? "存续" : "历史目录"],
  ];
  if (managers) identity.push(["基金经理及起任日", managers]);
  if (disclosure?.managerAsOf) identity.push(["经理资料快照", disclosure.managerAsOf]);
  if (disclosure?.benchmark || row.benchmark) identity.push(["业绩比较基准", disclosure?.benchmark || row.benchmark]);
  if (Number.isFinite(disclosure?.leverage)) identity.push(["资产杠杆", detail(disclosure.leverage, " 倍")], ["杠杆报告期", disclosure.asOf]);
  if (Number.isFinite(disclosure?.disclosedDuration)) {
    identity.push(["披露反推久期", detail(disclosure.disclosedDuration, " 年")], ["披露久期报告期", disclosure.disclosedDurationDate]);
  }
  for (const [key, label] of allocationMeasures) {
    if (Number.isFinite(disclosure?.[key]) && ["stockWeight", "convertibleWeight"].includes(key)) {
      const asOf = reportDate(disclosure, key);
      identity.push([label, [percent(disclosure[key]), asOf].filter(Boolean).join(" · ")]);
    }
  }
  if (Number.isFinite(disclosure?.top10Weight)) {
    identity.push(["前十大股票权重", [percent(disclosure.top10Weight), disclosure.holdingsDate].filter(Boolean).join(" · ")]);
  }
  if (disclosure?.representativeCode) identity.push(["产品披露代表份额", disclosure.representativeCode]);
  definitions(byId("fund-identity"), identity);
  definitions(byId("fund-dates"), [
    ["净值", row.navDate || empty],
    ["资产配置", disclosure?.asOf || assets.asOf || empty],
    ...(disclosure?.holdingsDate ? [["完整持仓报告期", disclosure.holdingsDate]] : []),
    [modeNames[manifest.mode] || "数据版本", manifest.releaseId],
  ]);
  renderMetrics(row, disclosure, metrics);
  configureTabs(workspace);
  byId("fund-data").hidden = false;
}

function studyValue(value) {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return assetFormat.format(value);
  if (typeof value === "boolean") return value ? "是" : "否";
  if (Array.isArray(value)) return value.filter(item => typeof item === "string").join("、") || empty;
  return empty;
}

function renderStudyCards(target, studies, supplementaryCards, emptyText) {
  const cards = supplementaryCards.filter(Boolean);
  for (const study of Array.isArray(studies) ? studies : []) {
    if (!Array.isArray(study?.items)) continue;
    const items = study.items.filter(item => typeof item?.label === "string" && item.label).map(item => [item.label, studyValue(item.value)]);
    if (!items.length) continue;
    const card = element("article", "panel fund-study-card");
    const title = study.title || "研究结果";
    const economic = /attribution|financial/i.test(study.id);
    card.append(element("h3", null, title));
    const dates = items.filter(([label]) => timingLabels.has(label));
    if (dates.length) {
      const timeline = element("dl", "fund-meta fund-study-time");
      definitions(timeline, dates);
      card.append(timeline);
    }
    const fields = element("dl", "fund-meta");
    const nonDateItems = items.filter(([label]) => !timingLabels.has(label));
    definitions(fields, nonDateItems);
    if (economic) {
      const data = element("details", "fund-study-fold");
      data.append(element("summary", null, "查看因子贡献与计算口径"), fields);
      card.append(data);
    } else card.append(fields);
    cards.push(card);
  }
  target.replaceChildren(...(cards.length ? cards : [element("p", "panel empty fund-study-empty", emptyText)]));
}

function disclosureStudies(disclosure) {
  if (!disclosure) return [];
  const items = [];
  if (disclosure.asOf && (Number.isFinite(disclosure.assetsCny) || Number.isFinite(disclosure.leverage))) {
    items.push({ id: "report-asset-allocation", title: "季度净资产与杠杆", items: [
      { label: "报告期末", value: disclosure.asOf }, { label: "产品净资产", value: amount(disclosure.assetsCny) },
      { label: "资产杠杆（总资产÷净资产）", value: detail(disclosure.leverage, " 倍") },
      { label: "来源", value: disclosure.assetSource || "本地核验后的定期报告资产配置" },
    ] });
  }
  const allocations = allocationMeasures.filter(([key]) => Number.isFinite(disclosure[key]));
  if (allocations.length) {
    const itemsForPeriod = allocations.map(([key, label]) => {
      const date = reportDate(disclosure, key);
      const change = disclosure.change?.[key];
      const delta = Number.isFinite(change) ? `较上期 ${pointChangeFormat.format(change * 100)} 个百分点` : null;
      return { label, value: [percent(disclosure[key]), date && date !== disclosure.asOf ? date : null, delta].filter(Boolean).join(" · ") };
    });
    items.push({ id: "report-exposure-allocation", title: "定期报告资产配置", items: [
      ...(disclosure.asOf ? [{ label: "报告期末", value: disclosure.asOf }] : []),
      ...(disclosure.priorAsOf ? [{ label: "对比报告期", value: disclosure.priorAsOf }] : []),
      ...itemsForPeriod,
      { label: "口径", value: "各项金额占该期基金净资产。港股与股票、转债与债券的分类可能重叠。" },
    ] });
  }
  if (Number.isFinite(disclosure.top10Weight)) {
    items.push({ id: "report-stock-holdings-allocation", title: "完整股票持仓与集中度", items: [
      { label: "持仓报告期", value: disclosure.holdingsDate },
      { label: "前十大股票权重", value: percent(disclosure.top10Weight) },
      { label: "披露股票只数", value: disclosure.holdingsStockCount },
      { label: "口径", value: "市值最大的十只股票合计市值除以同一报告期基金净资产。" },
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

function industryDisclosureTable(disclosure) {
  const levels = industryLevels.map(([key, label]) => ({ key, label, weights: weightMap(disclosure?.industryLevels?.[key]) }))
    .filter(level => level.weights.size);
  if (!levels.length) return null;
  const card = element("article", "panel fund-study-card fund-industry-disclosure");
  const heading = element("h3", null, "股票行业配置");
  const dateList = element("dl", "fund-meta fund-study-time");
  const filter = element("label", "fund-industry-filter", "行业层级");
  const select = element("select");
  for (const { key, label } of levels) {
    const option = element("option", null, label);
    option.value = key;
    select.append(option);
  }
  filter.append(select);
  const scroller = element("div", "table-scroll fund-industry-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("aria-label", "股票行业配置，可滚动");
  scroller.setAttribute("role", "region");
  const table = element("table", "research-table fund-industry-table");
  const header = element("thead");
  const labels = element("tr");
  for (const title of ["行业", "配置分布", "占基金净资产"]) {
    const column = element("th", null, title);
    column.scope = "col";
    labels.append(column);
  }
  header.append(labels);
  const body = element("tbody");
  table.append(header, body);
  scroller.append(table);
  card.append(heading, dateList, filter, scroller, element("p", "fund-disclosure-note",
    "权重以报告期基金净资产为分母。图表覆盖已披露且成功映射的股票，水平条相对于本层权重最高的行业。"));

  function paint() {
    const { key, weights } = levels.find(level => level.key === select.value) || levels[0];
    const rows = [...weights].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"));
    const max = Math.max(0, rows[0][1]);
    const source = disclosure.industryLabel || disclosure.industryScope;
    const mappedWeight = disclosure.industryMappedWeight?.[key];
    definitions(dateList, [
      ["行业报告期", disclosure.industryDates?.[key] || disclosure.industryDate],
      ...(source ? [["统计范围", source]] : []),
      ...(Number.isFinite(mappedWeight) ? [["已映射仓位", percent(mappedWeight)]] : []),
    ]);
    body.replaceChildren(...rows.map(([name, weight]) => {
      const row = element("tr");
      const title = element("th", null, name);
      title.scope = "row";
      const visual = element("td", "fund-industry-visual");
      visual.setAttribute("aria-hidden", "true");
      const track = element("div", "fund-industry-track");
      const fill = element("span");
      fill.style.width = `${max ? Math.max(0, weight) / max * 100 : 0}%`;
      track.append(fill);
      visual.append(track);
      row.append(title, visual, element("td", "numeric", percent(weight)));
      return row;
    }));
  }
  select.addEventListener("change", paint);
  select.value = levels.some(level => level.key === "level1") ? "level1" : levels[0].key;
  paint();
  return card;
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
  if (/top10|stock-holdings/.test(id)) return "holdings";
  if (/industry/.test(id)) return "industries";
  if (/^report-exposure/.test(id)) return "allocation";
  if (/allocation|industry/.test(id)) return "allocation";
  if (/duration|bond-structure|bond-type|security-type/.test(id)) return "bond-structure";
  if (/correlation/.test(id)) return "correlation";
  if (/attribution|financial/.test(id)) return "attribution";
  if (/announcement|notice/.test(id)) return "announcements";
  return null;
}

function fold(summary, content) {
  if (!content) return null;
  const elementDetails = element("details", "panel fund-study-fold fund-study-wide");
  elementDetails.append(element("summary", null, summary), content);
  return elementDetails;
}

function allocationShift(disclosure) {
  if (!disclosure?.priorAsOf || !disclosure?.asOf) return null;
  const weights = allocationMeasures.flatMap(([key, label]) => {
    const current = disclosure[key];
    const change = disclosure.change?.[key];
    const date = reportDate(disclosure, key);
    return Number.isFinite(current) && Number.isFinite(change) && date === disclosure.asOf
      ? [[label, current - change, current, change]] : [];
  });
  if (!weights.length) return null;
  const card = element("article", "panel fund-study-card fund-study-wide");
  card.append(element("h3", null, "相邻披露期资产仓位变化"));
  const table = element("table", "research-table fund-bond-table");
  const head = table.createTHead().insertRow();
  for (const title of ["资产", disclosure.priorAsOf, disclosure.asOf, "变化（百分点）"]) {
    const cell = element("th", null, title);
    cell.scope = "col";
    head.append(cell);
  }
  const body = table.createTBody();
  for (const [label, prior, current, change] of weights) {
    const row = body.insertRow();
    const header = element("th", null, label);
    header.scope = "row";
    row.append(header, element("td", "numeric", percent(prior)), element("td", "numeric", percent(current)),
      element("td", "numeric", pointChangeFormat.format(change * 100)));
  }
  const scroll = element("div", "table-scroll");
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", "相邻披露期资产仓位变化");
  scroll.append(table);
  card.append(scroll, element("p", "fund-disclosure-note", "这里展示两个报告期的资产仓位。本份额的逐只证券调仓需要可比持仓明细。"));
  return card;
}

function convertibleWeight(disclosure) {
  if (!Number.isFinite(disclosure?.convertibleWeight)) return null;
  const card = element("article", "panel fund-study-card");
  card.append(element("h3", null, "转债仓位"));
  const detailList = element("dl", "fund-meta");
  definitions(detailList, [
    ["配置报告期", reportDate(disclosure, "convertibleWeight")],
    ["转债仓位（占净资产）", percent(disclosure.convertibleWeight)],
    ["相对上期变动", Number.isFinite(disclosure.change?.convertibleWeight)
      ? `${pointChangeFormat.format(disclosure.change.convertibleWeight * 100)} 个百分点` : empty],
  ]);
  card.append(detailList);
  return card;
}

const fieldAvailability = {
  evaluation: "本份额的五维评价结果尚未接入发布数据。",
  selection: "本份额的基金优选结果尚未接入发布数据。",
  ipo: "当前版本暂无该份额的打新获配、锁定期及收益记录。",
  announcements: "当前版本暂无已绑定至该份额的报告或公告原文链接。",
  correlation: "当前版本暂无该份额与其他基金或代表指数的同频相关性结果。",
  rebalancing: "当前版本暂无可用的连续持仓披露或调仓明细。",
  simulation: "当前版本暂无该份额经核验的分披露期持仓模拟结果。",
};

function renderStudies(studies, disclosure, emptyText, fundResearch) {
  const list = [...disclosureStudies(disclosure), ...(Array.isArray(studies) ? studies : [])];
  const missing = "当前数据版本暂无该份额的对应指标。";
  for (const target of document.querySelectorAll("[data-studies]")) {
    const group = target.dataset.studies;
    const workspace = fundResearch?.workspace;
    const holdings = fundResearch?.holdings;
    const documents = fundResearch?.documents || [];
    const holdingsKind = { "bond-structure": "bonds", holdings: "stocks" }[group];
    const holdingsCard = holdingsKind && holdingsPanel(holdings, { kind: holdingsKind, workspace, disclosure, documents });
    const assets = group === "allocation" && fundResearch?.nav
      ? allocationPanel({ ...fundResearch, disclosure, studies: list }) : null;
    const campisi = group === "attribution" ? campisiPanel(list.find(study => study.id === "pure-attribution")) : null;
    const card = { allocation: () => assets,
      "bond-structure": () => holdingsCard ? null : bondDisclosureTable(disclosure),
      profile: () => industryDisclosureTable(disclosure),
      industries: () => industryDisclosureTable(disclosure),
      convertibles: () => convertibleWeight(disclosure),
      selection: () => selectionPanel(fundResearch?.selection, fundResearch?.code),
      rebalancing: () => workspace === "active-equity"
        ? fundResearch?.tracking && trackingPanel(fundResearch.tracking, { name: fundResearch?.name, indices: fundResearch?.trackingIndices })
        : allocationShift(disclosure),
      announcements: () => fundResearch && announcementsPanel(fundResearch.documents),
      funds: () => fundResearch && fundInvestmentsPanel(fundResearch.fundInvestments, { documents }),
      correlation: () => fundResearch?.nav && correlationsPanel({
        workspace, row: fundResearch.row, nav: fundResearch.dailyNav, groups: fundResearch.marketGroups,
        peers: fundResearch.correlations, detailHref: fundResearch.detailHref,
      }),
    }[group]?.();
    const tabs = tabsByWorkspace[workspace] || tabsByWorkspace["active-equity"];
    const showWeightSummary = group === "profile";
    const selected = list.filter(study => !(campisi && study.id === "pure-attribution")
      && !(assets && (study.id === "report-asset-allocation" || study.id === "report-exposure-allocation"
        || /^(pure|bond|convertible)-allocation/.test(study.id)))
      && (studyGroup(study) === group || (showWeightSummary && study.id === "report-stock-holdings-allocation")
        || (group === "holdings" && ["profile", "industries", "ipo", "rebalancing"].includes(studyGroup(study))
          && !tabs.includes(studyGroup(study)))
        || (group === "bond-structure" && studyGroup(study) === "convertibles")));
    const supplementary = [];
    const peer = group === "correlation" && workspace === "active-equity" && fundResearch?.profile
      ? peerComparePanel({ snapshot: fundResearch.snapshot, row: fundResearch.row, profile: fundResearch.profile }) : null;
    let advanced;
    if (group === "bond-structure" && ["mixed-bond", "convertible"].includes(workspace)) {
      const featureCard = holdingsPanel(holdings, { kind: "convertible-features", workspace, disclosure, documents });
      advanced = workspace === "convertible" ? featureCard : fold("次要配置：转债高级特征与正股特征", featureCard);
      const through = fold("转债逐券、正股映射与既有历史资料", holdingsPanel(holdings, { kind: "convertibles", workspace, disclosure, documents }));
      if (through) through.id = "fund-convertibles";
      supplementary.push(through);
    }
    if (group === "allocation" && workspace === "mixed-bond" && fundResearch?.nav) {
      const evaluation = fold("既有五维评价", evaluationPanel(fundResearch));
      if (evaluation) evaluation.id = "fund-evaluation";
      supplementary.push(evaluation);
    }
    renderStudyCards(target, selected, [campisi, peer, card, advanced, holdingsCard, ...supplementary], emptyText || fieldAvailability[group] || missing);
  }
}

function showProfileText(chartText, studyText, disclosure, fundResearch) {
  for (const id of ["fund-curve", "fund-overview-curve"]) byId(id).replaceChildren(element("p", "empty", chartText));
  renderStudies([], disclosure, studyText, fundResearch);
}

function renderRecent(disclosure, holdings) {
  const recent = byId("fund-overview-recent");
  const items = [];
  if (disclosure?.priorAsOf && disclosure.asOf) {
    const values = allocationMeasures.flatMap(([key, name]) => Number.isFinite(disclosure.change?.[key])
      ? [`${name} ${pointChangeFormat.format(disclosure.change[key] * 100)} 个百分点`] : []);
    if (values.length) items.push([`资产配置 · ${disclosure.priorAsOf} → ${disclosure.asOf}`, values.join(" · ")]);
  }
  const [latest, previous] = holdings?.stocks?.full?.filter(report => report.scope === "full") || [];
  if (latest && previous) {
    const former = new Set(previous.rows.map(row => row.code));
    const current = new Set(latest.rows.map(row => row.code));
    const entered = latest.rows.filter(row => !former.has(row.code));
    const exited = previous.rows.filter(row => !current.has(row.code));
    items.push([`完整披露名单 · ${previous.reportDate} → ${latest.reportDate}`,
      `新出现 ${entered.length} 只 · 不再出现 ${exited.length} 只`]);
  }
  recent.replaceChildren();
  if (!items.length) return;
  const card = element("section", "panel fund-study-card");
  const body = element("dl", "fund-meta");
  definitions(body, items);
  card.append(element("h3", null, "最近发生了什么"), body);
  recent.append(card);
}

function setupTabs() {
  const tablist = document.querySelector(".fund-nav");
  const mobileMenu = byId("fund-mobile-analysis");
  const getTabs = () => [...tablist.querySelectorAll('[role="tab"]')];

  function select(tab, updateUrl) {
    if (!tab) return;
    for (const item of getTabs()) {
      const active = item === tab;
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
      byId(item.getAttribute("aria-controls")).hidden = !active;
    }
    if (tablist.scrollWidth > tablist.clientWidth) {
      const rect = tab.getBoundingClientRect();
      const container = tablist.getBoundingClientRect();
      const offset = tablist.scrollLeft + rect.left - container.left + (rect.width - container.width) / 2;
      tablist.scrollTo({ left: Math.max(0, offset), behavior: updateUrl ? "smooth" : "instant" });
    }
    if (updateUrl) {
      const anchor = new URL(location.href);
      anchor.searchParams.set("tab", tab.dataset.route);
      if (anchor.hash.startsWith("#fund-") || anchor.hash.startsWith("#panel-")) anchor.hash = "";
      history.replaceState(null, "", anchor);
      tablist.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  mobileMenu.addEventListener("toggle", () => {
    if (!mobileMenu.open) return;
    const links = getTabs().map(tab => {
      const link = element("button", "button", tab.textContent);
      link.type = "button";
      link.addEventListener("click", () => {
        mobileMenu.open = false;
        select(tab, true);
        tab.focus({ preventScroll: true });
      });
      return link;
    });
    mobileMenu.querySelector("div").replaceChildren(...links);
  });

  function followHash() {
    const tabs = getTabs();
    const anchor = location.hash.slice(1);
    const hash = (anchor || new URLSearchParams(location.search).get("tab") || "").replace(/^(fund|panel)-/, "");
    const name = legacyTabs[hash] || hash;
    const nestedTabs = { evaluation: "allocation", convertibles: "bond-structure", ipo: "holdings" };
    const target = byId(`fund-${name}`) || byId(anchor) || byId(`fund-${nestedTabs[name]}`);
    const panel = target?.closest('[role="tabpanel"]');
    select(tabs.find(item => item.getAttribute("aria-controls") === panel?.id) || tabs[0], false);
    if (target?.tagName === "DETAILS") target.open = true;
  }

  tablist.addEventListener("click", event => {
    const current = event.target.closest('[role="tab"]');
    if (current) select(current, true);
  });
  tablist.addEventListener("keydown", event => {
    const tabs = getTabs();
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
  return followHash;
}

function navReference(row, workspace, groups) {
  const bondIndices = groups?.["mixed-bond"]?.indices || [];
  const equityIndices = groups?.["active-equity"]?.indices || [];
  const equity = equityIndices.find(index => index.code === "000906.SH");
  const bond = bondIndices.find(index => index.code === "CBA00101.CS");
  if (workspace === "active-equity" && equity) return { ...equity, name: "中证800 · 统一权益研究基准（非合同基准）" };
  if (workspace === "convertible") {
    const index = (groups?.convertible?.indices || []).find(index => index.code === "000832.SH");
    return index && { ...index, name: "中证转债 · 转债统一研究基准（非合同基准）" };
  }
  if (row.category === "混合债券型二级基金" && bond?.points && equity?.points) {
    const equityDates = new Map(equity.points.map(({ date, value }) => [date, value]));
    let value = 1;
    let previous;
    const points = [];
    for (const observation of bond.points) {
      const stock = equityDates.get(observation.date);
      if (!(stock > 0 && observation.value > 0)) continue;
      if (previous) value *= .8 * observation.value / previous.bond + .2 * stock / previous.stock;
      points.push({ date: observation.date, value });
      previous = { bond: observation.value, stock };
    }
    return { name: "80%中债新综合财富(总值)+20%中证800 · 固收+统一研究代理（非合同基准）", points };
  }
  return null;
}

function launch() {
  const url = new URL(location.href);
  const code = (url.searchParams.get("code") || "").trim().toUpperCase();
  const back = safeListUrl(url.searchParams.get("list"), url);
  byId("header-fund-list").href = back.href;
  const originWorkspace = readWorkspace(back.search).workspace;
  setMarketNavigation(originWorkspace);
  try {
    document.documentElement.dataset.theme = localStorage.getItem("fund-research-theme") === "dark" ? "dark" : "light";
  } catch { /* The default theme works without storage. */ }
  const followTabHash = setupTabs();
  let disposeChart;
  let disposeOverview;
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
    disposeOverview?.();
    disposeOverview = undefined;
    status("正在读取基金资料。");
    let shown = false;
    let disclosure;
    let fundResearch;
    try {
      const signal = AbortSignal.timeout(30000);
      const snapshot = await loadSnapshot(signal);
      const row = await findFund(snapshot, code, signal);
      if (!row) {
        byId("fund-name").textContent = "当前版本未收录该份额";
        profileRoot.hidden = true;
        byId("fund-context").hidden = true;
        byId("fund-head-facts").hidden = true;
        setMarketNavigation(originWorkspace);
        status(`未找到份额 ${code}。可以返回列表搜索基金名称或代码。`, "empty");
        return;
      }
      disclosure = findDisclosure(snapshot, row);
      const workspace = fundWorkspace(row.category);
      const marketGroups = snapshot.marketContext?.groups;
      const marketGroup = marketGroups?.[workspace];
      const detailHref = other => {
        if (!codePattern.test(other)) return null;
        const target = new URL("./fund.html", url);
        target.searchParams.set("code", other);
        target.searchParams.set("list", back.pathname.split("/").at(-1) + back.search + back.hash);
        return target.href;
      };
      fundResearch = { code: row.code, name: row.name, workspace, company: row.company, managers: disclosure?.managers,
        selection: marketGroup?.fundSelection, indices: marketGroup?.indices, trackingIndices: marketGroup?.trackingIndices,
        marketGroups, row, detailHref, yieldCurve: marketGroups?.["pure-bond"]?.durationResearch?.yieldCurve };
      const expanded = snapshot.tableContext?.metricsByCode?.[row.code] || {};
      renderFund(row, snapshot.manifest, disclosure, expanded);
      if (!url.searchParams.has("list")) {
        back.searchParams.set("category", workspaces[workspace].route || workspace);
        back.searchParams.set("view", "portfolio");
        back.searchParams.set("navDate", "latest");
        byId("header-fund-list").href = back.href;
      }
      followTabHash();
      const summary = byId("fund-performance-research");
      const peerOptions = { peers: snapshot.funds?.rows, peerMetrics: snapshot.tableContext?.metricsByCode };
      renderPerformanceResearch(summary, { ...row, ...expanded }, undefined, peerOptions);
      shown = true;
      if (!row.profile) {
        showProfileText("当前发布版本没有该份额的净值历史可供绘图。", undefined, disclosure, fundResearch);
        status("");
        return;
      }
      showProfileText("正在读取净值历史。", "正在读取研究指标。", disclosure);
      status("");
      const profile = await loadProfile(snapshot, row.profile, row.code);
      const chart = byId("fund-curve");
      chart.replaceChildren();
      const overviewChart = byId("fund-overview-curve");
      overviewChart.replaceChildren();
      const daily = dailyPoints(profile.navDaily) || dailyPoints(profile.tracking?.nav);
      const chartNav = daily || profile.nav;
      const reference = navReference(row, workspace, snapshot.marketContext?.groups);
      byId("fund-nav-date").textContent = [`基金净值截至 ${row.navDate || empty}`,
        reference?.points?.length && `比较序列截至 ${reference.points.at(-1).date}`].filter(Boolean).join(" · ");
      disposeChart = mountNavChart(chart, chartNav, { name: row.name, reference, managers: disclosure?.managers, daily: Boolean(daily) });
      disposeOverview = mountNavChart(overviewChart, chartNav, { overview: true, daily: Boolean(daily) });
      const metrics = { ...expanded, ...profile.metrics };
      renderMetrics(row, disclosure, metrics);
      renderPerformanceResearch(summary, { ...row, ...metrics, managers: disclosure?.managers }, chartNav, peerOptions);
      const timeline = [[ "净值", row.navDate || empty ], ["资产配置", disclosure?.asOf || fundAssets(row, disclosure).asOf || empty]];
      const quarterly = profile.holdings?.stocks?.quarterly?.[0];
      const full = profile.holdings?.stocks?.full?.find(report => report.scope === "full");
      if (quarterly) timeline.push(["季度前十大股票", quarterly.reportDate]);
      if (full) timeline.push(["完整股票持仓", full.reportDate]);
      const bonds = profile.holdings?.bonds?.reports?.[0];
      if (bonds) timeline.push(["债券持仓披露", bonds.reportDate]);
      timeline.push([modeNames[snapshot.manifest.mode] || "数据版本", snapshot.manifest.releaseId]);
      definitions(byId("fund-dates"), timeline);
      renderRecent(disclosure, profile.holdings);
      renderStudies(profile.research, disclosure, undefined, { ...fundResearch, snapshot, profile, nav: chartNav, dailyNav: daily,
        correlations: profile.correlations,
        holdings: profile.holdings, documents: profile.documents || profile.manager?.documents, tracking: profile.tracking, evaluation: profile.evaluation,
        fundInvestments: profile.fundInvestments });
      followTabHash();
    } catch (error) {
      if (shown) showProfileText("本次净值历史读取未完成。", "本次研究指标读取未完成。", disclosure, fundResearch);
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
    else if (url.searchParams.has("tab") && !byId("fund-data").hidden && matchMedia("(max-width: 760px)").matches) {
      document.querySelector(".fund-nav").scrollIntoView({ behavior: "instant", block: "start" });
    }
  });
}

if (typeof document !== "undefined") launch();
