const bondCode = "CBA00101.CS";
const equityCode = "000906.SH";
const dayMs = 86400000;
const number = (value, digits, percent = false, signed = false) => {
  if (!Number.isFinite(value)) return "—";
  const amount = percent ? value * 100 : value;
  return `${signed && value > 0 ? "+" : ""}${amount.toFixed(digits)}${percent ? "%" : ""}`;
};
const average = array => array.length ? array.reduce((sum, value) => sum + value, 0) / array.length : null;
const compound = (items, key) => items.reduce((wealth, point) => wealth * (1 + point[key]), 1);

function node(tag, text, className) {
  const output = document.createElement(tag);
  if (className) output.className = className;
  if (text != null) output.textContent = text;
  return output;
}

function stdev(values) {
  if (values.length < 2) return null;
  const mean = average(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

function beta(items) {
  if (items.length < 3) return null;
  const fund = average(items.map(point => point.fund));
  const equity = average(items.map(point => point.equity));
  const covariance = items.reduce((sum, point) => sum + (point.fund - fund) * (point.equity - equity), 0);
  const variance = items.reduce((sum, point) => sum + (point.equity - equity) ** 2, 0);
  return variance > 0 ? covariance / variance : null;
}

function capture(items) {
  if (!items.length) return null;
  const equity = compound(items, "equity") ** (1 / items.length) - 1;
  const fund = compound(items, "fund") ** (1 / items.length) - 1;
  return Math.abs(equity) > 1e-12 ? fund / equity : null;
}

export function weeklyEvaluationRows(nav, indices) {
  const benchmark = code => new Map((indices?.find(item => item.code === code)?.points || []).map(point => [point.date, point.value]));
  const bonds = benchmark(bondCode);
  const equities = benchmark(equityCode);
  const rows = new Map();
  for (const { date, value } of [...(nav || [])].sort((a, b) => a.date.localeCompare(b.date))) {
    const t = new Date(`${date}T00:00:00Z`);
    const bond = bonds.get(date);
    const equity = equities.get(date);
    if (!Number.isFinite(t.getTime()) || ![value, bond, equity].every(level => Number.isFinite(level) && level > 0)) continue;
    t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7);
    rows.set(t.toISOString().slice(0, 10), { date, fund: value, bond, equity });
  }
  return [...rows.values()];
}

export function fiveDimensionMetrics(history, years) {
  if (history.length < 13) return null;
  const finish = history.at(-1).date;
  const target = new Date(`${finish}T00:00:00Z`);
  target.setUTCFullYear(target.getUTCFullYear() - years);
  const planned = target.toISOString().slice(0, 10);
  // The screen must not label shorter published history as a longer window.
  if (history[0].date > planned) return null;
  const initial = history.findLastIndex(point => point.date < planned);
  const rows = history.slice(Math.max(0, initial));
  const returns = rows.slice(1).map((next, index) => {
    const previous = rows[index];
    const fund = next.fund / previous.fund - 1;
    const bond = next.bond / previous.bond - 1;
    const equity = next.equity / previous.equity - 1;
    return { fund, equity, proxy: .8 * bond + .2 * equity };
  });
  if (returns.length < 12) return null;
  const equityBeta = beta(returns);
  const excess = returns.map(point => point.fund - point.proxy);
  const tracking = stdev(excess);
  const funds = returns.map(point => point.fund);
  const equity = returns.map(point => point.equity);
  const rolling = Math.min(52, Math.max(13, Math.round(returns.length / years)));
  let wins = 0;
  let winsTotal = 0;
  for (let end = rolling; end <= returns.length; end++) {
    const period = returns.slice(end - rolling, end);
    if (compound(period, "fund") > compound(period, "proxy")) wins++;
    winsTotal++;
  }
  const rollingBetas = [];
  for (let end = 26; end <= returns.length; end++) {
    const value = beta(returns.slice(end - 26, end));
    if (Number.isFinite(value)) rollingBetas.push(value);
  }
  let peak = rows[0], previousPeak = peak, trough = peak, maxDrawdown = 0;
  for (const point of rows) {
    if (point.fund > peak.fund) peak = point;
    const drawdown = point.fund / peak.fund - 1;
    if (drawdown < maxDrawdown) {
      maxDrawdown = drawdown;
      previousPeak = peak;
      trough = point;
    }
  }
  const recovery = rows.find(point => point.date > trough.date && point.fund >= previousPeak.fund);
  const up = capture(returns.filter(point => point.equity > 0));
  const down = capture(returns.filter(point => point.equity < 0));
  return {
    start: rows[0].date, end: finish, observations: returns.length,
    rollingWinRate: winsTotal ? wins / winsTotal : null, winsTotal,
    alpha: Number.isFinite(equityBeta) ? (average(funds) - equityBeta * average(equity)) * 52 : null,
    informationRatio: tracking > 1e-12 ? average(excess) / tracking * Math.sqrt(52) : null,
    maxDrawdown,
    downside: Math.sqrt(average(funds.map(item => Math.min(item, 0) ** 2)) * 52),
    recoveryDate: recovery?.date, recoveryDays: recovery ? (Date.parse(recovery.date) - Date.parse(previousPeak.date)) / dayMs : null,
    beta: equityBeta, betaVolatility: stdev(rollingBetas), betaCount: rollingBetas.length,
    up, down, captureRatio: Number.isFinite(up) && Number.isFinite(down) && Math.abs(down) > 1e-12 ? up / down : null,
  };
}

function dimensionCard(index, name, guidance, metrics) {
  const card = node("article", null, "evaluation-dimension-card");
  const heading = node("div", null, "evaluation-dimension-title");
  heading.append(node("span", String(index).padStart(2, "0")), node("h3", name), node("p", guidance));
  const grid = node("dl", null, "evaluation-metrics");
  for (const [label, value, note] of metrics) {
    const metric = node("div");
    metric.append(node("dt", label), node("dd", value), node("small", note));
    grid.append(metric);
  }
  card.append(heading, grid);
  return card;
}

function managementPanel(data) {
  const panel = node("article", null, "panel evaluation-management");
  panel.append(node("h3", "05 · 管理能力（定性尽调）"), node("p", "只列有来源的定性证据，量化区保留原始指标。"));
  const manager = (data.managers || []).map(item => {
    if (typeof item === "string") return item;
    return item?.name ? [item.name, item.startDate ? `${item.startDate} 起任` : null].filter(Boolean).join(" ") : null;
  }).filter(Boolean).join("、") || "经理姓名缺失";
  const checks = [
    ["核心人物 · 从业年限", manager, "从业起点和历任履历待核"],
    ["核心人物 · 产品评价", "本基金历史业绩", "同策略产品与决策归属待核"],
    ["团队与协作 · 团队稳定性", "待尽调", "成员、变更和分工记录"],
    ["团队与协作 · 协作模式", "待尽调", "投委会、风控与流程材料"],
    ["公司平台 · 实力与文化", data.company || "公司字段缺失", "平台资源与制度的独立证据"],
    ["公司平台 · 产品与资源倾斜", "待尽调", "产品定位与资源投入证据"],
  ];
  const wrap = node("div", null, "evaluation-management-wrap");
  const table = node("table", null, "evaluation-management-table");
  const head = node("thead");
  const labels = node("tr");
  for (const title of ["观察项", "当前可见信息", "仍需证据"]) labels.append(node("th", title));
  head.append(labels);
  const body = node("tbody");
  for (const items of checks) {
    const row = node("tr");
    for (const item of items) row.append(node("td", item));
    body.append(row);
  }
  table.append(head, body);
  wrap.append(table);
  panel.append(wrap);
  return panel;
}

function methodologyPanel() {
  const panel = node("article", null, "panel evaluation-method");
  panel.append(node("h3", "方法与代理口径"));
  const grid = node("div", null, "evaluation-method-grid");
  const rows = [
    ["同类代理", "使用复权净值及两条指数的共同观测。每周取最后共同有效日，周收益代理按 80% 中债新综合财富（总值）和 20% 中证800 合成。相邻有效周点收益按 52 周年化，审计行同时列出缺失日历周。"],
    ["权益市场因子", "中证800用于 Jensen's Alpha、权益 Beta 和上下行捕获。滚动 Beta 以 26 个观测计算。修复天数从最大回撤对应的前高日起算。"],
    ["持仓集中度", "同报告期可核季度前十大股票占基金净值权重的平方和。持仓报告期和公告日另列。"],
    ["量化与定性", "各项指标独立展示。管理能力按可核履历与公开资料陈列，并列出尚待尽调的证据。"],
  ];
  for (const [title, desc] of rows) {
    const block = node("div");
    block.append(node("strong", title), node("p", desc));
    grid.append(block);
  }
  panel.append(grid);
  return panel;
}

export function evaluationPanel(data) {
  const published = data?.evaluation;
  const ownData = published ? [] : weeklyEvaluationRows(data?.nav, data?.indices);
  if (!published && !ownData.length) return null;
  const shell = node("section", null, "fund-study-wide fund-evaluation");
  const header = node("div", null, "fund-evaluation-heading");
  const label = node("label", "评价窗口", "evaluation-window-control");
  const window = node("select");
  for (const years of [1, 3, 5]) {
    const option = node("option", `近${years}年`);
    option.value = years;
    window.append(option);
  }
  window.value = "3";
  label.append(window);
  const title = node("div");
  title.append(node("span", "FIVE-DIMENSION PROFILE"), node("h3", "固收+五维评价"));
  header.append(title, label);
  const output = node("div", null, "evaluation-output");
  output.setAttribute("aria-live", "polite");
  shell.append(header, node("p",
    "评价按收益能力、风控能力、策略稳定性、市场适应性和管理能力展开。量化部分使用本基金复权净值、两条市场指数和同期披露持股。",
    "evaluation-lead"), output);
  const sourceStart = published?.historyStart ?? ownData[0]?.date;
  const sourceEnd = published?.historyEnd ?? ownData.at(-1)?.date;

  function paint() {
    const selected = published ? published.windows?.[window.value] : fiveDimensionMetrics(ownData, Number(window.value));
    const value = selected && (!selected.status || selected.status === "available") ? selected : null;
    output.replaceChildren();
    if (value) {
      const hhi = published?.stockHhi;
      const hasHhi = Number.isFinite(hhi?.value);
      const hhiText = hasHhi ? hhi.value.toFixed(4) : "不适用 / 无当期披露";
      const hhiDate = hhi?.announcementDate ? `公告 ${hhi.announcementDate}` : hhi?.observedAsOf ? `已核验 ${hhi.observedAsOf}` : null;
      const hhiNote = [hhi?.reportDate, hasHhi ? hhiDate : hhi?.reason]
        .filter(Boolean).join(" · ") || "同期前十大持股待核";
      const audits = node("div", null, "evaluation-audit-strip");
      const numeric = [value.rollingWinRate, value.alpha, value.informationRatio, value.maxDrawdown, value.downside,
        value.beta, value.betaVolatility, hhi?.value, value.up, value.down, value.captureRatio].filter(Number.isFinite).length;
      audits.append(node("span", `评价区间 ${value.start}—${value.end}`),
        node("span", `${value.observations} 个共同周收益观测${value.missingWeeks ? ` · 空周 ${value.missingWeeks}` : ""}`),
        node("span", `12 项量化指标中 ${numeric + 1} 项可解释`));
      const grid = node("div", null, "evaluation-dimension-grid");
      grid.append(
        dimensionCard(1, "收益能力", "关注主动收益的持续性和效率", [
          ["滚动胜率", number(value.rollingWinRate, 1, true), `${value.winsTotal} 个滚动窗口`],
          ["Jensen's Alpha", number(value.alpha, 2, true, true), "中证800 · 年化"],
          ["信息比率", number(value.informationRatio, 2), "相对 80/20 代理"]]),
        dimensionCard(2, "风控能力", "观察损失深度、下行波动与修复效率", [
          ["最大回撤（周频）", number(value.maxDrawdown, 2, true), `${value.start}—${value.end}`],
          ["下行标准差", number(value.downside, 2, true), "周频年化"],
          ["修复天数", Number.isFinite(value.recoveryDays) ? `${value.recoveryDays} 天` : "尚未修复",
            value.recoveryDate ? `修复于 ${value.recoveryDate}` : "截至窗口终点"]]),
        dimensionCard(3, "策略稳定性", "核对权益风险暴露、漂移与集中度", [
          ["权益 Beta", number(value.beta, 3), "相对中证800"],
          ["Beta 波动率", number(value.betaVolatility, 3), `${value.betaCount} 个 26 周窗口`],
          ["前十大持股 HHI", hhiText, hhiNote]]),
        dimensionCard(4, "市场适应性", "观察上涨参与和下跌防御", [
          ["上涨捕获率", number(value.up, 1, true), "中证800 上涨周"],
          ["下跌捕获率", number(value.down, 1, true), "中证800 下跌周"],
          ["捕获比率", number(value.captureRatio, 2), "上涨捕获 / 下跌捕获"]]),
      );
      output.append(audits, grid);
    } else {
      const scope = sourceStart && sourceEnd ? `共同观测 ${sourceStart} 至 ${sourceEnd}` : "尚无有效共同观测";
      const start = selected?.requiredStart ? `。所选窗口需要覆盖 ${selected.requiredStart}` : "";
      output.append(node("p", `所选近 ${window.value} 年的完整共同周频历史不足。${scope}${start}。`, "panel evaluation-missing"));
    }
    output.append(managementPanel(data), methodologyPanel());
  }
  paint();
  window.addEventListener("change", paint);
  return shell;
}
