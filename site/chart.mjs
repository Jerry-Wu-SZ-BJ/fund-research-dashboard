const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });

function pointsFor(nav) {
  const dated = nav.filter(point => typeof point?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(point.date)
    && Number.isFinite(Date.parse(point.date)) && Number.isFinite(point.value) && point.value > 0);
  const ordered = [...new Map(dated.map(point => [point.date, point])).values()]
    .sort((a, b) => a.date.localeCompare(b.date));
  let peak = 0;
  return ordered.map(point => {
    peak = Math.max(peak, point.value);
    return { ...point, time: Date.parse(point.date), drawdown: point.value / peak - 1 };
  });
}

export function mountNavChart(section, nav, navBasis, overview = false) {
  const points = pointsFor(nav);
  if (points.length < 2) {
    const note = document.createElement("p");
    note.className = "empty";
    note.textContent = points.length ? `${points[0].date} 净值 ${points[0].value}。至少需要两个日期才能绘制趋势。` : "当前版本没有可绘制的净值序列。";
    section.append(note);
    return () => {};
  }

  const context = document.createElement("p");
  context.className = "profile-context";
  context.textContent = overview ? "基金净值以区间首日为 1，回撤从该日起算。"
    : `${navBasis ? `${navBasis}。` : ""}图中回撤按图表序列的连续历史高点计算。`;
  context.style.marginTop = "0";
  section.append(context);

  const controls = document.createElement("div");
  controls.innerHTML = `<div class="chart-legend"><span><i></i>净值（左轴）</span><span><i class="drawdown-key"></i>回撤（右轴）</span></div>
    <canvas class="chart-canvas" tabindex="0" aria-label="净值与回撤曲线，可使用左右方向键选择日期" aria-describedby="${section.id}-summary">净值和回撤曲线</canvas>
    <p class="chart-summary" id="${section.id}-summary" role="status"></p>
    <div class="chart-controls"><label><span>区间起点</span><input type="range" aria-label="区间起点"></label>
      <label><span>区间终点</span><input type="range" aria-label="区间终点"></label><button class="button" type="button">重置区间</button></div>
    <div class="chart-endpoints" aria-label="可用数据日期范围"></div>`;
  section.append(controls);
  const canvas = controls.querySelector("canvas");
  const summary = controls.querySelector(".chart-summary");
  const endpoints = controls.querySelector(".chart-endpoints");
  const [startInput, endInput] = controls.querySelectorAll("input");
  const [startLabel, endLabel] = controls.querySelectorAll("label span");
  const reset = controls.querySelector("button");
  const last = points.length - 1;
  startInput.min = "0";
  startInput.max = `${last - 1}`;
  endInput.min = "1";
  endInput.max = `${last}`;
  const ticks = [...new Set([0, .25, .5, .75, 1].map(fraction => Math.round(last * fraction)))];
  for (const index of ticks) {
    const label = document.createElement("span");
    label.textContent = points[index].date;
    if (index > 0 && index < last) label.className = "chart-middle-tick";
    endpoints.append(label);
  }

  let start = 0;
  let end = last;
  let active = null;
  let pointerIndex = null;
  let visible = [];
  let renderDates = () => {};

  function updateSummary() {
    if (active === null) {
      summary.textContent = `${points[start].date} 至 ${points[end].date}，${end - start + 1} 条净值。`;
      return;
    }
    const point = visible[active - start];
    summary.textContent = `${point.date} · 净值 ${point.value.toFixed(4)} · 回撤 ${percent.format(point.drawdown)}`;
  }

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx || width < 1 || height < 1) return;
    const colors = getComputedStyle(canvas);
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.scale(scale, scale);
    ctx.font = '12px system-ui, "Microsoft YaHei", sans-serif';
    const color = name => colors.getPropertyValue(name).trim();
    const left = width < 380 ? 44 : 56;
    const right = width - (width < 380 ? 48 : 55);
    const top = 13;
    const bottom = height - 32;
    const min = Math.min(...visible.map(point => point.value));
    const max = Math.max(...visible.map(point => point.value));
    const margin = Math.max((max - min) * .07, max * .0001);
    const minDrawdown = Math.min(-.0001, ...visible.map(point => point.drawdown));
    const firstTime = points[start].time;
    const span = points[end].time - firstTime;
    const x = time => left + (time - firstTime) / span * (right - left);
    const y = value => bottom - (value - min + margin) / (max - min + 2 * margin) * (bottom - top);
    const drawdownY = value => top + value / minDrawdown * (bottom - top);

    for (let tick = 0; tick < 5; tick++) {
      const fraction = tick / 4;
      const row = top + fraction * (bottom - top);
      const level = (max + margin) - fraction * (max - min + 2 * margin);
      ctx.strokeStyle = color("--line");
      ctx.beginPath();
      ctx.moveTo(left, row);
      ctx.lineTo(right, row);
      ctx.stroke();
      ctx.fillStyle = color("--muted");
      ctx.textAlign = "right";
      ctx.fillText(level.toFixed(width < 380 ? 2 : 3), left - 6, row + 4);
      ctx.textAlign = "left";
      ctx.fillText(percent.format(fraction * minDrawdown), right + 5, row + 4);
    }

    ctx.beginPath();
    ctx.moveTo(left, top);
    for (const point of visible) ctx.lineTo(x(point.time), drawdownY(point.drawdown));
    ctx.lineTo(right, top);
    ctx.closePath();
    ctx.fillStyle = color("--drawdown-fill");
    ctx.fill();
    for (const [project, stroke, strokeWidth] of [
      [point => drawdownY(point.drawdown), "--drawdown", 1],
      [point => y(point.value), "--teal", 2],
    ]) {
      ctx.beginPath();
      ctx.moveTo(left, project(visible[0]));
      for (const point of visible.slice(1)) ctx.lineTo(x(point.time), project(point));
      ctx.strokeStyle = color(stroke);
      ctx.lineWidth = strokeWidth;
      ctx.stroke();
    }

    ctx.fillStyle = color("--muted");
    const intervals = width < 420 ? 2 : 4;
    for (let tick = 0; tick <= intervals; tick++) {
      const time = firstTime + span * tick / intervals;
      ctx.textAlign = tick === 0 ? "left" : tick === intervals ? "right" : "center";
      ctx.fillText(new Date(time).toISOString().slice(0, 10), x(time), bottom + 20);
    }

    if (active !== null) {
      const point = visible[active - start];
      const column = x(point.time);
      ctx.beginPath();
      ctx.moveTo(column, top);
      ctx.lineTo(column, bottom);
      ctx.strokeStyle = color("--muted");
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(column, y(point.value), 3.2, 0, Math.PI * 2);
      ctx.fillStyle = color("--teal");
      ctx.fill();
    }

    pointerIndex = position => {
      const time = firstTime + span * Math.max(0, Math.min(1, (position - left) / (right - left)));
      let lower = start;
      let upper = end;
      while (upper - lower > 1) {
        const mid = Math.floor((upper + lower) / 2);
        if (points[mid].time < time) lower = mid;
        else upper = mid;
      }
      return time - points[lower].time <= points[upper].time - time ? lower : upper;
    };
  }

  function setPoint(index) {
    if (active === index) return;
    active = index;
    draw();
    updateSummary();
  }

  function setRange(first, lastPoint) {
    start = first;
    end = lastPoint;
    active = null;
    startInput.value = `${start}`;
    endInput.value = `${end}`;
    startLabel.textContent = `起点 ${points[start].date}`;
    endLabel.textContent = `终点 ${points[end].date}`;
    startInput.setAttribute("aria-valuetext", points[start].date);
    endInput.setAttribute("aria-valuetext", points[end].date);
    reset.disabled = start === 0 && end === last;
    visible = points.slice(start, end + 1);
    if (overview) {
      let peak = 0;
      const base = points[start].value;
      visible = visible.map(point => {
        peak = Math.max(peak, point.value);
        return { ...point, value: point.value / base, drawdown: point.value / peak - 1 };
      });
    }
    renderDates();
    draw();
    updateSummary();
  }

  startInput.addEventListener("input", () => setRange(Math.min(startInput.valueAsNumber, end - 1), end));
  endInput.addEventListener("input", () => setRange(start, Math.max(endInput.valueAsNumber, start + 1)));
  reset.addEventListener("click", () => setRange(0, last));
  canvas.addEventListener("pointermove", event => {
    if (pointerIndex) setPoint(pointerIndex(event.offsetX));
  });
  canvas.addEventListener("pointerleave", () => setPoint(null));
  canvas.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const direction = Number(event.key === "ArrowRight") * 2 - 1;
    setPoint(Math.min(end, Math.max(start, (active ?? start) + direction)));
  });
  const observer = new ResizeObserver(draw);
  const themeObserver = new MutationObserver(draw);
  observer.observe(canvas);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (overview) {
    const ranges = document.createElement("div");
    ranges.className = "fund-overview-range";
    ranges.setAttribute("aria-label", "概览净值区间");
    const presets = new Map();
    for (const [months, name] of [[3, "近3月"], [6, "近6月"], [12, "近1年"], [0, "全部"]]) {
      const boundary = new Date(points[last].time);
      const day = boundary.getUTCDate();
      boundary.setUTCDate(1);
      boundary.setUTCMonth(boundary.getUTCMonth() - months);
      const monthEnd = new Date(Date.UTC(boundary.getUTCFullYear(), boundary.getUTCMonth() + 1, 0)).getUTCDate();
      boundary.setUTCDate(Math.min(day, monthEnd));
      const first = months ? Math.min(last - 1, Math.max(0, points.findIndex(point => point.time >= boundary.getTime()))) : 0;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      button.textContent = name;
      button.addEventListener("click", () => setRange(first, last));
      presets.set(months, { first, button });
      ranges.append(button);
    }
    const dateInputs = ["净值区间起始日期", "净值区间结束日期"].map(label => {
      const input = document.createElement("input");
      input.type = "date";
      input.min = points[0].date;
      input.max = points[last].date;
      input.setAttribute("aria-label", label);
      input.addEventListener("change", () => {
        const first = points.findIndex(point => point.date >= dateInputs[0].value);
        const endIndex = points.findLastIndex(point => point.date <= dateInputs[1].value);
        if (dateInputs.every(field => field.value) && first >= 0 && endIndex > first) setRange(first, endIndex);
        else renderDates();
      });
      ranges.append(input);
      return input;
    });
    renderDates = () => {
      dateInputs[0].value = points[start].date;
      dateInputs[1].value = points[end].date;
      const preferred = [...presets].reverse().find(([, preset]) => end === last && start === preset.first);
      for (const [months, { button }] of presets) button.setAttribute("aria-pressed", String(months === preferred?.[0]));
    };
    section.prepend(ranges);
    setRange(presets.get(12).first, last);
  } else setRange(0, last);
  return () => { observer.disconnect(); themeObserver.disconnect(); };
}
