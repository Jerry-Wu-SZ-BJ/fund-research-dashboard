import { validDate } from "./workspace.mjs";
import { linesChart } from "./pure-market.mjs";

const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("zh-CN");

function monthStart(day, months) {
  const date = new Date(`${day}T00:00:00Z`);
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(originalDay, last));
  return date.toISOString().slice(0, 10);
}

export function indexInterval(index, start, end) {
  const observations = (index.points ?? []).filter(point => validDate(point?.date) && point.date >= start && point.date <= end
    && Number.isFinite(point.value) && point.value > 0).sort((a, b) => a.date.localeCompare(b.date));
  const base = { name: index.name, code: index.code, kind: index.kind, count: observations.length,
    start: observations[0]?.date, end: observations.at(-1)?.date };
  if (observations.length < 2) return { ...base, points: [] };
  const first = observations[0];
  const last = observations.at(-1);
  let high = first.value;
  let drawdown = 0;
  for (const { value } of observations) {
    high = Math.max(high, value);
    drawdown = Math.min(drawdown, value / high - 1);
  }
  return {
    ...base, change: last.value / first.value - 1, drawdown,
    points: observations.map(({ date, value }) => ({ date, value: value / first.value * 100 })),
  };
}

function indexedDateInput(node, label, value, min, max) {
  const field = node("label", "index-date-field", label);
  const input = node("input");
  Object.assign(input, { type: "date", value, min, max });
  input.setAttribute("aria-label", label);
  field.append(input);
  return [field, input];
}

const indexChartColors = ["#9a2034", "#b68945", "#376a80", "#687c4b", "#916e92", "#758395"];
const indexContexts = {
  equity: {
    title: "股票市场概览",
    intro: "先看大盘、中盘、小盘指数的涨跌，了解市场风格。再看最大回撤，了解期间曾经历多深的下跌。",
    indices: ["000300.SH", "000905.SH", "000852.SH", "000906.SH", "000001.SH"],
    brief: [["000300.SH", "沪深300 · 大盘股票"], ["000905.SH", "中证500 · 中盘股票"],
      ["000852.SH", "中证1000 · 小盘股票"], ["000906.SH", "中证800 · 沪深主要股票"]],
  },
  primary: {
    title: "一级债适用市场概览",
    intro: "先看普通债与信用债的表现，再看转债带来的市场变化。债券财富指数包含票息再投资，转债指数展示价格回报。基金的实际表现取决于仓位和持券。",
    indices: ["CBA00101.CS", "CBA00601.CS", "CBA01201.CS", "CBA02001.CS", "CBA07501.CS", "000832.SH"],
    brief: [["CBA00101.CS", "中债综合 · 普通债"], ["CBA00601.CS", "中债国债 · 利率债"],
      ["CBA02001.CS", "中债企业债 · 信用债"], ["000832.SH", "中证转债 · 可转债"]],
  },
  secondary: {
    title: "二级债适用市场概览",
    intro: "把普通债、股票和转债分开观察，了解各类市场的涨跌。债券财富指数包含票息再投资，股票和转债展示价格回报。各基金的实际配置比例不同。",
    indices: ["CBA00101.CS", "CBA00601.CS", "CBA02001.CS", "000906.SH", "000832.SH"],
    brief: [["CBA00101.CS", "中债综合 · 普通债"], ["CBA02001.CS", "中债企业债 · 信用债"],
      ["000906.SH", "中证800 · 股票"], ["000832.SH", "中证转债 · 可转债"]],
  },
  convertible: {
    title: "可转债市场",
    intro: "先看转债指数的涨跌，再看样本价格、转股溢价和成交集中度。转股溢价反映转债价格高于按当日条件转换成股票后价值的比例。样本范围和实际日期分别标明。",
    indices: ["000832.SH", "000906.SH", "CBA00101.CS"],
  },
};

function indexMarketChart(ui, series, label, format = value => decimal.format(value)) {
  const { node } = ui;
  const host = node("div", "index-chart");
  const lines = series.map(line => ({ ...line, points: line.points.filter(point => validDate(point.date) && Number.isFinite(point.value)) }))
    .filter(line => line.points.length > 1);
  if (!lines.length) {
    host.append(node("p", "index-note", "当前区间缺少可比较曲线。"));
    return host;
  }
  const legend = node("div", "index-chart-legend");
  const svgNode = (tag, attrs, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const valid = lines.flatMap(line => line.points);
  const dates = [...new Set(valid.map(point => point.date))].sort(), times = dates.map(Date.parse);
  const first = times[0], last = times.at(-1);
  const minimum = Math.min(...valid.map(point => point.value)), maximum = Math.max(...valid.map(point => point.value));
  const x = time => 50 + (time - first) / (last - first || 1) * 680;
  const y = value => 145 - (value - minimum) / (maximum - minimum || 1) * 115;
  const svg = svgNode("svg", { viewBox: "0 0 780 180", role: "img", tabindex: 0,
    "aria-label": `${label}。悬停或用左右方向键查看数值` });
  svg.append(svgNode("title", {}, label), svgNode("path", { d: "M50 20V145H730", fill: "none", stroke: "#cfd6db" }),
    svgNode("text", { x: 5, y: 25 }, format(maximum)), svgNode("text", { x: 5, y: 145 }, format(minimum)),
    svgNode("text", { x: 50, y: 171 }, dates[0]), svgNode("text", { x: 645, y: 171 }, dates.at(-1)));
  const maps = lines.map((line, i) => {
    const color = indexChartColors[i % indexChartColors.length];
    const note = node("span", null, `● ${line.name}`);
    note.style.color = color;
    legend.append(note);
    const d = line.points.map(({ date, value }, j) => `${j ? "L" : "M"}${x(Date.parse(date)).toFixed(2)},${y(value).toFixed(2)}`).join(" ");
    svg.append(svgNode("path", { d, fill: "none", stroke: color, "stroke-width": 2 }));
    return new Map(line.points.map(p => [p.date, p.value]));
  });
  const cursor = svgNode("line", { y1: 20, y2: 145, stroke: "#736b60", "stroke-dasharray": "3 3" });
  svg.append(cursor);
  const readout = node("output", "index-chart-readout");
  let selected = dates.length - 1;
  function show(index) {
    selected = Math.max(0, Math.min(dates.length - 1, index));
    const date = dates[selected];
    cursor.setAttribute("x1", x(times[selected]));
    cursor.setAttribute("x2", x(times[selected]));
    readout.textContent = `${date} · ${lines.map(({ name }, i) => {
      const value = maps[i].get(date);
      return `${name} ${Number.isFinite(value) ? value.toFixed(3) : "该日无值"}`;
    }).join("；")}`;
  }
  svg.addEventListener("pointermove", event => {
    const transform = svg.getScreenCTM();
    if (!transform) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    const timestamp = first + (p.x - 50) / 680 * (last - first);
    let low = 0, high = times.length - 1;
    while (low < high) {
      const pivot = (low + high) >> 1;
      if (times[pivot] < timestamp) low = pivot + 1; else high = pivot;
    }
    show(low && Math.abs(times[low - 1] - timestamp) < Math.abs(times[low] - timestamp) ? low - 1 : low);
  });
  svg.addEventListener("keydown", event => {
    const position = { Home: 0, End: dates.length - 1, ArrowLeft: selected - 1, ArrowRight: selected + 1 }[event.key];
    if (position === undefined) return;
    event.preventDefault(); show(position);
  });
  show(selected);
  host.append(legend, svg, readout);
  return host;
}

function indexMarketCard(ui, label, value, caption) {
  const el = ui.node("div", "index-market-card");
  el.append(ui.node("span", null, label), ui.node("strong", null, value), ui.node("small", null, caption));
  return el;
}

function intervalExplorer(container, available, type, convertible, ui) {
  const { node, table, percent } = ui;
  const { title, intro, brief, indices: codes } = indexContexts[type];
  const isConvertible = type === "convertible";
  const indices = codes.map(code => available.find(index => index.code === code) || { code, name: code, points: [] });
  const market = node("section", "index-explorer");
  market.append(node("h3", null, title), node("p", "index-market-intro", intro));
  const observed = indices.flatMap(series => (series.points ?? []).map(point => point.date)).filter(validDate).sort();
  if (!observed.length) {
    market.append(node("p", "empty", "本版暂无可核验的指数日行情。"));
    container.append(market);
    return;
  }
  const min = observed[0], max = observed.at(-1);
  const cutoff = monthStart(max, 3);
  const yearStart = `${max.slice(0, 4)}-01-01`;
  const beta = node("div", "index-beta");

  function rangeBlock(heading, initialStart = cutoff, initialEnd = max, comparisonRange = false) {
    const body = node("section", "index-interval");
    const toolbar = node("div", "index-toolbar");
    const [startField, start] = indexedDateInput(node, comparisonRange ? "对比开始" : "观察开始", initialStart, min, max);
    const [endField, end] = indexedDateInput(node, comparisonRange ? "对比结束" : "观察结束", initialEnd, min, max);
    const reset = node("button", "button", "近三个月");
    reset.type = "button";
    toolbar.append(startField, endField);
    if (!comparisonRange) toolbar.append(reset);
    const content = node("div", "index-interval-data");
    body.append(toolbar, content);
    const paint = () => {
      const from = start.value, to = end.value;
      if (!validDate(from) || !validDate(to) || from > to) {
        content.replaceChildren(node("p", "empty", "请选择早于结束日的开始日期。"));
        if (isConvertible && !comparisonRange) beta.replaceChildren();
        return;
      }
      const results = indices.map(index => indexInterval(index, from, to));
      const metrics = node("div", "index-market-cards");
      const readout = node("p", "index-market-readout");
      if (!comparisonRange && isConvertible) {
        const main = results[0];
        const latest = convertible?.history?.rollingBeta?.findLast(point => point.date <= to && Number.isFinite(point.value));
        metrics.append(indexMarketCard(ui, "中证转债 · 区间涨跌", percent(main.change),
          main.count > 1 ? `${main.start} 至 ${main.end}` : "当前区间数据不足"),
          indexMarketCard(ui, "中证转债 · 最大回撤", percent(main.drawdown), `${count.format(main.count)}个实际价格观察日`),
          ...convertibleCards(convertible, percent).map(args => indexMarketCard(ui, ...args)));
        readout.textContent = (main.count > 1
          ? `从${main.start}到${main.end}，中证转债${main.change < 0 ? "下跌" : "上涨"}${percent(Math.abs(main.change))}，区间最大回撤${percent(Math.abs(main.drawdown))}。`
          : "当前观察区间没有足够的转债指数价格。") + (latest
          ? ` 截至${latest.date}，最近${count.format(latest.n ?? 60)}个共同收益观察的股市联动β为${decimal.format(latest.value)}。` : "");
        const rangePoints = (convertible?.history?.rollingBeta || []).filter(point => point.date >= from && point.date <= to);
        const linked = node("section", "index-sample-panel");
        linked.append(node("h3", null, "转债与股市的联动"),
          indexMarketChart(ui, [{ name: "转债相对中证800的滚动β", points: rangePoints }], "转债与中证800的历史收益联动"),
          node("p", "index-note", "β衡量转债指数日收益随股票指数变化的幅度。使用最近60个共同收益观察。β上升表示这段时间对股市变化更敏感。"));
        beta.replaceChildren(linked);
      } else if (!comparisonRange) {
        for (const [code, name] of brief || []) {
          const entry = results.find(result => result.code === code);
          metrics.append(indexMarketCard(ui, `${name} · 区间涨跌`, percent(entry?.change),
            `${entry?.kind === "wealth" ? "含票息再投资" : "价格回报"} · 最大回撤 ${percent(entry?.drawdown)}\n${entry?.start || "—"} 至 ${entry?.end || "—"}`));
        }
        readout.textContent = "区间涨跌看这段时间涨了多少、跌了多少。最大回撤看期间从此前高点向下跌得最多的幅度。每项实际起止日期分别标明。";
      }
      const lines = [];
      const rows = results.map(entry => {
        const covered = entry.count > 1 && Date.parse(entry.start) - Date.parse(from) <= 14 * 86400000
          && Date.parse(to) - Date.parse(entry.end) <= 14 * 86400000;
        if (covered) lines.push(entry);
        return { name: entry.name, basis: entry.kind === "wealth" ? "财富回报（含票息再投资）" : "价格回报",
          start: entry.start || "—", end: entry.end || "—", count: count.format(entry.count),
          change: percent(entry.change), drawdown: percent(entry.drawdown),
          coverage: covered ? "区间有足够起止覆盖" : "起止覆盖不足/无数据" };
      });
      const panel = node("section", comparisonRange ? "index-sample-panel" : "index-window-panel");
      panel.append(node("h3", null, heading), indexMarketChart(ui, lines, "实际指数区间走势（期初100）"));
      const dates = node("details", "index-fold");
      dates.append(node("summary", null, "查看区间数据"), table("指数区间数据", [
        { key: "name", label: "指数" }, { key: "basis", label: "回报口径" }, { key: "start", label: "实际开始" },
        { key: "end", label: "实际结束" }, { key: "count", label: "观察数" }, { key: "change", label: "区间回报" },
        { key: "drawdown", label: "最大回撤" }, { key: "coverage", label: "覆盖" },
      ], rows));
      panel.append(dates, node("p", "index-note", "各指数实际起点为100。转债、股票用价格回报，普通债用含票息再投资的财富回报。"));
      content.replaceChildren(...(comparisonRange ? [] : [metrics, readout]), panel);
    };
    start.addEventListener("change", paint);
    end.addEventListener("change", paint);
    reset.addEventListener("click", () => { start.value = cutoff; end.value = max; paint(); resetComparison(); });
    paint();
    return { body, reset() { start.value = initialStart; end.value = initialEnd; paint(); } };
  }

  const mainRange = rangeBlock("当前观察区间：指数市场表现");
  market.append(mainRange.body);
  const comparison = node("details", "index-fold index-comparison");
  const comparisonRange = rangeBlock("对比区间：指数市场表现", yearStart, max, true);
  comparison.append(node("summary", null, "增加一个对比区间"));
  comparison.append(comparisonRange.body);
  function resetComparison() {
    comparison.open = false;
    comparisonRange.reset();
  }
  market.append(comparison);
  if (isConvertible) {
    container.append(market);
    renderConvertibleMarket(container, convertible, ui);
    container.append(beta);
    return;
  }
  const methods = node("details", "index-fold");
  methods.append(node("summary", null, "指数范围、回报口径与数据覆盖"));
  const scope = {
    equity: "采用实际宽基股票指数价格。",
    primary: "利率、信用与转债市场分列。各一级债基实际仓位以自身披露为准。",
    secondary: "普通债财富、股票价格与转债价格分列。各二级债基实际配置比例由基金决定。",
  }[type];
  methods.append(node("p", "index-note", `${scope}各指数按自身实际可得日期展示。当前缓存最长观察日至 ${max}。`),
    node("p", "index-note", "绘制两端观测与所选日期相差不超过14个自然日的指数。起止日期、观察数和覆盖状态见各图的区间数据。"),
    node("p", "index-note", "股票与转债使用价格回报，普通债使用含票息再投资的财富回报。"));
  market.append(methods);
  container.append(market);
}

function convertibleCards(market, percent) {
  const latest = market?.latest ?? {};
  return [
    ["样本最新价格中位数", Number.isFinite(latest.priceMedian) ? `${decimal.format(latest.priceMedian)} 元` : "—",
      Number.isFinite(latest.priceN ?? latest.n) ? `${market.asOf} · ${count.format(latest.priceN ?? latest.n)}只有效` : "样本行情待补"],
    ["样本最新转股溢价中位数", percent(latest.premiumMedian),
      Number.isFinite(latest.premiumN) ? `${latest.premiumAsOf ?? market.asOf} · ${count.format(latest.premiumN)}只有效` : "样本行情待补"],
  ];
}

function renderConvertibleMarket(parent, market, ui) {
  const { node, table, percent } = ui;
  const panel = title => {
    const element = node("section", "index-sample-panel");
    element.append(node("h3", null, title));
    return element;
  };
  if (!market?.latest) {
    const empty = panel("价格、估值与交易活跃度");
    empty.append(node("p", "index-note", "可得转债样本的价格与交易统计正在补齐。"));
    parent.append(empty);
    return;
  }
  const { latest = {}, history = {} } = market;
  const panels = node("div", "index-sample-pair");
  const price = panel("样本价格处在什么位置");
  const priceSeries = history.priceMedian ?? [];
  price.append(indexMarketChart(ui, [{ name: "转债全价中位数（元/百元面值）", points: priceSeries }], "持券样本价格中位数"));
  if (priceSeries.length) {
    const last = priceSeries.at(-1);
    const valid = priceSeries.filter(point => Number.isFinite(point.value));
    const rank = valid.length ? percent(valid.filter(point => point.value <= last.value).length / valid.length) : "—";
    price.append(node("p", "index-note", `截至${last.date}，样本价格中位数为${decimal.format(last.value)}元，在${valid[0]?.date}至${last.date}的${count.format(valid.length)}个有效观察日中处于${rank}分位。`));
  }
  const parity = panel("相近平价的券，溢价多高");
  const parityRows = (market.premiumByParity ?? []).map(row => ({ name: row.name, n: count.format(row.n), median: percent(row.median) }));
  if (parityRows.length) {
    parity.append(table("同日平价分档", [{ key: "name", label: "平价区间" },
      { key: "median", label: "转股溢价中位数" }, { key: "n", label: "有效券数" }], parityRows));
  } else parity.append(node("p", "empty", "该估值日暂无可核验的同日平价与价格分档。"));
  const parityCount = (market.premiumByParity || []).reduce((total, row) => total + row.n, 0);
  parity.append(node("p", "index-note", `${latest.premiumAsOf ?? market.asOf} · ${count.format(parityCount)}只有同日价格与平价。平价是按当日转股条件换成股票后的价值。溢价是转债价格高于平价的比例。`));
  if (history.premiumMedian?.length > 1) {
    const premium = node("details", "index-fold");
    const known = history.premiumMedian.filter(point => Number.isFinite(point.value));
    const selected = known.at(-1);
    const rank = selected ? percent(known.filter(point => point.value <= selected.value).length / known.length) : "—";
    premium.append(node("summary", null, "查看样本溢价历史"),
      indexMarketChart(ui, [{ name: "样本转股溢价中位数（%）", points: known.map(point => ({ ...point, value: point.value * 100 })) }], "持券样本转股溢价历史"),
      node("p", "index-note", `${count.format(known.length)}个有效观察日。最新溢价中位数在样本历史中处于${rank}分位。`));
    parity.append(premium);
  }
  panels.append(price, parity);
  parent.append(panels);
  const trading = panel("样本成交是否集中");
  const tradingCards = node("div", "index-market-cards index-market-cards-three");
  const amountInHundredMillion = value => Number.isFinite(value) ? `${decimal.format(value)} 亿元` : "—";
  const datedTrading = history.turnover?.findLast(point => point.date === market.asOf);
  const datedBalance = history.balance?.findLast(point => point.date === market.asOf);
  tradingCards.append(indexMarketCard(ui, "当日成交额", amountInHundredMillion(latest.turnover), Number.isFinite(datedTrading?.n) ? `${count.format(datedTrading.n)}只成交额有效` : market.asOf),
    indexMarketCard(ui, "剩余规模", amountInHundredMillion(latest.balance), Number.isFinite(datedBalance?.n) ? `${count.format(datedBalance.n)}只余额记录` : market.asOf),
    indexMarketCard(ui, "成交额前十集中度", percent(latest.top10Share ?? latest.top10Concentration), "前十券成交额 / 样本成交额"));
  trading.append(tradingCards, node("p", "index-note", `${market.asOf} · 集中度越高，样本交易越集中在少数券上。`));
  const scope = node("details", "index-fold");
  scope.append(node("summary", null, "样本范围与尚缺指标"), node("p", "index-note", market.scope));
  for (const note of market.notes ?? []) scope.append(node("p", "index-note", note));
  parent.append(trading, scope);
}

const periods = { short: ["1w", "近一周"], medium: ["1m", "近一月"], long: ["3m", "近三月"] };
const mixedSubtypes = [
  { category: "", label: "两类总览" },
  { category: "混合债券型一级基金", label: "一级债基", key: "primary",
    description: "债券为主，先看普通债底仓与转债带来的波动。" },
  { category: "混合债券型二级基金", label: "二级债基", key: "secondary",
    description: "可直接配置股票，除了债券和转债，还要看股市波动。" },
];
const groupLabels = ["收益前20%", "前20%～40%", "中间20%", "后20%～40%", "收益后20%"];
const mainCodes = {
  equity: ["000300.SH", "000852.SH", "000922.CSI", "000001.SH"],
  primary: ["CBA00101.CS", "000832.SH"],
  secondary: ["CBA00101.CS", "000832.SH", "000300.SH"],
  hybrid: ["CBA00101.CS", "000832.SH", "000300.SH"],
  convertible: ["000832.SH", "000906.SH", "CBA00101.CS"],
};
const marketTitles = {
  equity: "上证、大小盘与红利走势",
  primary: "普通债与转债走势",
  secondary: "普通债、转债与股票走势",
  hybrid: "一级、二级共同面对的市场",
  convertible: "转债、股票与普通债走势",
};
const oneDecimalPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1, minimumFractionDigits: 1 });
const signedPercent = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const signed = value => Number.isFinite(value) ? signedPercent.format(value) : "暂无";
const tone = value => value > 0 ? "market-up" : value < 0 ? "market-down" : "";

function pairRow(ui, label, value, valueTone) {
  const { node } = ui;
  const row = node("div", "survey-pair");
  row.append(node("span", null, label), node("strong", valueTone, value));
  return row;
}

function disclosure(ui, label, ...children) {
  const details = ui.node("details", "survey-details");
  details.append(ui.node("summary", null, label), ...children);
  return details;
}

function stripCard(ui, label, value, caption, color) {
  const card = ui.node("div", "survey-stat");
  card.append(ui.node("span", null, label), ui.node("strong", color, value), ui.node("small", null, caption));
  return card;
}

function periodReport(group, key, type) {
  const report = group.periods?.[key];
  if (type !== "primary" && type !== "secondary") return report;
  const category = mixedSubtypes.find(item => item.key === type).category;
  const item = group.subtypes?.[type]?.periods?.[key];
  if (item || !report) return item;
  const stats = report.subgroups?.find(row => row.name === category);
  return stats ? { start: report.start, end: report.end, ...stats, series: report.series?.slice(1) } : undefined;
}

function plottedIndices(indices, report) {
  return indices.map(index => {
    const result = indexInterval(index, report.start, report.end);
    return { ...result, points: result.points.map(({ date, value }) => ({ date, value: value / 100 - 1 })) };
  }).filter(index => index.points.length > 1);
}

function bandLookup(members, report, type, options, ui, searchState) {
  const { node } = ui;
  const block = node("div", "survey-lookup");
  const field = node("label", null, type === "hybrid" ? "我的基金属于哪一类？" : "我的基金在什么位置？");
  const query = node("input");
  query.type = "search";
  query.placeholder = "输入基金名称或代码";
  query.autocomplete = "off";
  query.value = searchState.query;
  field.append(query);
  const example = node("button", "survey-text-button");
  example.type = "button";
  const defaultCode = { equity: "000541", primary: "000014", hybrid: "000014" }[type];
  const exampleCode = members.some(row => row.code?.startsWith(defaultCode ?? "!")) ? defaultCode
    : members[Math.floor(members.length / 2)]?.code?.split(".")[0];
  example.hidden = !exampleCode;
  example.textContent = exampleCode ? `试查 ${exampleCode}` : "";
  const result = node("div", "survey-result");
  result.setAttribute("aria-live", "polite");
  function paint() {
    const value = query.value.trim().toLowerCase();
    searchState.query = query.value;
    result.hidden = !value;
    result.replaceChildren();
    if (!value) return;
    const exact = members.find(row => row.code?.toLowerCase() === value || row.code?.split(".")[0] === value);
    const matches = exact ? [exact] : members.filter(row => row.name?.toLowerCase().includes(value) || row.code?.toLowerCase().includes(value));
    if (!matches.length) {
      result.append("当前分类、所选区间的有效样本中没有匹配基金。可尝试简称、六位代码或切换分类。");
      return;
    }
    if (matches.length > 1) {
      result.append(`匹配 ${count.format(matches.length)} 只。`);
      for (const row of matches.slice(0, 6)) {
        const choose = node("button", "button", `${row.name} · ${row.code}`);
        choose.type = "button";
        choose.addEventListener("click", () => { query.value = row.code; paint(); });
        result.append(choose);
      }
      return;
    }
    const fund = matches[0];
    result.append(node("strong", null, fund.name || fund.code), ` · ${fund.code}　`);
    if (type === "hybrid") {
      const target = mixedSubtypes.find(item => item.category === fund.category);
      if (!target) return;
      const go = node("button", "survey-text-button", `进入${target.label}查看这只基金 →`);
      go.type = "button";
      go.addEventListener("click", () => options.onSubtype?.(target.category, fund.code));
      result.append(target.label, "　", go);
      return;
    }
    if (Number.isFinite(fund.ret) && fund.rank > 0 && report.n > 0) {
      const group = Math.floor((fund.rank - 1) * 5 / report.n);
      const gap = fund.ret - report.median;
      result.append("区间收益 ", node("strong", tone(fund.ret), signed(fund.ret)),
        "，位于", node("strong", null, groupLabels[group]),
        `。比同类基金中位数${gap < 0 ? "低" : "高"} ${decimal.format(Math.abs(gap) * 100)} 个百分点。 `);
    } else result.append("本窗口缺少有效起止净值，同类分组暂无。 ");
    const link = node("a", null, "查看基金详情 →");
    link.href = options.fundLink?.(fund.code) ?? `fund.html?code=${encodeURIComponent(fund.code)}`;
    result.append(link);
  }
  example.addEventListener("click", () => { query.value = exampleCode; paint(); query.focus(); });
  query.addEventListener("input", paint);
  if (searchState.query) paint();
  else result.hidden = true;
  block.append(field, example, result);
  return block;
}

function compactMarket(report, catalogue, type, ui, searchState) {
  const { node } = ui;
  const panel = ui.panel(marketTitles[type]);
  panel.classList.add("survey-market-chart");
  const header = node("div", "survey-chart-heading");
  header.append(panel.firstElementChild);
  const shanghai = catalogue.find(index => index.code === "000001.SH");
  if (type !== "equity") {
    const field = node("label", "survey-chart-option");
    const input = node("input");
    input.type = "checkbox";
    input.disabled = !shanghai;
    input.checked = searchState.shanghai;
    input.addEventListener("change", () => { searchState.shanghai = input.checked; paint(); });
    field.append(input, " 对照上证指数");
    header.append(field);
  }
  const content = node("div");
  panel.append(header, content);
  function paint() {
    const primary = mainCodes[type].map(code => catalogue.find(index => index.code === code)).filter(Boolean);
    if (type !== "equity" && searchState.shanghai && shanghai) primary.push(shanghai);
    let lines = plottedIndices(primary, report);
    if (!lines.length) lines = (report.series ?? []).slice(1);
    content.replaceChildren(linesChart(ui, lines, { aria: `${marketTitles[type]}，逐交易日查看` }),
      node("p", "context-note", "移动鼠标、在图中横向拖动或使用 ← → 键，查看同一天的累计涨跌。"));
    const otherDates = lines.filter(line => line.start && (line.start !== report.start || line.end !== report.end));
    if (otherDates.length) content.append(node("p", "context-note", otherDates.map(line =>
      `${line.name}实际从 ${line.start} 至 ${line.end}。`).join("")));
    if (type === "convertible") return;
    const extraCodes = type === "equity" ? ["000905.SH", "399006.SZ", "000688.SH", "HSI.HI"]
      : ["CBA07501.CS", "CBA01201.CS", "CBA00601.CS", "CBA02001.CS"].filter(code => !mainCodes[type].includes(code));
    const after = extraCodes.map(code => catalogue.find(entry => entry.code === code)).filter(Boolean);
    const extras = plottedIndices(after, report);
    const extraContent = extras.length ? extras.map(line => pairRow(ui, `${line.name} · 区间收盘`, signed(line.points.at(-1).value)))
      : [node("p", "context-note", "本区间没有其他通过口径核验的指数行情。")];
    content.append(disclosure(ui, type === "equity" ? "更多宽基、板块与港股" : "更多债券指数", ...extraContent));
  }
  paint();
  return panel;
}

function coreReturnStrip(report, indices, type, ui) {
  const { node } = ui;
  const matched = plottedIndices(mainCodes[type].slice(0, 2).map(code => indices.find(index => index.code === code)).filter(Boolean), report);
  const benchmark = matched[0]?.points.at(-1)?.value;
  const summary = node("p", "survey-readout");
  const difference = report.median - benchmark;
  if (Number.isFinite(benchmark)) {
    summary.append(matched.map(index => `${index.name} ${signed(index.points.at(-1).value)}`).join("，") + "。");
    if (Number.isFinite(report.median) && matched[0].start === report.start && matched[0].end === report.end) {
      summary.append(`同类基金收益中位数比${matched[0].name}${difference < 0 ? "低" : "高"} ${decimal.format(Math.abs(difference) * 100)} 个百分点。`);
    }
  }
  const stats = node("div", "survey-stats");
  stats.append(stripCard(ui, "同类基金收益中位数", signed(report.median), `有效 ${count.format(report.n)} / ${count.format(report.total)} 只`, tone(report.median)),
    stripCard(ui, "正收益基金占比", Number.isFinite(report.positive) ? oneDecimalPercent.format(report.positive) : "暂无",
      Number.isFinite(report.positive) ? `${count.format(Math.round(report.positive * report.n))} 只取得正收益` : "暂无有效份额"),
    stripCard(ui, "中间六成基金的收益", `${signed(report.low)} 至 ${signed(report.high)}`, "排除两端各 20% 后的范围"));
  return [summary, stats];
}

function debtCompanion(report, group, indices, type, ui) {
  const { node, panel, percent } = ui;
  if (type === "convertible") {
    const fixed = report.fixedSample;
    if (fixed !== undefined) {
      const dates = [report.start, report.end];
      const complete = Number.isSafeInteger(fixed?.n) && fixed.n > 0 &&
        [fixed.cbPrice, fixed.cbPremium].every(points => points?.length === 2 && dates.every((date, index) => {
          const point = points[index];
          return point?.[0] === date && Number.isFinite(point[1]) && point[2] === fixed.n;
        }));
      if (!complete) {
        const compare = panel("转债价格与溢价");
        compare.append(node("p", "context-note", "本窗口缺少可核对的期初或期末样本。"));
        return compare;
      }

      const compare = panel("转债价格和溢价怎么变？");
      const prices = fixed.cbPrice.map(([, value]) => value.toFixed(2));
      const premiums = fixed.cbPremium.map(([, value]) => value);
      const change = premiums[1] - premiums[0];
      const direction = change < 0 ? "−" : change > 0 ? "+" : "";
      compare.append(node("p", "context-note", `固定样本 ${count.format(fixed.n)} 只转债，区间内持续有行情。`),
        pairRow(ui, "价格中位数", `${prices.join(" → ")} 元`),
        pairRow(ui, "转股溢价率中位数", premiums.map(percent).join(" → ")),
        pairRow(ui, "溢价率变化", `${direction}${Math.abs(change * 100).toFixed(2)} 个百分点`),
        node("p", "context-note", "转股溢价表示买入转债比按当日正股价值换股多付的比例。样本按全段行情可得性固定，覆盖范围小于全部上市转债。"));
      return compare;
    }

    const compare = panel("转债价格和溢价怎么变？");
    const find = (key, date) => group.convertibleMarket?.history?.[key]?.find(point => point.date === date);
    const price = [report.start, report.end].map(day => find("priceMedian", day));
    const premium = [report.start, report.end].map(day => find("premiumMedian", day));
    const prices = price.every(Boolean) ? price.map(row => decimal.format(row.value)).join(" → ") + " 元" : "缺区间首尾同日价格";
    const premiums = premium.every(Boolean) ? premium.map(row => percent(row.value)).join(" → ") : "缺区间首尾同日溢价";
    compare.append(node("p", "context-note", `${report.start} 至 ${report.end} · 本站可得样本`),
      pairRow(ui, "价格中位数", prices), pairRow(ui, "转股溢价率中位数", premiums),
      pairRow(ui, "溢价率变化", premium.every(Boolean) ? `${decimal.format((premium[1].value - premium[0].value) * 100)} 个百分点` : "暂无"),
      node("p", "context-note", "转股溢价表示买入转债比按当日正股价值换股多付的比例。两端分别按实际可得样本统计。"));
    return compare;
  }
  const compare = panel(type === "primary" ? "一级债基与普通债、转债表现如何？" : "股票、转债的波动传到了基金吗？");
  const series = plottedIndices(mainCodes[type].map(code => indices.find(index => index.code === code)).filter(Boolean), report);
  compare.append(node("p", "context-note", "对照同一窗口的基金收益分布和市场回报。"),
    pairRow(ui, "基金收益中位数", signed(report.median), tone(report.median)),
    pairRow(ui, "中间六成基金的收益", `${signed(report.low)} 至 ${signed(report.high)}`),
    pairRow(ui, "获得正收益", Number.isFinite(report.positive) ? `${count.format(Math.round(report.positive * report.n))} / ${count.format(report.n)} 只` : "暂无"),
    node("p", "context-note", series.map(line => `${line.name} ${signed(line.points.at(-1).value)}`).join("，") + "。各基金持有的资产比例会影响净值反应。"));
  return compare;
}

function pairedDisclosure(report, type, ui) {
  const { node, panel, table, percent } = ui;
  const title = { primary: "哪些收益组在期初披露了更多转债？",
    secondary: "两端基金的股票和转债暴露差多少？",
    convertible: "不同收益组的转债基金，期初持仓有何差异？" }[type];
  const block = panel(title);
  const fields = [{ key: "convertible", label: "转债占净资产" }];
  if (type !== "primary") fields.push({ key: "stock", label: "股票占净资产" });
  const evidence = report.disclosureEvidence;
  const rows = (evidence?.bins ?? []).map((bin, index) => {
    const row = { group: groupLabels[index], n: count.format(bin.n), median: signed(bin.median) };
    for (const field of fields) {
      const metric = bin[field.key];
      row[field.key] = metric ? `${percent(metric.value)} · 有效 ${count.format(metric.n)} / ${count.format(bin.n)} 只` : "暂无数据";
    }
    return row;
  });
  block.append(node("p", "context-note", evidence?.asOf ? `仓位报告期 ${evidence.asOf}，按期初可核对的披露统计。每格显示中位数和有效样本。` : "本窗口尚无可核验的同期仓位分组。"));
  if (rows.length) block.append(table("收益分组与持仓指标", [{ key: "group", label: "收益分组" }, { key: "n", label: "组内只数" },
    { key: "median", label: "收益中位数" }, ...fields], rows));
  block.append(node("p", "context-note", "覆盖较少的组需要回到单基金披露复核。"));
  return block;
}

function mixedNavigation(options, ui) {
  const bar = ui.node("div", "survey-mixed-nav");
  bar.setAttribute("aria-label", "混合债基子类");
  for (const { category, label } of mixedSubtypes) {
    const button = ui.node("button", null, label);
    button.type = "button";
    button.setAttribute("aria-pressed", String((options.category || "") === category));
    button.addEventListener("click", () => options.onSubtype?.(category));
    bar.append(button);
  }
  return bar;
}

function mixedCards(group, key, options, ui) {
  const grid = ui.node("div", "survey-grid");
  for (const item of mixedSubtypes.slice(1)) {
    const report = periodReport(group, key, item.key);
    const box = ui.panel(item.label);
    box.classList.add("survey-disclosure-card");
    box.append(ui.node("p", "context-note", item.description));
    if (report) box.append(stripCard(ui, "收益中位数", signed(report.median), `有效收益样本 ${count.format(report.n)} / 目录 ${count.format(report.total)} 只`, tone(report.median)),
      pairRow(ui, "中间六成基金收益", `${signed(report.low)} 至 ${signed(report.high)}`),
      pairRow(ui, "取得正收益", Number.isFinite(report.positive) ? `${count.format(Math.round(report.positive * report.n))} / ${count.format(report.n)} 只` : "暂无"));
    const go = ui.node("button", "button", `进入${item.label} →`);
    go.type = "button";
    go.addEventListener("click", () => options.onSubtype?.(item.category));
    box.append(go);
    grid.append(box);
  }
  return grid;
}

function equityEvidence(group, report, ui, state) {
  const { node, panel, table, chart, percent } = ui;
  const ranked = report.sectorMarket?.rows ?? [];
  const benchmark = group.indices?.find(index => index.code === "000300.SH");
  const benchmarkLines = benchmark ? plottedIndices([benchmark], report)
    .filter(line => line.start === report.start && line.end === report.end) : [];
  const evidence = report.disclosureEvidence;
  const entries = [...new Set([...ranked.map(item => item.name),
    ...(evidence?.bins ?? []).flatMap(bin => Object.keys(bin.industries ?? {}))])];
  const allowed = new Set(entries);
  if (!allowed.has(state.industry)) state.industry = ranked[0]?.name ?? entries[0];
  const sectors = panel("哪些行业收益靠前，哪些靠后？");
  const legend = node("p", "context-note");
  const rankList = node("div", "survey-sector-list");
  sectors.append(legend, rankList);
  const body = panel("收益靠前和靠后的基金，此前重仓什么？");
  const heading = node("div", "survey-chart-heading");
  heading.append(body.firstElementChild);
  const selectLabel = node("label", "survey-chart-option", "查看行业 ");
  const select = node("select");
  select.disabled = !entries.length;
  for (const name of [...entries].sort((a, b) => a.localeCompare(b, "zh"))) {
    const option = node("option", null, name);
    option.value = name;
    select.append(option);
  }
  if (state.industry) select.value = state.industry;
  selectLabel.append(select);
  heading.append(selectLabel);
  const evidenceBody = node("div");
  body.append(node("p", "section-label", "基金持仓"), heading, evidenceBody);
  let stockProof, trend;

  function paint(openTrend = false) {
    const keepMiddle = rankList.querySelector("details")?.open ?? false;
    const keepStockProof = stockProof?.open ?? false;
    const keepTrend = openTrend || (trend?.open ?? false);
    const extremes = Math.max(...ranked.map(item => Math.abs(item.return)), 0);
    legend.textContent = report.sectorMarket?.start && report.sectorMarket?.end
      ? `${report.sectorMarket.start} 至 ${report.sectorMarket.end} · ${ranked.length} 个中信一级行业的 A 股等权样本 · ${ranked.filter(item => item.return > 0).length} 个上涨`
      : `本窗口尚无首尾可核验的 A 股复权等权行业样本。${report.sectorMarket?.coveredThrough ? `个股复权行情覆盖至 ${report.sectorMarket.coveredThrough}。` : ""}`;
    const line = item => {
      const row = node("button", "survey-sector");
      row.type = "button";
      row.setAttribute("aria-pressed", String(state.industry === item.name));
      const track = node("span", "survey-sector-track");
      const fill = node("i", tone(item.return));
      if (extremes) fill.style.width = `${Math.abs(item.return) / extremes * 49}%`;
      track.append(fill);
      row.append(node("span", null, item.name), track, node("strong", tone(item.return), signed(item.return)));
      row.addEventListener("click", () => {
        state.industry = item.name;
        select.value = item.name;
        paint(true);
        body.scrollIntoView({ block: "start" });
      });
      return row;
    };
    if (ranked.length > 6) {
      const middle = disclosure(ui, `展开中间 ${ranked.length - 6} 个行业`, ...ranked.slice(3, -3).map(line));
      middle.open = keepMiddle;
      rankList.replaceChildren(...ranked.slice(0, 3).map(line), node("hr", "survey-rule"), ...ranked.slice(-3).map(line), middle);
    } else rankList.replaceChildren(...ranked.map(line));
    if (ranked.length) rankList.append(node("p", "context-note", "点行业可联动下方走势与基金持仓。行业涨跌按可得成分股等权计算。"));
    const chosen = ranked.find(item => item.name === state.industry);
    const rows = (evidence?.bins ?? []).map((item, at) => ({ group: groupLabels[at],
      median: signed(item.median),
      industry: item.nKnown > 0 && state.industry
        ? `${percent(item.industries?.[state.industry] ?? 0)} · 有效 ${count.format(item.nKnown)} / ${count.format(item.n)} 只` : "暂无数据",
      top: item.nKnown > 0 ? `${percent(item.concentration)} · 有效 ${count.format(item.nKnown)} / ${count.format(item.n)} 只` : "暂无数据",
    }));
    const periodNote = evidence?.asOf
      ? `持仓报告期 ${evidence.asOf}。行业重仓占净资产取组内均值，前十大集中度取中位数。按收益排序切为五组。`
      : "本窗口暂无可核验的期初披露重仓数据。";
    evidenceBody.replaceChildren(node("p", "context-note", periodNote));
    if (rows.length) evidenceBody.append(table("收益分组与披露持仓", [
      { key: "group", label: "收益分组" }, { key: "median", label: "收益中位数" },
      { key: "industry", label: `${state.industry ?? "行业"}重仓占净资产` }, { key: "top", label: "前十大集中度" },
    ], rows));
    const common = node("div", "survey-grid");
    for (const index of [0, 4]) {
      const branch = node("div");
      const bin = evidence?.bins?.[index];
      branch.append(node("h4", null, groupLabels[index]));
      if (bin?.common?.length) branch.append(...bin.common.map(row => pairRow(ui, row.name, `${count.format(row.n)} / ${count.format(bin.nKnown)} 只持有`)));
      else branch.append(node("p", "context-note", "暂无有效披露持仓。"));
      common.append(branch);
    }
    stockProof = disclosure(ui, "两端组最常见的重仓股", common);
    trend = disclosure(ui, `看${state.industry ?? "行业"}的逐日走势与样本覆盖`, chosen
      ? chart([{ name: `${chosen.name}等权样本`, points: chosen.points }, ...benchmarkLines])
      : node("p", "context-note", "本窗口暂无有效行业日线。"),
    node("p", "context-note", Number.isFinite(chosen?.minCoverage) ? `各日可得成分股比例最低 ${percent(chosen.minCoverage)}。` : "日覆盖率暂无。"));
    stockProof.open = keepStockProof;
    trend.open = keepTrend;
    evidenceBody.append(stockProof, trend);
  }
  select.addEventListener("change", () => {
    state.industry = select.value;
    paint();
    select.focus({ preventScroll: true });
  });
  paint();
  return [sectors, body];
}

function estimatedEquity(group, ui) {
  const { node, panel, table, percent } = ui;
  const estimates = group.industry;
  const market = panel("主动权益基金的行业配置怎样变化？");
  const sample = estimates?.rows ?? [];
  const explain = estimates?.asOf ? `本版本最近核验的模型日期 ${estimates.asOf}。行业估计样本和市场净值窗口分别更新。` : "本版本暂无已校验的行业估计。";
  const sourceColumns = [{ key: "industry", label: "中信一级行业" }, { key: "mean", label: "等权均值" },
    { key: "median", label: "中位数" }, { key: "funds", label: "同日有效基金" }];
  market.append(node("p", "context-note", explain));
  if (sample.length && sourceColumns.length) {
    const mapped = sample.map(row => Object.fromEntries(sourceColumns.map(column => {
      const raw = row?.[column.key];
      return [column.key, column.key === "mean" || column.key === "median" ? percent(raw) : raw];
    })));
    market.append(disclosure(ui, `查看全部 ${sample.length} 个行业`, table("主动权益行业配置估计", sourceColumns, mapped)));
  }
  market.append(disclosure(ui, "估算与实际披露相差多少？", node("p", "context-note",
    "市场配置偏差需要行业估计与同一报告期完整披露配对核验。当前发布版保留现有核验结论，并在专题中显示实际模型日期。")));
  return market;
}

function advancedResearch(container, workspace, group, type, ui) {
  const { node } = ui;
  if (type === "hybrid") return;
  const advanced = node("details", "class-research");
  advanced.append(node("summary", null, "更多行情、研究指标与自定义区间"));
  container.append(advanced);
  advanced.addEventListener("toggle", () => {
    if (!advanced.open || advanced.childElementCount > 1) return;
    const section = node("div", "class-research-content");
    const indices = group.indices ?? [];
    const latestIndex = indices.map(item => item.asOf ?? item.points?.at(-1)?.date ?? "").sort().at(-1);
    section.append(node("p", "context-note", `净值 ${group.asOf ?? "—"} · 市场行情 ${latestIndex || "—"}${group.latestDisclosure?.asOf ? ` · 规模披露 ${group.latestDisclosure.asOf}` : ""}`));
    intervalExplorer(section, indices, type, workspace === "convertible" ? group.convertibleMarket : null, ui);
    advanced.append(section);
  });
}

export function renderClassResearch(parent, workspace, group, ui, options = {}) {
  const { node } = ui;
  const type = workspace === "active-equity" ? "equity" : workspace === "convertible" ? "convertible"
    : mixedSubtypes.find(item => item.category === options.category)?.key ?? "hybrid";
  const market = node("div", "category-survey");
  market.dataset.type = type;
  let period = options.period in periods ? options.period : "short";
  const state = { query: options.query ?? "", shanghai: type !== "primary", industry: "" };
  if (workspace === "mixed-bond") market.append(mixedNavigation(options, ui));
  const toolbar = node("div", "survey-window");
  const interval = node("span", "survey-window-date");
  const selectors = node("div", "survey-segments");
  selectors.setAttribute("aria-label", "全页观察区间");
  const content = node("div", "survey-main");
  toolbar.append(interval, selectors);
  market.append(toolbar, content);
  parent.append(market);

  function paint() {
    const [key] = periods[period];
    const report = periodReport(group, key, type);
    for (const button of selectors.children) button.setAttribute("aria-pressed", String(button.dataset.period === period));
    if (!report) {
      interval.textContent = "";
      content.replaceChildren(node("p", "empty", "所选观察区间暂无可核验的市场数据。"));
      return;
    }
    interval.textContent = `${report.start} 至 ${report.end}`;
    const indices = group.indices ?? [];
    const members = type === "hybrid" ? group.directory ?? report.funds ?? [] : report.funds ?? [];
    if (type === "hybrid") {
      content.replaceChildren(bandLookup(members, report, type, options, ui, state), mixedCards(group, key, options, ui),
        compactMarket(report, indices, type, ui, state));
    } else {
      const grid = node("div", "survey-grid");
      const [companion, equityBody] = type === "equity" ? equityEvidence(group, report, ui, state) : [debtCompanion(report, group, indices, type, ui)];
      grid.append(compactMarket(report, indices, type, ui, state), companion);
      content.replaceChildren(...coreReturnStrip(report, indices, type, ui), bandLookup(members, report, type, options, ui, state), grid);
      if (equityBody) content.append(equityBody, estimatedEquity(group, ui));
      else content.append(pairedDisclosure(report, type, ui));
    }
    const notes = Array.isArray(group.notes) ? group.notes : group.notes ? [group.notes] : [];
    content.append(disclosure(ui, "数据来源、样本与计算方法", ...notes.map(note => node("p", "context-note", note))));
  }
  for (const [key, [id, label]] of Object.entries(periods)) {
    const button = node("button", null, label);
    button.type = "button";
    button.dataset.period = key;
    button.disabled = !periodReport(group, id, type);
    button.addEventListener("click", () => { period = key; options.onPeriod?.(key); paint(); });
    selectors.append(button);
  }
  paint();
  if (!options.navDate || options.navDate === "latest") advancedResearch(market, workspace, group, type, ui);
  return market;
}
