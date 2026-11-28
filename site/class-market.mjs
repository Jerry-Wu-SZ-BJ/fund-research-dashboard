import { validDate } from "./workspace.mjs";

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

  function rangeBlock(heading, initialStart = cutoff, initialEnd = max) {
    const body = node("section", "index-interval");
    const toolbar = node("div", "index-toolbar");
    const [startField, start] = indexedDateInput(node, "观察开始", initialStart, min, max);
    const [endField, end] = indexedDateInput(node, "观察结束", initialEnd, min, max);
    const reset = node("button", "button", "近三个月");
    reset.type = "button";
    toolbar.append(startField, endField, reset);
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
      for (const entry of results.slice(0, latestCards?.length ? 1 : 4)) {
        const note = entry.count > 1
          ? `${entry.kind === "wealth" ? "财富回报" : "价格回报"} · 最大回撤 ${percent(entry.drawdown)} · ${entry.start} 至 ${entry.end}`
          : "所选区间覆盖不足";
        metrics.append(card(`${entry.name} · 区间涨跌`, percent(entry.change), note));
        if (latestCards?.length) metrics.append(card(`${entry.name} · 最大回撤`, percent(entry.drawdown), `${entry.count} 个实际价格观察日`));
      }
      if (latestCards?.length) metrics.append(...latestCards.map(values => card(...values)));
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
      content.replaceChildren(metrics, panel);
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
      comparison.append(rangeBlock("对比观察区间：指数市场表现", monthStart(max, 6), cutoff));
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

export function renderClassResearch(parent, workspace, group, ui, addFundSummary) {
  const { node, percent } = ui;
  const advanced = node("details", "class-research");
  advanced.append(node("summary", null, "更多行情、研究指标与自定义区间"));
  parent.append(advanced);
  advanced.addEventListener("toggle", () => {
    if (!advanced.open || advanced.childElementCount > 1) return;
    const section = node("div", "class-research-content");
    const indices = group.indices ?? [];
    if (workspace === "active-equity") {
      intervalExplorer(section, indices, "股票市场概览",
        "比较大盘、中盘和小盘指数的区间涨跌及最大回撤。每项显示实际起止日期。", null, ui);
    } else if (workspace === "convertible") {
      intervalExplorer(section, indices, "可转债市场",
        "先看转债指数的涨跌，再看样本价格、转股溢价、成交集中度和股市联动。", convertibleCards(group.convertibleMarket, percent), ui);
      renderConvertibleMarket(section, group.convertibleMarket, ui);
    } else if (indices.length) {
      intervalExplorer(section, indices, "股债转债基准走势",
        "混合债基可以同时持有普通债、股票和转债。所列指数用作同区间参照。", null, ui);
    }
    addFundSummary(section);
    if (workspace === "mixed-bond") renderMixedResearch(section, group, ui);
    advanced.append(section);
  });
  return advanced;
}
