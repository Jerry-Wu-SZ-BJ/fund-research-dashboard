import { returnColumns, workspaceForCategory, workspaceRoute, workspaces } from "./workspace.mjs";

export function workspaceColumns(workspace, view) {
  const name = ["name", "基金 / 经理", "name"];
  const size = ["assets", "合计规模", "assets"];
  const equity = workspace === "active-equity";
  if (view === "performance") return [name, ["riskReturn", "近1年 / 同类位置", "ret1y"], ["drawdown", "近1年最大回撤", "mdd1y"],
    size, ["risks", "主要风险暴露"]];
  if (view === "portfolio") return equity
    ? [name, size, ["stock", "股票仓位"], ["industry", "行业权重", "industry"], ["top10", "前十大权重"], ["holdingsDate", "完整持仓日期"]]
    : [name, size, ["allocations", "股票 / 转债"], ["industry", "主要行业"], ["concentration", "前十大 / 杠杆"], ["durationHoldings", "久期 / 持仓日期"]];
  if (view === "changes") return [name, ["assets", "规模变化", "assets"], ["allocationChanges", "仓位变化"],
    ["industryChanges", "行业变化"], ["holdingChanges", "完整持仓名单变化"]];
  const returns = Object.entries(returnColumns).map(([key, label]) => [`ret${key}`, label, `ret${key}`, `mdd${key}`]);
  const [recent, quarter, half, year, ytd] = returns;
  const benchmark = ["benchmark", "业绩比较基准"];
  if (workspace === "all") return [["name", "基金概况", "name"], size, ...returns, ["category", "基金分类", "category"],
    ["risks", "分类核心指标"], benchmark, ["navDate", "净值日期", "navDate"]];
  if (equity) return [name, ["industry", "行业权重", "industry"], size, recent, quarter, half, year,
    ["tenure", "现任经理任期"], ytd, ["currentRisk", "当前回撤 / 同类位置"], ["stock", "股票仓位"]];
  const profile = [["name", "基金名称", "name"], ["manager", "基金经理"], ["established", "成立时间"], size, benchmark, ...returns];
  const sectors = [["industrySector", "板块权重"], ["industry", "行业权重", "industry"]];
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

  function pairedReturns(key) {
    const value = extra?.[key] ?? row[key];
    const drawdownKey = key.replace("ret", "mdd");
    const drawdown = extra?.[drawdownKey] ?? row[drawdownKey];
    const cell = node("td", "period-cell");
    cell.append(node("strong", signedClass(value), signedNumber(value, percent)));
    if (Number.isFinite(drawdown)) cell.append(node("small", "fund-code", `回撤 ${percent(drawdown)}`));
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
    const query = new URLSearchParams({ category: workspaceRoute(categoryWorkspace), q: row.code, returnTo: "samples" });
    locate.href = `./index.html?${query}#samples`;
    risks.append(locate);
  }
  const changes = disclosure?.change;
  const reportSpan = priorDate && reportDate ? `${priorDate} → ${reportDate}` : null;
  const pp = value => signedNumber(Number.isFinite(value) ? value * 100 : null, num => `${decimal.format(num)} 个百分点`);
  const riskReturn = pairedReturns("ret1y");
  const currentRisk = amountWithDate(percent(extra?.currentDrawdown), row.navDate);
  if (position) for (const cell of [riskReturn, currentRisk]) cell.append(node("small", "fund-code", position));

  return {
    managers, benchmark,
    cells: { category, risks,
      manager: dataCell(managers.join("、") || empty), established: dataCell(row.established || empty, "date-cell"),
      benchmark: dataCell(benchmark || empty, "benchmark-cell"), stock: amountWithDate(stock, stockDate),
      convertible: amountWithDate(convertible, convertibleDate),
      industry: weightCell(industry, disclosure?.industryDates?.[industryView] ?? disclosure?.industryDate ?? holdingDate),
      industrySector: weightCell(industryWeights(disclosure, "sector"), disclosure?.industryDates?.sector ?? disclosure?.industryDate ?? holdingDate),
      top10: amountWithDate(percent(disclosure?.top10Weight), disclosure?.top10Date ?? holdingDate),
      holdingsDate: dataCell(holdingDate || empty, "date-cell"),
      allocations: combined(["股票", stock, stockDate], ["转债", convertible, convertibleDate]),
      concentration: combined(["前十大", percent(disclosure?.top10Weight), disclosure?.top10Date ?? holdingDate], ["杠杆", leverage, reportDate]),
      durationHoldings: combined(["披露久期", duration, disclosure?.disclosedDurationDate], ["完整持仓", holdingDate || empty]),
      riskReturn, currentRisk,
      tenure: combined(["任期收益", percent(extra?.tenureReturn ?? disclosure?.tenureReturn), extra?.tenureStart ?? disclosure?.tenureStart],
        ["任期最大回撤", percent(extra?.tenureDrawdown ?? disclosure?.tenureDrawdown), extra?.tenureStart ?? disclosure?.tenureStart]),
      allocationChanges: combined(["股票", pp(changes?.stockWeight), reportSpan], ["转债", pp(changes?.convertibleWeight), reportSpan],
        ["杠杆", signedNumber(changes?.leverage, num => `${decimal.format(num)} 倍`), reportSpan]),
      industryChanges: weightCell(changes?.industryLevels?.[industryView] ?? changes?.industryWeights, changes?.industryPeriod || reportSpan, true),
      holdingChanges: dataCell(changes?.holdingsSummary || empty, "benchmark-cell"),
      ...Object.fromEntries(Object.keys(returnColumns).map(key => [`ret${key}`, pairedReturns(`ret${key}`)])),
    },
  };
}
