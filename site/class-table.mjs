import { returnColumns, workspaceForCategory, workspaceRoute, workspaces } from "./workspace.mjs";

export function workspaceWidths(workspace, columns) {
  const equity = {name: 240, industry: 300, assets: 100, tenure: 110, currentRisk: 138, stock: 100};
  const all = {name: 280, assets: 140, category: 120, risks: 320, benchmark: 310, navDate: 120};
  if (workspace === "active-equity") return columns.map(([key]) => equity[key] ?? 92);
  if (workspace === "all") return columns.map(([key]) => all[key] ?? 135);
  const bond = {name: 170, manager: 140, established: 96, assets: 100, benchmark: 250, weights: 190,
    industrySector: 260, industry: 260};
  return columns.map(([key]) => bond[key] ?? 105);
}

export function workspaceColumns(workspace, view, listPeriod = "short") {
  const name = ["name", "基金 / 经理"];
  const size = ["assets", "合计规模", "assets"];
  const equity = workspace === "active-equity";
  if (view === "performance") return [name, ["riskReturn", "近1年 / 同类位置", "ret1y"], ["drawdown", "近1年最大回撤", "mdd1y"],
    size, ["risks", "主要风险暴露"]];
  if (view === "portfolio") return equity
    ? [name, size, ["stock", "股票仓位"], ["industry", "行业权重", "industry"], ["top10", "前十大权重"], ["holdingsDate", "完整持仓日期"]]
    : [name, size, ["allocations", "股票 / 转债"], ["industry", "主要行业"], ["concentration", "前十大 / 杠杆"], ["durationHoldings", "久期 / 持仓日期"]];
  if (view === "changes") return [name, ["assets", "规模变化", "assets"], ["allocationChanges", "仓位变化"],
    ["industryChanges", "行业变化"], ["holdingChanges", "完整持仓名单变化"]];
  const metric = key => [`ret${key}`, returnColumns[key], `ret${key}`, `mdd${key}`];
  const returns = (listPeriod === "long" ? ["1y", "3y", "5y"] : ["1m", "3m", "6m", "1y"]).map(metric);
  const ytd = metric("Ytd");
  const benchmark = ["benchmark", "业绩比较基准"];
  if (workspace === "all") return [["name", "基金概况"], size, ...[...returns, ytd].map(column => column.slice(0, 3)), ["category", "基金分类"],
    ["risks", "分类核心指标"], benchmark, ["navDate", "净值日期"]];
  if (equity) return [name, ["industry", "行业权重", "industry"], size, ...returns,
    ["tenure", "现任经理任期", "tenureReturn", "tenureDrawdown"], ytd, ["currentRisk", "当前回撤"], ["stock", "股票仓位"]];
  const profile = [["name", "基金名称"], ["manager", "基金经理"], ["established", "成立时间"], size, benchmark, ...returns, ytd];
  if (workspace === "pure-bond") return [...profile, ["leverage", "杠杆"], ["duration", "久期"], ["weights", "券种结构"]];
  const sectors = [["industrySector", "板块权重"], ["industry", "行业权重"]];
  if (workspace === "mixed-bond") return [...profile, ["leverage", "杠杆"], ["duration", "久期"], ["weights", "券种结构"],
    ["stock", "股票仓位"], ["convertible", "转债仓位"], ...sectors];
  return [...profile, ["convertible", "转债仓位"], ["stock", "股票仓位"], ["leverage", "杠杆"], ...sectors];
}

export function industryWeights(disclosure, level) {
  return disclosure?.industryLevels?.[level] ?? (level === "level1" ? disclosure?.industries : null);
}

export function managerNames(items) {
  if (!Array.isArray(items)) return typeof items === "string" ? [items] : [];
  return items.flatMap(manager => typeof manager === "string" ? [manager]
    : manager?.name ? [[manager.name, manager.startDate ?? manager.start].filter(Boolean).join(" ")] : []);
}

function industryComposition(ui, weights, date, level, selected, noStocks = false) {
  const {node} = ui;
  const source = (weights || []).filter(item => item?.name && Number.isFinite(item.value) && item.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "zh-CN"));
  const cell = node("td", "industry-composition-cell");
  if (selected) cell.append(node("small", "industry-selected-weight", `所选权重 · ${selected.name} ${Number.isFinite(selected.value)
    ? `${(selected.value * 100).toFixed(1)}%` : "未披露"}`));
  if (!source.length) {
    cell.append(node("span", "industry-empty", noStocks ? "无股票持仓" : date ? "该层级暂无行业映射" : "暂无完整行业披露"));
    if (noStocks && date) cell.append(node("small", "fund-code", `${date} · 资产配置披露`));
    return cell;
  }
  const labels = {sector: "板块", level1: "中信一级", level2: "中信二级", level3: "中信三级"};
  const percent = n => `${(n * 100).toFixed(n > 0 && n < .001 ? 2 : 1)}%`;
  const colors = {科技: "#537d8d", 消费: "#ac674c", 制造: "#8b8b52", 金融: "#a47b9c", 周期: "#c49a50", 医疗: "#629286",
    电子: "#537d8d", 通信: "#ac674c", 基础化工: "#8b8b52", "电力设备及新能源": "#c49a50",
    医药: "#629286", 港股: "#7f8563", 未映射: "#a29b91", UNKNOWN: "#a29b91"};
  const fallback = ["#ac674c", "#537d8d", "#8b8b52", "#a47b9c", "#c49a50", "#629286", "#b87779", "#727fa1",
    "#9d785b", "#83a4a0", "#ad9b77", "#7f8563", "#bb8070", "#6f99b0", "#b19bc1", "#c3ad66"];
  const color = name => colors[name] || fallback[[...name].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0) % fallback.length];
  const total = source.reduce((sum, row) => sum + row.value, 0);
  const top = source.slice(0, 3);
  const remaining = source.slice(3);
  const remainingName = `其他${remaining.length}个已披露${level === "sector" ? "板块" : "行业"}`;
  const bar = node("div", "industry-bar");
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", `${labels[level]}分布，占净值，合计${percent(total)}`);
  for (const item of [...top, ...(remaining.length ? [{name: remainingName, value: remaining.reduce((sum, row) => sum + row.value, 0)}] : [])]) {
    const segment = node("span");
    segment.style.flexBasis = `${item.value / Math.max(1, total) * 100}%`;
    segment.style.backgroundColor = item.name === remainingName ? "#a8a097" : color(item.name);
    segment.tabIndex = 0;
    segment.setAttribute("role", "img");
    segment.title = `${item.name} · 占净值 ${percent(item.value)}`;
    segment.setAttribute("aria-label", segment.title);
    bar.append(segment);
  }
  const remainder = total < 1 - 1e-10 ? `其余净值比例 ${percent(1 - total)}` : "";
  if (remainder) {
    const segment = node("span", "industry-remainder");
    segment.style.flexBasis = `${(1 - total) * 100}%`;
    segment.tabIndex = 0;
    segment.title = remainder;
    segment.setAttribute("role", "img");
    segment.setAttribute("aria-label", remainder);
    bar.append(segment);
  }
  const legend = node("div", "industry-bar-legend");
  const labelItem = item => {
    const label = node("span", null, `${item.name} ${percent(item.value)}`);
    label.style.setProperty("--industry-color", color(item.name));
    return label;
  };
  legend.append(...top.map(labelItem));
  const details = node("details", "industry-bar-details");
  details.append(node("summary", null, `全部 ${source.length} 项 · 合计 ${percent(total)}`));
  const all = node("div", "industry-bar-legend");
  all.append(...source.map(labelItem));
  if (remainder) all.append(node("small", "industry-uncovered", remainder));
  details.append(all);
  cell.append(bar, legend, details, node("small", "fund-code", [date || "报告期未提供", labels[level], "占净值", total > 1 ? "条长按合计缩放" : ""].filter(Boolean).join(" · ")));
  return cell;
}

export function enhancedCells(row, disclosure, extra, filters, ui) {
  const { node, dataCell, amountWithDate, weightCell, signedNumber, signedClass, percent, decimal, position, empty } = ui;
  const { workspace, industryView } = filters;

  function combined(...items) {
    const cell = node("td", "combined-cell");
    for (const [label, value, date] of items) {
      if (value == null || value === empty) continue;
      const metric = node("div", "row-indicator");
      metric.append(node("span", null, label), node("strong", null, value));
      if (date) metric.append(node("small", null, date));
      cell.append(metric);
    }
    if (!cell.childElementCount) cell.textContent = empty;
    return cell;
  }

  function pairedReturns(key, drawdownKey = key.replace("ret", "mdd"), startDate) {
    const value = extra?.[key] ?? row[key] ?? disclosure?.[key];
    const drawdown = extra?.[drawdownKey] ?? row[drawdownKey] ?? disclosure?.[drawdownKey];
    const cell = node("td", "period-cell");
    const main = Number.isFinite(value) ? `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%` : empty;
    cell.append(node("strong", signedClass(value), main),
      node("small", `fund-code ${signedClass(drawdown)}`, `${key === "retYtd" ? "年度回撤" : "回撤"} ${percent(drawdown)}`));
    if (startDate) cell.append(node("small", "fund-code", `${startDate}起`));
    return cell;
  }

  const managers = managerNames(extra?.managers ?? disclosure?.managers ?? disclosure?.manager ?? row.managerName);
  const benchmark = disclosure?.benchmark || row.benchmark;
  const stock = percent(disclosure?.stockWeight);
  const convertible = percent(disclosure?.convertibleWeight);
  const holdingDate = disclosure?.holdingsDate;
  const reportDate = disclosure?.asOf;
  const priorDate = disclosure?.priorAsOf;
  const stockDate = disclosure?.stockWeightDate || reportDate;
  const convertibleDate = disclosure?.convertibleWeightDate || reportDate;
  const duration = Number.isFinite(disclosure?.disclosedDuration) ? `${decimal.format(disclosure.disclosedDuration)} 年` : empty;
  const leverage = Number.isFinite(disclosure?.leverage) ? `${decimal.format(disclosure.leverage)} 倍` : empty;
  const industry = industryWeights(disclosure, industryView);
  const rankWeights = filters.weightName ? industryWeights(disclosure, filters.weightLevel) : null;
  const selectedWeight = filters.weightName ? { name: filters.weightName,
    value: rankWeights?.length ? rankWeights.find(item => item.name === filters.weightName)?.value ?? 0 : null } : null;
  const major = industry?.reduce((best, entry) => Number.isFinite(entry.value) && (!best || entry.value > best.value) ? entry : best, null);
  const risks = combined(["股票仓位", stock, stockDate], ["转债仓位", convertible, convertibleDate],
    ["久期", duration, disclosure?.disclosedDurationDate], ["行业", major ? `${major.name} ${percent(major.value)}` : empty, disclosure?.industryDate]);
  const category = dataCell(row.category || "未分类");
  const categoryWorkspace = workspaceForCategory(row.category);
  if (workspace === "all" && categoryWorkspace !== "all") {
    const categoryLink = node("a", "category-cell-link", workspaces[categoryWorkspace].label);
    categoryLink.href = `./index.html?category=${workspaceRoute(categoryWorkspace)}#overview`;
    category.replaceChildren(categoryLink, node("small", "fund-code", row.category));
    const locate = node("a", "category-cell-link locate-category", "定位到分类列表 ↗");
    const query = new URLSearchParams({ category: workspaceRoute(categoryWorkspace), locate: row.code, returnTo: "samples" });
    locate.href = `./index.html?${query}#samples`;
    locate.dataset.locateCode = row.code;
    locate.dataset.locateWorkspace = categoryWorkspace;
    risks.append(locate);
  }
  const changes = disclosure?.change;
  const reportSpan = priorDate && reportDate ? `${priorDate} → ${reportDate}` : null;
  const pp = value => signedNumber(Number.isFinite(value) ? value * 100 : null, num => `${decimal.format(num)} 个百分点`);
  const riskReturn = pairedReturns("ret1y");
  const currentRisk = amountWithDate(percent(extra?.currentDrawdown));
  currentRisk.append(node("small", "fund-code", `近1年收益 · ${position || "样本不足"}`));
  riskReturn.append(node("small", "fund-code", position || "同日可比样本不足"));

  return {
    managers, benchmark,
    cells: { category, risks,
      manager: dataCell(managers.join("、") || empty), established: dataCell(row.established || empty, "date-cell"),
      benchmark: dataCell(benchmark || empty, "benchmark-cell"), stock: amountWithDate(stock, stockDate),
      convertible: amountWithDate(convertible, convertibleDate),
      industry: industryComposition(ui, industry, disclosure?.stockWeight === 0 ? stockDate : disclosure?.industryDates?.[industryView] ?? disclosure?.industryDate ?? holdingDate, industryView, selectedWeight, disclosure?.stockWeight === 0),
      industrySector: industryComposition(ui, industryWeights(disclosure, "sector"), disclosure?.industryDates?.sector ?? disclosure?.industryDate ?? holdingDate, "sector", "", disclosure?.stockWeight === 0),
      top10: amountWithDate(percent(disclosure?.top10Weight), disclosure?.top10Date ?? holdingDate),
      holdingsDate: dataCell(holdingDate || empty, "date-cell"),
      allocations: combined(["股票", stock, stockDate], ["转债", convertible, convertibleDate]),
      concentration: combined(["前十大", percent(disclosure?.top10Weight), disclosure?.top10Date ?? holdingDate], ["杠杆", leverage, reportDate]),
      durationHoldings: combined(["披露久期", duration, disclosure?.disclosedDurationDate], ["完整持仓", holdingDate || empty]),
      riskReturn, currentRisk,
      tenure: pairedReturns("tenureReturn", "tenureDrawdown", extra?.tenureStart ?? disclosure?.tenureStart),
      allocationChanges: combined(["股票", pp(changes?.stockWeight), reportSpan], ["转债", pp(changes?.convertibleWeight), reportSpan],
        ["杠杆", signedNumber(changes?.leverage, num => `${decimal.format(num)} 倍`), reportSpan]),
      industryChanges: weightCell(changes?.industryLevels?.[industryView] ?? changes?.industryWeights, changes?.industryPeriod || reportSpan, true),
      holdingChanges: dataCell(changes?.holdingsSummary || empty, "benchmark-cell"),
      ...Object.fromEntries(Object.keys(returnColumns).map(key => [`ret${key}`, pairedReturns(`ret${key}`)])),
    },
  };
}
