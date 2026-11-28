import { workspaces, workspaceContains } from "./workspace.mjs";

const count = new Intl.NumberFormat("zh-CN");
const amount = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const exampleCategories = Object.entries(workspaces).filter(([key]) => key !== "all");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function table(headers, rows, caption) {
  const wrap = element("div", undefined, "overview-note-scroll");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", caption);
  const grid = element("table", undefined, "research-table overview-note-table");
  const head = grid.createTHead().insertRow();
  for (const title of headers) {
    const cell = element("th", title);
    cell.scope = "col";
    head.append(cell);
  }
  const body = grid.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const item of row) {
      const cell = line.insertCell();
      if (item?.nodeType === 1) cell.append(item);
      else cell.textContent = item ?? "—";
    }
  }
  wrap.append(grid);
  return wrap;
}

const formatCount = value => Number.isFinite(value) ? count.format(value) : "—";

function coverageExamples(snapshot, actions) {
  const examples = new Map();
  const disclosures = snapshot.marketContext?.disclosures ?? {};
  for (const fund of snapshot.funds?.rows ?? []) {
    if (!fund.active || !fund.isPrimary || !fund.navDate) continue;
    const category = exampleCategories.find(([key]) => workspaceContains(key, fund.category))?.[0];
    if (!category) continue;
    const disclosure = disclosures[fund.code];
    const rank = (Number.isFinite(disclosure?.disclosedDuration) ? 2 : 0) + (disclosure?.asOf ? 1 : 0);
    const current = examples.get(category);
    if (!current || rank > current.rank || (rank === current.rank && fund.navDate > current.fund.navDate)) {
      examples.set(category, { fund, disclosure, rank });
    }
  }

  return exampleCategories.map(([key, category]) => {
    const { fund, disclosure } = examples.get(key) ?? {};
    if (!fund) return [category.label, "—", "—", "—", "—", "—"];
    const link = element("a", fund.name || fund.code);
    const query = new URLSearchParams({ category: key, returnTo: "samples" });
    const parameters = new URLSearchParams({ code: fund.code, list: `index.html?${query}#samples` });
    link.href = actions.fundHref?.(fund.code, key) ?? `fund.html?${parameters}`;
    return [category.label, link, fund.code, fund.navDate, disclosure?.asOf ?? "—", disclosure?.disclosedDurationDate ?? "—"];
  });
}

function coverageCategories(snapshot) {
  const breakdown = element("details", undefined, "overview-note-categories");
  const categories = snapshot.overview?.categories ?? [];
  breakdown.append(element("summary", `查看 ${formatCount(categories.length)} 个叶分类与覆盖`));
  const values = categories.map(row => [row.name, formatCount(row.products), formatCount(row.shares),
    formatCount(row.navShares), Number.isFinite(row.assetsCny) ? amount.format(row.assetsCny / 1e8) : "—"]);
  breakdown.append(table(["类型", "基金产品", "存续份额", "有净值份额", "净资产（亿元）"], values, "基金市场分类覆盖"));
  return breakdown;
}

export function renderOverviewContext(container, snapshot, actions = {}) {
  if (!container || !snapshot?.overview) return;
  const open = container.querySelector(".overview-notes")?.open ?? false;
  const details = element("details", undefined, "overview-notes");
  details.open = open;
  const summary = snapshot.overview.summary ?? {};
  details.append(element("summary", "数据说明"), element("h3", "数据范围与日期"));
  details.append(element("p",
    `当前目录有 ${formatCount(summary.products)} 只存续产品和 ${formatCount(summary.shares)} 个存续份额。`
      + `其中 ${formatCount(summary.navShares)} 个份额有净值。90% 净值覆盖日为 ${summary.marketNavDate ?? "—"}，份额最晚净值日为 ${summary.navDate ?? "—"}。`
      + `全市场净资产统计的报告期为 ${summary.assetsReportDate ?? "—"}。`));
  if (snapshot.funds?.rows) {
    const rows = coverageExamples(snapshot, actions);
    details.append(table(["类型", "代表基金", "代码", "净值截至", "配置报告期", "披露久期报告期"], rows, "代表基金数据日期"));
  }
  details.append(element("p", "默认按基金产品合并份额，净值与区间收益使用代表份额。选择基金份额后可查各份额自身的业绩。净值、配置与久期各自显示数据日期，缺失以“—”表示。"));
  details.append(coverageCategories(snapshot));
  const links = element("p", undefined, "overview-note-links");
  const updates = element("a", "查看数据版本与覆盖");
  updates.href = "#updates";
  const samples = element("a", "返回基金列表");
  samples.href = "#samples";
  if (actions.openSamples) samples.addEventListener("click", event => {
    event.preventDefault();
    actions.openSamples();
  });
  links.append(updates, samples);
  details.append(links);
  container.replaceChildren(details);
}
