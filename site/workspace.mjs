export const workspaces = Object.freeze({
  all: { label: "基金总览", categories: null },
  "active-equity": { label: "主动权益基金", categories: ["普通股票型基金", "偏股混合型基金", "平衡混合型基金", "灵活配置型基金"] },
  "pure-bond": { label: "纯债基金", categories: ["短期纯债型基金", "中长期纯债型基金"] },
  "mixed-bond": { label: "混合债基", route: "hybrid-bond", categories: ["混合债券型一级基金", "混合债券型二级基金"] },
  convertible: { label: "转债基金", route: "convertible-bond", categories: ["可转换债券型基金"] },
});

export const periods = Object.freeze({ "1m": ["近一月", "ret1m"], "3m": ["近三月", "ret3m"], "6m": ["近六月", "ret6m"],
  "1y": ["近一年", "ret1y"], "3y": ["近三年", "ret3y"], "5y": ["近五年", "ret5y"], ytd: ["今年以来", "retYtd"] });
export const sampleViews = Object.freeze({ portfolio: "基金最新披露权重", changes: "基金较上期变化", performance: "收益与风险", all: "完整指标" });
export const scales = Object.freeze({
  "": ["全部规模", 0, Infinity], lt1: ["1亿元以下", 0, 1], "1-10": ["1–10亿元", 1, 10],
  "10-50": ["10–50亿元", 10, 50], "50-100": ["50–100亿元", 50, 100], gte100: ["100亿元及以上", 100, Infinity], missing: ["规模缺失"],
});
export const sortKeys = Object.freeze(["name", "category", "return", "volatility", "drawdown", "assets", "navDate"]);
export const pageSizes = Object.freeze([10, 25, 50]);

const workspaceAliases = { "hybrid-bond": "mixed-bond", "convertible-bond": "convertible" };
const viewAliases = { complete: "all", latest: "portfolio", holdings: "portfolio", change: "changes", "portfolio-change": "changes" };
const subtypeAliases = { short: "短期纯债型基金", "short-bond": "短期纯债型基金", "mid-long": "中长期纯债型基金", "long-bond": "中长期纯债型基金",
  primary: "混合债券型一级基金", secondary: "混合债券型二级基金",
  primary_bond: "混合债券型一级基金", secondary_bond: "混合债券型二级基金" };
const scaleAliases = { "1to10": "1-10", "10to50": "10-50", "50to100": "50-100" };
export const industryLevels = Object.freeze({ sector: "板块", level1: "一级", level2: "二级", level3: "三级" });
export const returnColumns = Object.freeze({ "1m": "近1月", "3m": "近3月", "6m": "近6月", "1y": "近1年", "3y": "近3年", "5y": "近5年", Ytd: "今年以来" });

export function workspaceRoute(workspace) {
  return workspaces[workspace]?.route ?? workspace;
}

export function workspaceForCategory(category) {
  return Object.keys(workspaces).find(key => key !== "all" && workspaceContains(key, category)) ?? "all";
}

export function workspaceContains(workspace, category) {
  return workspace === "all" || Boolean(workspaces[workspace]?.categories?.includes(category));
}

const quantitativeEquityFund = /量化|多因子|数据挖掘|智选|智胜|智航|智投|对冲|阿尔法/;

export function workspaceListContains(workspace, row) {
  return workspaceContains(workspace, row.category)
    && (workspace !== "active-equity" || !quantitativeEquityFund.test(row.name || ""));
}

export function defaultSampleView(workspace) {
  return workspace === "pure-bond" ? "portfolio" : "all";
}

export function matchesAssetScale(key, cny) {
  if (!key) return true;
  if (key === "missing") return !Number.isFinite(cny);
  if (!Object.hasOwn(scales, key) || !Number.isFinite(cny)) return false;
  const [, min, max] = scales[key];
  return cny / 1e8 >= min && cny / 1e8 < max;
}

export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function readWorkspace(search) {
  const params = new URLSearchParams(search);
  const rawCategory = params.get("category") || "";
  const categoryParameter = Object.hasOwn(workspaceAliases, rawCategory) ? workspaceAliases[rawCategory] : rawCategory;
  const knownWorkspace = Object.hasOwn(workspaces, categoryParameter);
  const workspace = knownWorkspace ? categoryParameter : "all";
  const subtype = params.get("subtype") ?? (knownWorkspace ? "" : categoryParameter);
  const category = Object.hasOwn(subtypeAliases, subtype) ? subtypeAliases[subtype] : subtype;
  const legacyPeriod = params.get("period");
  const period = params.get("filterPeriod") ?? legacyPeriod;
  const sort = params.get("metric") ?? params.get("sort");
  const weightName = workspace === "active-equity" ? params.get("industry") || "" : "";
  const signedPercent = name => params.get(name) && /^-?\d+(?:\.\d+)?$/.test(params.get(name)) ? params.get(name) : "";
  const viewParameter = params.get("view");
  const view = Object.hasOwn(viewAliases, viewParameter) ? viewAliases[viewParameter] : viewParameter;
  const page = Number(params.get("p") ?? params.get("page"));
  const size = Number(params.get("perPage"));
  const scale = params.get("scale") ?? params.get("assets") ?? "";
  const navDate = params.get("navDate");
  return {
    workspace, category: workspaceContains(workspace, category) ? category : "", query: params.get("q") || "",
    basis: params.get("basis") === "shares" ? "shares" : "products",
    pool: ["all", "historical", "history"].includes(params.get("pool")) ? "all" : "current",
    period: Object.hasOwn(periods, period) ? period : "1y",
    marketPeriod: ["short", "medium", "long"].includes(params.get("marketPeriod")) ? params.get("marketPeriod") : "long",
    listPeriod: (params.get("columnsPeriod") || legacyPeriod) === "long" ? "long" : "short",
    hiddenColumns: (params.get("columns") || "").split(",").filter(name => /^[a-zA-Z0-9]+$/.test(name)),
    sort: weightName ? "industry" : sortKeys.includes(sort) || /^(?:ret|mdd)(?:1m|3m|6m|1y|3y|5y|Ytd)$/.test(sort ?? "") ? sort : "default",
    direction: params.get("dir") === "asc" ? "asc" : "desc",
    view: Object.hasOwn(sampleViews, view) ? view : defaultSampleView(workspace),
    level: params.get("level") === "sector" ? "sector" : "fund",
    industryView: Object.hasOwn(industryLevels, params.get("industryView")) ? params.get("industryView") : "level1",
    weightName, weightLevel: Object.hasOwn(industryLevels, params.get("weightLevel") || params.get("level")) ? (params.get("weightLevel") || params.get("level")) : "level1",
    industrySortLevel: ["level1", "level2", "level3"].includes(params.get("weightLevel") || params.get("industryView")) ? (params.get("weightLevel") || params.get("industryView")) : "level1",
    minReturn: signedPercent("minReturn"), maxDrawdown: signedPercent("maxDrawdown"),
    age: ["1", "3", "5"].includes(params.get("age")) ? params.get("age") : "",
    dataRange: ["summary", "holdings"].includes(params.get("data")) ? params.get("data") : "",
    size: pageSizes.includes(size) ? size : 25, page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    navDate: validDate(navDate) ? navDate : "latest",
    scale: Object.hasOwn(scaleAliases, scale) ? scaleAliases[scale] : Object.hasOwn(scales, scale) ? scale : "",
  };
}

export function workspaceParameters(filters, previousSearch = "") {
  const params = new URLSearchParams(previousSearch);
  for (const key of ["sort", "page", "assets"]) params.delete(key);
  const fields = {
    category: filters.workspace === "all" ? "" : workspaceRoute(filters.workspace),
    subtype: filters.category, q: filters.query,
    basis: filters.basis === "shares" ? "shares" : "", pool: filters.pool === "all" ? "all" : "",
    period: "", marketPeriod: filters.marketPeriod === "long" ? "" : filters.marketPeriod,
    columnsPeriod: filters.listPeriod === "long" ? "long" : "", columns: filters.hiddenColumns?.join(","),
    filterPeriod: filters.period === "1y" ? "" : filters.period,
    metric: ["default", "industry"].includes(filters.sort) ? "" : filters.sort, dir: filters.direction === "asc" ? "asc" : "",
    view: filters.view === defaultSampleView(filters.workspace) ? "" : filters.view === "all" ? "complete" : filters.view,
    level: filters.level === "sector" ? "sector" : "", industryView: filters.industryView === "level1" ? "" : filters.industryView,
    industry: filters.weightName, weightLevel: filters.weightName ? filters.weightLevel : "",
    minReturn: filters.minReturn, maxDrawdown: filters.maxDrawdown, age: filters.age, data: filters.dataRange,
    perPage: filters.size === 25 ? "" : filters.size, p: filters.page === 1 ? "" : filters.page,
    navDate: filters.navDate === "latest" ? "" : filters.navDate, scale: filters.scale,
  };
  for (const [key, val] of Object.entries(fields)) {
    if (val) params.set(key, String(val));
    else params.delete(key);
  }
  return params;
}

export function fundDetailLink(code, filters, previousSearch = "", position) {
  const list = workspaceParameters(filters, previousSearch);
  list.delete("fund");
  list.delete("list");
  list.delete("locate");
  list.delete("scroll");
  list.delete("scrollLeft");
  list.set("returnTo", "samples");
  if (position) {
    list.set("scroll", String(Math.round(position.top)));
    list.set("scrollLeft", String(Math.round(position.left)));
  }
  const search = list.toString();
  return `fund.html?${new URLSearchParams({ code, list: `index.html${search ? `?${search}` : ""}#samples` })}`;
}
