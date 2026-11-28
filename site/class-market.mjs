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
  if (observations.length < 2) return { name: index.name, kind: index.kind, count: observations.length, points: [] };
  const first = observations[0];
  const last = observations.at(-1);
  let high = first.value;
  let drawdown = 0;
  for (const { value } of observations) {
    high = Math.max(high, value);
    drawdown = Math.min(drawdown, value / high - 1);
  }
  return {
    name: index.name, kind: index.kind, start: first.date, end: last.date,
    count: observations.length, change: last.value / first.value - 1, drawdown,
    points: observations.map(({ date, value }) => ({ date, value: value / first.value * 100 })),
  };
}

function indexedDateInput(node, label, value, min, max) {
  const field = node("label", "index-date-field", label);
  const input = node("input");
  Object.assign(input, { type: "date", value, min, max });
  field.append(input);
  return [field, input];
}

function intervalExplorer(container, indices, title, description, latestCards, ui) {
  const { node, chart, card, table, percent } = ui;
  const market = node("section", "index-explorer");
  market.append(node("h3", null, title), node("p", "context-note", description));
  const observed = indices.flatMap(series => (series.points ?? []).map(point => point.date)).filter(validDate).sort();
  if (!observed.length) {
    market.append(node("p", "empty", "本版暂无可核验的指数日行情。"));
    container.append(market);
    return;
  }
  const min = observed[0], max = observed.at(-1);
  const cutoff = monthStart(max, 3);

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
      if (!validDate(from) || !validDate(to) || from >= to) {
        content.replaceChildren(node("p", "empty", "请选择早于结束日的开始日期。"));
        return;
      }
      const results = indices.map(index => indexInterval(index, from, to));
      const metrics = node("div", "context-metrics index-metrics");
      for (const entry of (comparisonRange ? [] : results.slice(0, latestCards?.length ? 1 : 4))) {
        const note = entry.count > 1
          ? `${entry.kind === "wealth" ? "财富回报" : "价格回报"} · 最大回撤 ${percent(entry.drawdown)} · ${entry.start} 至 ${entry.end}`
          : "所选区间覆盖不足";
        metrics.append(card(`${entry.name} · 区间涨跌`, percent(entry.change), note));
        if (latestCards?.length) metrics.append(card(`${entry.name} · 最大回撤`, percent(entry.drawdown), `${entry.count} 个实际价格观察日`));
      }
      if (!comparisonRange && latestCards?.length) metrics.append(...latestCards.map(values => card(...values)));
      const panel = node("section", "context-panel");
      panel.append(node("h4", null, heading), chart(results, { format: value => decimal.format(value) }));
      const rows = results.map(entry => ({
        name: entry.name, dates: entry.count > 1 ? `${entry.start} 至 ${entry.end}` : "区间覆盖不足",
        count: count.format(entry.count), change: percent(entry.change), drawdown: percent(entry.drawdown),
      }));
      const dates = node("details", "module-details");
      dates.append(node("summary", null, "查看区间数据"), table("指数区间数据", [
        { key: "name", label: "指数" }, { key: "dates", label: "实际起止" }, { key: "count", label: "观察日" },
        { key: "change", label: "区间涨跌" }, { key: "drawdown", label: "最大回撤" },
      ], rows));
      panel.append(dates, node("p", "context-note", "各指数按区间内首个实际观察日归为 100。股票、转债使用价格回报，普通债用财富回报。"));
      content.replaceChildren(...(comparisonRange ? [] : [metrics]), panel);
    };
    start.addEventListener("change", paint);
    end.addEventListener("change", paint);
    reset.addEventListener("click", () => { start.value = cutoff; end.value = max; paint(); });
    paint();
    return body;
  }

  const mainRange = rangeBlock("当前观察区间：指数市场表现");
  market.append(mainRange);
  const comparison = node("details", "module-details range-comparison");
  comparison.append(node("summary", null, "增加一个对比区间"));
  comparison.addEventListener("toggle", () => {
    if (comparison.open && comparison.childElementCount === 1) {
      comparison.append(rangeBlock("对比区间：指数市场表现", `${max.slice(0, 4)}-01-01`, max, true));
    }
  });
  market.append(comparison);
  const methods = node("details", "module-details");
  methods.append(node("summary", null, "指数范围、回报口径与数据覆盖"));
  for (const entry of indices) {
    const actual = entry.asOf ?? entry.points?.at(-1)?.date ?? "—";
    methods.append(node("p", "context-note", `${entry.name}${entry.code ? `（${entry.code}）` : ""} · 最晚观察 ${actual} · ${entry.kind === "wealth" ? "财富指数" : "价格指数"}`));
  }
  market.append(methods);
  container.append(market);
}

function convertibleCards(market, percent) {
  if (!market?.latest) return [];
  const latest = market.latest;
  return [
    ["样本最新价格中位数", Number.isFinite(latest.priceMedian) ? `${decimal.format(latest.priceMedian)} 元` : "—",
      `${market.asOf} · ${count.format(latest.priceN ?? latest.n)} 只有效`],
    ["样本最新转股溢价中位数", percent(latest.premiumMedian), `${latest.premiumAsOf ?? market.asOf} · ${count.format(latest.premiumN ?? 0)} 只有效`],
  ];
}

function renderConvertibleMarket(parent, market, ui) {
  if (!market) return;
  const { node, panel, chart, table, card, percent } = ui;
  const { latest = {}, history = {} } = market;
  const panels = node("div", "context-grid adjustable-market-grid");
  const price = panel("样本价格处在什么位置");
  const priceSeries = history.priceMedian ?? [];
  price.append(chart([{ name: "转债全价中位数（元／百元面值）", points: priceSeries }], { format: value => decimal.format(value) }));
  if (priceSeries.length) {
    const last = priceSeries.at(-1);
    const valid = priceSeries.filter(point => Number.isFinite(point.value));
    const rank = valid.length ? percent(valid.filter(point => point.value <= last.value).length / valid.length) : "—";
    price.append(node("p", "context-note", `截至 ${last.date}，最新样本价格中位数在 ${count.format(valid.length)} 个有效观察日中处于 ${rank} 分位。`));
  }
  const parity = panel("相近平价的券，溢价多高");
  const parityRows = (market.premiumByParity ?? []).map(row => ({ name: row.name, n: count.format(row.n), median: percent(row.median) }));
  if (parityRows.length) {
    parity.append(table("同日平价分档", [{ key: "name", label: "平价区间" },
      { key: "median", label: "转股溢价中位数" }, { key: "n", label: "有效券数" }], parityRows));
  } else parity.append(node("p", "empty", "该估值日暂无可核验的同日平价与价格分档。"));
  parity.append(node("p", "context-note", `${latest.premiumAsOf ?? market.asOf} · 平价是按当日转股条件换成股票后的价值。溢价是转债价格相对平价的比率。`));
  if (history.premiumMedian?.length > 1) {
    const premium = node("details", "module-details");
    premium.append(node("summary", null, "查看样本溢价历史"),
      chart([{ name: "转股溢价中位数", points: history.premiumMedian }]));
    parity.append(premium);
  }
  panels.append(price, parity);
  parent.append(panels);
  const trading = panel("样本成交是否集中");
  const tradingCards = node("div", "context-metrics");
  const amountInHundredMillion = value => Number.isFinite(value) ? `${decimal.format(value)} 亿元` : "—";
  tradingCards.append(card("当日成交额", amountInHundredMillion(latest.turnover), market.asOf),
    card("剩余规模", amountInHundredMillion(latest.balance), market.asOf),
    card("成交额前十集中度", percent(latest.top10Share ?? latest.top10Concentration), "前十券成交额 ÷ 样本成交总额"));
  trading.append(tradingCards, node("p", "context-note", market.scope));
  const linked = panel("转债与股市的联动");
  linked.append(chart([{ name: "中证转债相对中证800的滚动β", points: history.rollingBeta ?? [] }], { format: value => decimal.format(value) }),
    node("p", "context-note", "以指数日收益估算。窗口为最近 60 个共同收益观察，β 表示股票指数变动与转债指数变动的联动幅度。"));
  parent.append(trading, linked);
  const scope = node("details", "module-details");
  scope.append(node("summary", null, "样本范围与尚缺指标"), node("p", "context-note", market.scope));
  for (const note of market.notes ?? []) scope.append(node("p", "context-note", note));
  parent.append(scope);
}

function renderMixedResearch(parent, group, ui) {
  const { node, panel, card, chart, percent } = ui;
  const disclosure = group.latestDisclosure;
  if (disclosure) {
    const allocations = panel("一级与二级债基披露指标");
    const metrics = node("div", "context-metrics");
    const coverage = n => `${disclosure.asOf} · ${count.format(n ?? 0)} 只有效`;
    metrics.append(card("股票仓位中位数", percent(disclosure.stockWeight), coverage(disclosure.stockWeightN)),
      card("转债仓位中位数", percent(disclosure.convertibleWeight), coverage(disclosure.convertibleWeightN)),
      card("杠杆中位数", Number.isFinite(disclosure.leverage) ? `${decimal.format(disclosure.leverage)} 倍` : "—", coverage(disclosure.leverageN)));
    allocations.append(metrics);
    parent.append(allocations);
  }
  const duration = group.durationModel;
  if (duration) {
    const model = panel("混合债基的日频模型久期");
    model.append(node("p", "context-note", `${duration.asOf} · ${count.format(duration.n)} 只有效 · 久期中位数 ${decimal.format(duration.duration)} 年`),
      chart([{ name: "纯债因子组合久期中位数（年）", points: duration.history ?? [] }], { format: value => decimal.format(value) }));
    for (const note of duration.notes ?? []) model.append(node("p", "context-note", note));
    parent.append(model);
  }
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

  function paint() {
    const keepMiddle = rankList.querySelector("details")?.open ?? false;
    const expanded = [...evidenceBody.querySelectorAll("details")].map(detail => detail.open);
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
        paint();
        rankList.querySelector('.survey-sector[aria-pressed="true"]')?.focus({ preventScroll: true });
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
    evidenceBody.append(disclosure(ui, "两端组最常见的重仓股", common),
      disclosure(ui, `看${state.industry ?? "行业"}的逐日走势与样本覆盖`, chosen
        ? chart([{ name: `${chosen.name}等权样本`, points: chosen.points }]) : node("p", "context-note", "本窗口暂无有效行业日线。"),
      node("p", "context-note", Number.isFinite(chosen?.minCoverage) ? `各日可得成分股比例最低 ${percent(chosen.minCoverage)}。` : "日覆盖率暂无。")));
    evidenceBody.querySelectorAll("details").forEach((detail, index) => { detail.open = expanded[index] ?? false; });
  }
  select.addEventListener("change", () => { state.industry = select.value; paint(); });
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
  const { node, percent } = ui;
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
    if (workspace === "active-equity") {
      intervalExplorer(section, indices, "股票市场概览",
        "先看大盘、中盘、小盘指数的涨跌，了解市场风格。再看最大回撤，了解期间曾经历多深的下跌。", null, ui);
    } else if (workspace === "convertible") {
      intervalExplorer(section, indices, "可转债市场",
        "先看转债指数的涨跌，再看样本价格、转股溢价、成交集中度和股市联动。", convertibleCards(group.convertibleMarket, percent), ui);
      renderConvertibleMarket(section, group.convertibleMarket, ui);
    } else {
      intervalExplorer(section, indices, `${type === "primary" ? "一级" : "二级"}债基市场`,
        "把普通债、股票和转债分开观察，了解各类市场的涨跌。债券财富指数包含票息再投资，股票和转债展示价格回报。", null, ui);
    }
    if (workspace === "mixed-bond") renderMixedResearch(section, group, ui);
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
