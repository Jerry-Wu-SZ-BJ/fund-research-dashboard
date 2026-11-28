const factors = ["利率水平", "曲线斜率", "曲率", "信用利差", "违约利差", "截距贡献"];
const svgNamespace = "http://www.w3.org/2000/svg";
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("zh-CN", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2,
  signDisplay: "exceptZero" });

function node(tag, text, className) {
  const output = document.createElement(tag);
  if (className) output.className = className;
  if (text != null) output.textContent = text;
  return output;
}

function svgNode(tag, options, text) {
  const output = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(options)) output.setAttribute(name, value);
  if (text != null) output.textContent = text;
  return output;
}

export function campisiContributions(items) {
  const raw = new Map((items || []).map(item => [item.label, item.value]));
  const values = factors.map(label => {
    const value = raw.get(label);
    return typeof value === "string" && /^[+−-]?\d+(?:\.\d+)?%$/.test(value)
      ? [label, Number(value.slice(0, -1).replace("−", "-")) / 100] : null;
  });
  return values.every(Boolean) ? values : [];
}

function waterfall(contributions) {
  let running = 0;
  const rows = contributions.map(([label, delta]) => {
    const earlier = running;
    running += delta;
    return { label, value: delta, earlier, later: running };
  });
  rows.push({ label: "分项合计", value: running, earlier: 0, later: running, total: true });
  const width = 760, height = 298, left = 64, right = width - 14, top = 22, bottom = height - 46;
  const place = (right - left) / rows.length;
  const step = Math.max(.005, ...rows.map(point => Math.abs(point.later))) * .12;
  const minimum = Math.min(0, ...rows.map(point => Math.min(point.earlier, point.later))) - step;
  const maximum = Math.max(0, ...rows.map(point => Math.max(point.earlier, point.later))) + step;
  const y = value => bottom - (value - minimum) / (maximum - minimum) * (bottom - top);
  const x = index => left + place * (index + .5);
  const figure = svgNode("svg", {
    viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "纯债基金五因子贡献瀑布图",
    class: "fund-attribution-waterfall",
  });
  const aria = rows.map(row => `${row.label} ${signed.format(row.value)}`).join("，");
  figure.append(svgNode("desc", {}, aria));
  for (let index = 0; index < 5; index++) {
    const tick = maximum - (maximum - minimum) * index / 4;
    figure.append(svgNode("line", { x1: left, x2: right, y1: y(tick), y2: y(tick), class: "waterfall-grid" }),
      svgNode("text", { x: left - 7, y: y(tick) + 4, "text-anchor": "end", class: "waterfall-axis" }, percent.format(tick)));
  }
  figure.append(svgNode("line", { x1: left, x2: right, y1: y(0), y2: y(0), class: "waterfall-zero" }));
  for (const [index, point] of rows.entries()) {
    const mid = x(index);
    const barWidth = place * .60;
    const start = y(Math.max(point.earlier, point.later));
    const end = y(Math.min(point.earlier, point.later));
    const fill = point.total ? "waterfall-total" : point.value < 0 ? "waterfall-negative" : "waterfall-positive";
    const bar = svgNode("rect", { x: mid - barWidth / 2, y: start, width: barWidth, height: Math.max(1, end - start),
      rx: 1, class: fill });
    bar.append(svgNode("title", {}, `${point.label} ${signed.format(point.value)}`));
    figure.append(bar, svgNode("text", { x: mid, y: start - 6, "text-anchor": "middle", class: "waterfall-value" },
      signed.format(point.value)), svgNode("text", { x: mid, y: bottom + 23, "text-anchor": "middle", class: "waterfall-axis" },
      point.label));
    if (index < rows.length - 2) {
      figure.append(svgNode("line", { x1: mid + barWidth / 2, x2: x(index + 1) - barWidth / 2,
        y1: y(point.later), y2: y(point.later), class: "waterfall-connector" }));
    }
  }
  const wrapper = node("div", null, "fund-attribution-scroll");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", "收益贡献分解，可横向滚动");
  wrapper.append(figure);
  return wrapper;
}

export function campisiPanel(study) {
  const contributions = campisiContributions(study?.items);
  if (!contributions.length) return null;
  const fields = new Map(study.items.map(item => [item.label, item.value]));
  const card = node("article", null, "panel fund-study-card fund-study-wide fund-attribution-card");
  card.append(node("h3", "收益贡献分解"), node("p", [
    "五因子净值归因（Campisi / RBA）", fields.get("回归区间"),
    fields.has("有效观测数") ? `${fields.get("有效观测数")} 个有效观测` : null,
    fields.has("R²（收益波动解释度）") ? `R² ${fields.get("R²（收益波动解释度）")}` : null,
  ].filter(Boolean).join(" · "), "fund-disclosure-note"));
  card.append(waterfall(contributions), node("p", "分项合计采用已发布的舍入值加总。各项为该回归区间内的未年化收益贡献。", "fund-disclosure-note"));
  const fold = node("details", null, "fund-study-fold");
  fold.append(node("summary", "查看收益贡献与计算口径"));
  const table = node("table", null, "research-table");
  const head = table.createTHead().insertRow();
  for (const name of ["因子", "收益贡献"]) {
    const th = node("th", name);
    th.scope = "col";
    head.append(th);
  }
  for (const [name, value] of contributions) {
    const tr = table.insertRow();
    const th = node("th", name);
    th.scope = "row";
    tr.append(th, node("td", signed.format(value)));
  }
  fold.append(table, node("p", fields.get("归因口径"), "fund-disclosure-note"));
  card.append(fold);
  return card;
}
