const colors = ["#b85b50", "#b89a59", "#2c7376", "#b5c1ca", "#1c3a50", "#8ca9a5"];
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("zh-CN");
const cssWidth = 920, cssHeight = 430;

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text != null) result.textContent = text;
  return result;
}

function button(label, action, className = "button") {
  const control = node("button", label, className);
  control.type = "button";
  control.addEventListener("click", action);
  return control;
}

function labeled(text, control) {
  const label = node("label", text);
  label.append(control);
  return label;
}

function line(ctx, x1, y1, x2, y2, color, dash = []) {
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

export function selectionPanel(data, shareCode) {
  if (!data?.windows?.["1y"] || !data?.sectors) return null;
  const current = data.aliases?.[shareCode] || shareCode;
  const categories = Object.keys(data.sectors);
  const palette = new Map(categories.map((key, index) => [key, colors[index % colors.length]]));
  const card = node("article", null, "panel fund-study-card fund-selection-panel");
  card.append(node("h3", "年化收益率—年化波动率"), node("p", "日频复权净值 · 产品口径", "fund-disclosure-note"));
  const presets = node("div", null, "fund-selection-controls fund-selection-presets");
  presets.setAttribute("role", "group");
  presets.setAttribute("aria-label", "基金优选统计区间");
  const coverage = node("p", null, "fund-disclosure-note");
  const legends = node("div", null, "fund-selection-controls");
  legends.setAttribute("role", "group");
  legends.setAttribute("aria-label", "基金类型筛选");
  const controls = node("div", null, "fund-selection-controls");
  const search = node("input");
  search.type = "search";
  search.placeholder = "输入代码或名称";
  const riskFree = node("input");
  riskFree.type = "number";
  riskFree.step = "any";
  riskFree.value = "0";
  const rfStatus = node("span", null, "fund-disclosure-note");
  rfStatus.setAttribute("role", "status");
  controls.append(labeled("基金搜索", search), button("清空搜索", () => { search.value = ""; picked = null; paint(); }),
    labeled("年化无风险利率（%）", riskFree), rfStatus);
  const canvas = node("canvas", "年化收益率与年化波动率散点图");
  canvas.width = cssWidth * 2;
  canvas.height = cssHeight * 2;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "基金年化收益率与年化波动率散点图，可用方向键切换基金");
  const ctx = canvas.getContext("2d");
  const hint = node("p", null, "fund-disclosure-note");
  const inspected = node("p", null, "fund-selection-point");
  inspected.setAttribute("role", "status");
  const method = node("details", null, "fund-study-fold");
  method.append(node("summary", "样本范围、计算公式与数据边界"));
  for (const methodLine of Object.values(data.methods || {})) {
    if (typeof methodLine === "string") method.append(node("p", methodLine, "fund-disclosure-note"));
  }
  method.append(node("p", "来源为课题 3 基金优选核验产物。比较样本按期末仍有效且具备足够净值的产品选取。", "fund-disclosure-note"));
  card.append(presets, coverage, legends, controls, canvas, hint, inspected, method);
  let windowKey = "1y", selectedRiskFree = 0, plotted = [], picked = null;
  const hiddenCategories = new Set();
  const presetButtons = Object.entries(data.windows).map(([key, window]) => [
    key, button(window.label, () => { windowKey = key; picked = null; paint(); }),
  ]);
  const categoryButtons = categories.map(key => {
    const label = node("span");
    const dot = node("i");
    dot.style.background = palette.get(key);
    const control = button(null, () => {
      if (hiddenCategories.has(key)) hiddenCategories.delete(key);
      else hiddenCategories.add(key);
      paint();
    });
    control.append(dot, label);
    return [key, control, label];
  });
  presets.append(...presetButtons.map(([, control]) => control));
  legends.append(...categoryButtons.map(([, control]) => control), button("显示全部类别", () => { hiddenCategories.clear(); paint(); }));

  function describe(point) {
    if (!point) {
      inspected.textContent = "悬停或点击散点可查看基金指标。每个散点对应一个产品的代表份额。";
      return;
    }
    const [code, name, category, cumulative, annual, volatility, n] = point.row;
    const title = code === current ? "当前基金所属产品 · " : "";
    inspected.textContent = `${title}${name} · ${code} · ${data.sectors[category]} · 年化收益 ${percent.format(annual)} · 年化波动 ${percent.format(volatility)} · 累计收益 ${percent.format(cumulative)} · 日收益覆盖 ${n}/${data.windows[windowKey].expected}`;
  }

  function paint() {
    const period = data.windows[windowKey];
    const query = search.value.trim().toLowerCase();
    const rows = period.rows.filter(([code, name, key]) => !hiddenCategories.has(key)
      && (!query || `${code} ${name}`.toLowerCase().includes(query)));
    for (const [key, control] of presetButtons) control.setAttribute("aria-pressed", String(key === windowKey));
    for (const [key, control, label] of categoryButtons) {
      control.setAttribute("aria-pressed", String(!hiddenCategories.has(key)));
      label.textContent = `${data.sectors[key]}（${count.format(period.counts?.[key] || 0)}）`;
    }
    coverage.textContent = `${period.label} · ${period.start} 至 ${period.end} · 有效 ${count.format(period.sourceCount)} 只 · 当前显示 ${count.format(rows.length)} 只 · 候选 ${count.format(data.candidateCount)} 只`;
    canvas.hidden = !rows.length;
    plotted = [];
    if (!rows.length || !ctx) {
      hint.textContent = "当前筛选条件下没有可展示的产品。";
      inspected.textContent = "";
      return;
    }
    hint.textContent = `竖线标记 0% 收益。金色虚线为夏普等于 1 的位置，年化收益率等于无风险利率与年化波动率之和。年化无风险利率 ${percent.format(selectedRiskFree)}。`;
    let xMin = Math.min(0, ...rows.map(row => row[4]));
    let xMax = Math.max(0, ...rows.map(row => row[4]));
    const yMax = Math.max(.01, ...rows.map(row => row[5])) * 1.08;
    const margin = (xMax - xMin) * .06 || .01;
    xMin -= margin;
    xMax += margin;
    const left = 62, right = cssWidth - 20, top = 18, bottom = cssHeight - 48;
    const x = value => left + (value - xMin) / (xMax - xMin) * (right - left);
    const y = value => bottom - value / yMax * (bottom - top);
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.font = "12px system-ui, Microsoft YaHei, sans-serif";
    ctx.fillStyle = "#625b55";
    for (let i = 0; i <= 5; i++) {
      const volatility = yMax * i / 5;
      const annual = xMin + (xMax - xMin) * i / 5;
      line(ctx, left, y(volatility), right, y(volatility), "#dfd9ce");
      ctx.textAlign = "right";
      ctx.fillText(percent.format(volatility), left - 6, y(volatility) + 4);
      ctx.textAlign = "center";
      if (Math.abs(x(annual) - x(0)) > 32) ctx.fillText(percent.format(annual), x(annual), bottom + 20);
    }
    line(ctx, x(0), top, x(0), bottom, "#253247", [5, 4]);
    ctx.textAlign = "center";
    ctx.fillText("0%", x(0), bottom + 20);
    ctx.fillText("年化收益率（%）", (left + right) / 2, cssHeight - 5);
    ctx.save();
    ctx.translate(13, (top + bottom) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("年化波动率（%）", 0, 0);
    ctx.restore();
    const sharpeStart = Math.max(xMin, selectedRiskFree);
    const sharpeEnd = Math.min(xMax, selectedRiskFree + yMax);
    if (sharpeEnd > sharpeStart) line(ctx, x(sharpeStart), y(sharpeStart - selectedRiskFree),
      x(sharpeEnd), y(sharpeEnd - selectedRiskFree), "#ad884a", [7, 5]);
    plotted = rows.map(row => ({ x: x(row[4]), y: y(row[5]), row }));
    const marked = (point) => point.row[0] === current || point.row[0] === picked;
    const ordered = [...plotted.filter(point => !marked(point)), ...plotted.filter(marked)];
    for (const point of ordered) {
      ctx.globalAlpha = marked(point) ? 1 : .58;
      ctx.fillStyle = palette.get(point.row[2]);
      ctx.beginPath();
      ctx.arc(point.x, point.y, marked(point) ? 5.4 : 2.9, 0, Math.PI * 2);
      ctx.fill();
      if (marked(point)) {
        ctx.strokeStyle = "#253247";
        ctx.setLineDash([]);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    describe(plotted.find(point => point.row[0] === picked) || plotted.find(point => point.row[0] === current));
  }

  function nearest(event) {
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * cssWidth / bounds.width;
    const y = (event.clientY - bounds.top) * cssHeight / bounds.height;
    let nearestPoint;
    let best = 64;
    for (const point of plotted) {
      const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
      if (distance < best) { best = distance; nearestPoint = point; }
    }
    return nearestPoint;
  }
  canvas.addEventListener("pointermove", event => {
    const point = nearest(event);
    if (point) describe(point);
  });
  canvas.addEventListener("pointerleave", () => describe(plotted.find(point => point.row[0] === (picked || current))));
  canvas.addEventListener("click", event => {
    const point = nearest(event);
    if (point) { picked = point.row[0]; paint(); }
  });
  canvas.addEventListener("keydown", event => {
    if (!["ArrowRight", "ArrowLeft"].includes(event.key) || !plotted.length) return;
    event.preventDefault();
    const index = plotted.findIndex(point => point.row[0] === (picked || current));
    const next = (Math.max(index, 0) + (event.key === "ArrowRight" ? 1 : -1) + plotted.length) % plotted.length;
    picked = plotted[next].row[0];
    paint();
  });
  search.addEventListener("input", () => { picked = null; paint(); });
  riskFree.addEventListener("input", () => {
    const value = riskFree.valueAsNumber;
    riskFree.setAttribute("aria-invalid", String(!Number.isFinite(value)));
    rfStatus.textContent = Number.isFinite(value) ? "" : "请输入有效利率。参考线沿用上次设置。";
    if (Number.isFinite(value)) { selectedRiskFree = value / 100; paint(); }
  });
  paint();
  return card;
}
