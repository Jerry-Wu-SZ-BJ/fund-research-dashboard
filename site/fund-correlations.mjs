const windows = [
  ["1m", "近1月", 1, 12], ["3m", "近3月", 3, 35], ["6m", "近6月", 6, 70], ["ytd", "今年以来", 0, 12],
  ["1y", "近1年", 12, 12], ["3y", "近3年", 36, 24], ["5y", "近5年", 60, 24],
];
const dailyWindows = [
  ["1m", "近1月"], ["2m", "近2月"], ["3m", "近3月"], ["6m", "近6月"], ["ytd", "今年以来"],
  ["1y", "近1年"], ["3y", "近3年"], ["5y", "近5年"], ["all", "可得历史"],
];
const groupLabels = { bond: "债券财富指数", broad_style: "宽基与风格指数", industry: "Choice东财一级行业指数" };
const pointDate = /^\d{4}-\d{2}-\d{2}$/;
const validCode = /^\d{6}\.(OF|SH|SZ|BJ)$/;
const number = value => Number.isFinite(value) ? value.toFixed(3) : "—";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function reading(rows) {
  const reliable = new Map();
  for (const item of rows || []) {
    const [date, value] = Array.isArray(item) ? item : [item.date, item.value];
    if (!pointDate.test(date || "") || !Number.isFinite(Date.parse(date)) || !Number.isFinite(value) || value <= 0) continue;
    if (reliable.has(date) && reliable.get(date) !== value) reliable.set(date, null);
    else reliable.set(date, value);
  }
  return [...reliable].filter(([, value]) => value != null).sort(([left], [right]) => left.localeCompare(right));
}

function pairedLevels(left, right) {
  const index = new Map(right.map(([date, value], position) => [date, { value, prior: right[position - 1]?.[0] }]));
  return left.flatMap(([date, value], position) => index.has(date)
    ? [{ date, fund: value, index: index.get(date).value,
      adjacent: index.get(date).prior === left[position - 1]?.[0] }]
    : []);
}

function byMonth(points) {
  const months = new Map();
  for (const row of points) months.set(row.date.slice(0, 7), row);
  return [...months.values()];
}

function monthsBefore(date, months) {
  const source = new Date(date + "T00:00:00Z");
  const target = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth() - months, 1));
  const limit = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(source.getUTCDate(), limit));
  return target.toISOString().slice(0, 10);
}

function contiguousMonth(earlier, later) {
  const monthNumber = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  return monthNumber(later) === monthNumber(earlier) + 1;
}

function periodReturns(pair, historyEnd, window) {
  const [key, , months, min] = window;
  const monthly = ["1y", "3y", "5y"].includes(key);
  const start = key === "ytd" ? historyEnd.slice(0, 4) + "-01-01" : monthsBefore(historyEnd, months);
  const samples = (monthly ? byMonth(pair) : pair).flatMap((row, i, observations) => {
    const previous = observations[i - 1];
    if (!previous || row.date < start || row.date > historyEnd ||
        !(monthly ? contiguousMonth(previous.date, row.date) : row.adjacent)) return [];
    return [{ date: row.date, fund: row.fund / previous.fund - 1, index: row.index / previous.index - 1 }];
  });
  return samples.length >= min ? samples : [];
}

function coefficient(rows) {
  if (rows.length < 2) return null;
  const count = rows.length;
  const fundMean = rows.reduce((sum, row) => sum + row.fund, 0) / count;
  const indexMean = rows.reduce((sum, row) => sum + row.index, 0) / count;
  let cross = 0, fundVariance = 0, indexVariance = 0;
  for (const row of rows) {
    const fund = row.fund - fundMean, index = row.index - indexMean;
    fundVariance += fund * fund;
    indexVariance += index * index;
    cross += fund * index;
  }
  return fundVariance > 0 && indexVariance > 0 ? Math.max(-1, Math.min(1, cross / Math.sqrt(fundVariance * indexVariance))) : null;
}

function candidateIndices(groups, workspace) {
  const equity = groups?.["active-equity"];
  const mixed = groups?.["mixed-bond"];
  const offered = workspace === "pure-bond" ? mixed?.indices || [] :
    [...(mixed?.indices || []), ...(equity?.indices || []), ...(equity?.trackingIndices || []), ...(groups?.convertible?.indices || [])];
  const values = new Map();
  for (const series of offered) {
    if (!series.code || !series.name || !series.points?.length) continue;
    const group = /^CBA\d+\.CS$/i.test(series.code) ? "bond" : "broad_style";
    if (workspace === "pure-bond" && group !== "bond") continue;
    if ((values.get(series.code)?.points.length || 0) < series.points.length) values.set(series.code, { ...series, group });
  }
  return [...values.values()];
}

export function indexCorrelationWindows(nav, groups, workspace) {
  const levels = reading(nav);
  if (levels.length < 2) return () => [];
  const end = levels.at(-1)[0];
  const matrices = candidateIndices(groups, workspace).map(series => ({ ...series, match: pairedLevels(levels, reading(series.points)) }));
  const memo = new Map();
  return key => {
    const window = windows.find(([id]) => id === key);
    if (!window) return [];
    if (memo.has(key)) return memo.get(key);
    const rows = matrices.flatMap(series => {
      const sample = periodReturns(series.match, end, window);
      const correlation = coefficient(sample);
      if (!Number.isFinite(correlation) || correlation <= 0) return [];
      return [{ code: series.code, name: series.name, group: series.group,
        correlation, count: sample.length, start: sample[0].date, end: sample.at(-1).date }];
    }).sort((left, right) => right.correlation - left.correlation || left.code.localeCompare(right.code));
    memo.set(key, rows);
    return rows;
  };
}

function card(title, subtitle) {
  const panel = element("article", "panel fund-study-card fund-corr-card");
  const heading = element("div", "fund-corr-heading");
  heading.append(element("h3", "", title));
  if (subtitle) heading.append(element("span", "", subtitle));
  panel.append(heading);
  return panel;
}

function selectWindow(label, options, selected, visible = false) {
  const holder = element("label", "fund-corr-control");
  const title = element("span", visible ? "" : "sr-only", label);
  const select = element("select");
  for (const [value, description] of options) {
    const option = element("option", "", description);
    option.value = value;
    select.append(option);
  }
  select.value = selected;
  holder.append(title, select);
  return [holder, select];
}

function table(headers, rows, label) {
  const scroller = element("div", "table-scroll fund-corr-table");
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", label);
  const table = element("table", "research-table");
  const head = table.createTHead().insertRow();
  for (const title of headers) {
    const th = element("th", "", title);
    th.scope = "col";
    head.append(th);
  }
  const body = table.createTBody();
  for (const cells of rows) {
    const row = body.insertRow();
    for (const value of cells) {
      const cell = row.insertCell();
      cell.append(value == null ? "—" : value);
    }
  }
  scroller.append(table);
  return scroller;
}

function fundLink(row, detailHref) {
  if (!validCode.test(row.code || "")) return element("strong", "", row.name || row.code);
  const link = element("a", "", row.name || row.code);
  link.href = detailHref?.(row.code) || `./fund.html?code=${encodeURIComponent(row.code)}`;
  return link;
}

function compareValue(row) {
  const result = element("strong", "", number(row.correlation));
  if (row.start && row.end && row.count) result.title = `${row.start} 至 ${row.end} · ${row.count} 个共同收益观测`;
  return result;
}

function uniquePeers(rows, current) {
  const result = new Map();
  for (const row of rows || []) {
    if (!Number.isFinite(row.correlation) || !validCode.test(row.code || "") || row.code === current.code ||
        (row.product && row.product === current.product)) continue;
    result.set(row.product || row.code, row);
  }
  return [...result.values()];
}

function groupedIndices(rows, workspace) {
  const result = [];
  const groupOrder = workspace === "pure-bond" ? ["bond"] : workspace === "mixed-bond" ?
    ["bond", "broad_style", "industry"] : ["broad_style", "industry", "bond"];
  for (const group of groupOrder) {
    const chosen = rows.filter(row => row.group === group).slice(0, 12);
    if (!chosen.length) continue;
    const section = element("section", "fund-corr-index-group");
    section.append(element("h4", "", groupLabels[group]),
      table(["代码", "名称", "口径", "相关系数"], chosen.map(row => [
        row.code, element("strong", "", row.name), group === "bond" ? "财富" : "价格", compareValue(row),
      ]), groupLabels[group]));
    result.push(section);
  }
  return result;
}

function representativePanel(workspace, current, nav, groups, data, detailHref) {
  const panel = element("div", "fund-corr-generic");
  const heading = element("header", "fund-corr-intro");
  heading.append(element("h2", "", "同类基金与代表指数相关性"),
    element("p", "fund-disclosure-note", "近 1／3／6 月及今年以来按日收益，近 1／3／5 年按月收益。左右卡片可独立切换。"));
  const grid = element("div", "fund-corr-pair");
  const peerCard = card("与其他基金相关性", "按所选窗口频率 · 正相关 TOP");
  const indexCard = card("与其他指数相关性", workspace === "pure-bond" ?
    "vs 各类中债财富指数 · 分组正相关 TOP" : "vs 宽基、风格与其他可用指数 · 分组正相关 TOP");
  const [peerPicker, peerSelect] = selectWindow("其他基金相关性窗口", windows, "ytd");
  const [indexPicker, indexSelect] = selectWindow("其他指数相关性窗口", windows, "ytd");
  const peerOut = element("div"), indexOut = element("div");
  peerCard.append(peerPicker, peerOut);
  indexCard.append(indexPicker, indexOut);
  grid.append(peerCard, indexCard);
  panel.append(heading, grid, element("p", "fund-disclosure-note",
    "短窗口至少 12／35／70 个共同交易日。每日收益要求两条序列有相同的前后观测日。月收益取各月最后共同可得日。"));
  let candidates;
  function showPeers() {
    const rows = uniquePeers(data?.windows?.[peerSelect.value]?.peers, current).filter(row => row.correlation > 0)
      .sort((a, b) => b.correlation - a.correlation).slice(0, 12);
    peerOut.replaceChildren(rows.length ? table(["代码", "名称", "管理人", "相关系数"], rows.map(row => [
      row.code, fundLink(row, detailHref), Array.isArray(row.manager) ? row.manager.join("、") : row.manager || row.company, compareValue(row),
    ]), "与其他基金相关性") : element("p", "empty", data ? "该窗口共同样本不足。" : "当前版本暂无已核验的同类基金相关性排名。"));
  }
  function showIndices() {
    candidates ||= indexCorrelationWindows(nav, groups, workspace);
    const rows = groupedIndices(candidates(indexSelect.value), workspace);
    indexOut.replaceChildren(...(rows.length ? rows : [
      element("p", "empty", nav?.length ? "该窗口暂无达到共同样本要求的正相关指数。" : "当前版本暂无可用日频复权净值。"),
    ]));
  }
  peerSelect.addEventListener("change", showPeers);
  indexSelect.addEventListener("change", showIndices);
  showPeers();
  showIndices();
  return panel;
}

function creditPeerPanel(workspace, current, data, detailHref) {
  const panel = card("同类基金相关性");
  panel.append(element("p", "fund-disclosure-note", workspace === "mixed-bond" ?
    "一级和二级债同池，按产品合并份额并剔除自身。各基金使用实际净值截止日。" :
    "转债基金独立比较，按产品合并份额并剔除自身。各基金使用实际净值截止日。"));
  const [picker, select] = selectWindow("区间", dailyWindows, "1y", true);
  const output = element("div", "fund-corr-credit-output");
  panel.append(picker, output);
  const draw = () => {
    const window = data?.daily?.[select.value];
    const ordered = uniquePeers(window?.rows, current).sort((a, b) => b.correlation - a.correlation);
    const limit = Math.min(12, Math.floor(ordered.length / 2));
    const note = window?.start && window?.end ? `区间 ${window.start} 至 ${window.end}。同类池 ${window.poolSize} 个组合，有效比较 ${window.validPeers} 个。` :
      "当前版本暂无该窗口已核验的同类基金相关性排名。";
    const ranking = (name, list) => {
      const holder = element("section", "fund-corr-credit-list");
      holder.append(element("h4", "", name), list.length ? table(["基金", "相关系数", "共同有效日"], list.map(row => [
        fundLink(row, detailHref), compareValue(row), String(row.count ?? "—"),
      ]), name) : element("p", "empty", "共同样本不足。"));
      return holder;
    };
    output.replaceChildren(element("p", "fund-disclosure-note", note),
      ranking("相关性最高的同类基金", ordered.slice(0, limit)),
      ranking("相关性最低的同类基金", limit ? ordered.slice(-limit).reverse() : []));
  };
  select.addEventListener("change", draw);
  draw();
  return panel;
}

export function correlationsPanel({ workspace, row, nav, groups, peers, detailHref } = {}) {
  if (!row || !["pure-bond", "active-equity", "mixed-bond", "convertible"].includes(workspace)) return null;
  const section = element("section", "fund-study-wide fund-corr-root");
  if (!["mixed-bond", "convertible"].includes(workspace)) {
    section.append(representativePanel(workspace, row, nav, groups, peers, detailHref));
    return section;
  }
  section.append(creditPeerPanel(workspace, row, peers, detailHref));
  const fold = element("details", "fund-study-fold fund-corr-fold");
  fold.append(element("summary", "", "既有基金与代表指数相关性（原统计口径）"));
  fold.addEventListener("toggle", () => {
    if (fold.open && fold.childElementCount === 1) fold.append(representativePanel(workspace, row, nav, groups, peers, detailHref));
  });
  section.append(fold);
  return section;
}
