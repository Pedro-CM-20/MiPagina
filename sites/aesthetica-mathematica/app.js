/* ========================================================
   AESTHETICA MATHEMATICA — Core Application Logic
   ======================================================== */

// Wait for KaTeX and DOM to load cleanly
document.addEventListener("DOMContentLoaded", () => {
  initAmbientBackground();
  init1DLab();
  init2DPlane();
  initEulerVisualizer();
  
  // Ensure KaTeX is loaded before final initial math renders
  ensureKatex(() => {
    if (window.renderMathInElement) {
      window.renderMathInElement(document.body, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "\\[", right: "\\]", display: true },
          { left: "\\(", right: "\\)", display: false },
          { left: "$", right: "$", display: false }
        ],
        throwOnError: false
      });
    }
    update1DVisualizer();
    draw2DPlane();
  });
});

function ensureKatex(callback) {
  if (window.katex) {
    callback();
  } else {
    const interval = setInterval(() => {
      if (window.katex) {
        clearInterval(interval);
        callback();
      }
    }, 50);
    setTimeout(() => clearInterval(interval), 4000);
  }
}

// Utility: Safe KaTeX Renderer
function renderLatex(elementId, latex, displayMode = false) {
  const el = document.getElementById(elementId);
  if (!el) return;
  if (window.katex) {
    try {
      window.katex.render(latex, el, {
        throwOnError: false,
        displayMode: displayMode
      });
    } catch (e) {
      el.textContent = latex;
    }
  } else {
    el.textContent = latex;
  }
}

/* ========================================================
   1. AMBIENT FLOATING MATH CANVAS
   ======================================================== */
function initAmbientBackground() {
  const canvas = document.getElementById("ambient-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  window.addEventListener("resize", () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  const mathSymbols = ["∫", "∑", "≤", "≥", "∞", "π", "e", "φ", "∂", "√", "∈", "⊂", "λ", "θ", "ℝ"];
  const particles = [];
  const count = Math.min(32, Math.floor((width * height) / 35000));

  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.4,
      vy: (Math.random() - 0.5) * 0.4,
      sym: mathSymbols[Math.floor(Math.random() * mathSymbols.length)],
      size: Math.random() * 16 + 14,
      alpha: Math.random() * 0.25 + 0.1,
      fade: Math.random() * 0.005 + 0.002
    });
  }

  function render() {
    ctx.clearRect(0, 0, width, height);

    for (let p of particles) {
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < -40) p.x = width + 40;
      if (p.x > width + 40) p.x = -40;
      if (p.y < -40) p.y = height + 40;
      if (p.y > height + 40) p.y = -40;

      ctx.save();
      ctx.font = `${p.size}px "Outfit", serif`;
      ctx.fillStyle = `rgba(99, 102, 241, ${p.alpha})`;
      ctx.fillText(p.sym, p.x, p.y);
      ctx.restore();
    }

    requestAnimationFrame(render);
  }

  render();
}

/* ========================================================
   2. 1D INEQUATION LAB & SVG NUMBER LINE
   ======================================================== */
const state1D = {
  type: "linear", // linear, absolute, quadratic
  rel: "<",       // <, <=, >, >=
  linear: { a: 2, b: -4, c: 6 },
  absolute: { h: 1, r: 4 },
  quadratic: { r1: -3, r2: 2 }
};

function init1DLab() {
  const tabs = document.querySelectorAll("#ineq-type-tabs .pill-btn");
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      state1D.type = tab.getAttribute("data-type");
      buildSliders();
      update1DVisualizer();
    });
  });

  const relBtns = document.querySelectorAll("#relation-selector .rel-btn");
  relBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      relBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state1D.rel = btn.getAttribute("data-rel");
      update1DVisualizer();
    });
  });

  buildSliders();
  update1DVisualizer();
}

function buildSliders() {
  const container = document.getElementById("dynamic-sliders");
  container.innerHTML = "";

  if (state1D.type === "linear") {
    container.innerHTML = `
      <div class="slider-group">
        <div class="slider-header">
          <span>Coefficient <i>a</i>: <strong id="val-a">${state1D.linear.a}</strong></span>
        </div>
        <input type="range" id="slider-a" min="-5" max="5" step="1" value="${state1D.linear.a}">
      </div>
      <div class="slider-group">
        <div class="slider-header">
          <span>Offset <i>b</i>: <strong id="val-b">${state1D.linear.b}</strong></span>
        </div>
        <input type="range" id="slider-b" min="-10" max="10" step="1" value="${state1D.linear.b}">
      </div>
      <div class="slider-group">
        <div class="slider-header">
          <span>Constant <i>c</i>: <strong id="val-c">${state1D.linear.c}</strong></span>
        </div>
        <input type="range" id="slider-c" min="-10" max="10" step="1" value="${state1D.linear.c}">
      </div>
    `;

    bindSlider("slider-a", "val-a", (v) => { 
      let val = parseInt(v); 
      if (val === 0) val = 1; // prevent divide-by-zero
      state1D.linear.a = val; 
    });
    bindSlider("slider-b", "val-b", (v) => { state1D.linear.b = parseInt(v); });
    bindSlider("slider-c", "val-c", (v) => { state1D.linear.c = parseInt(v); });

  } else if (state1D.type === "absolute") {
    container.innerHTML = `
      <div class="slider-group">
        <div class="slider-header">
          <span>Center <i>h</i>: <strong id="val-h">${state1D.absolute.h}</strong></span>
        </div>
        <input type="range" id="slider-h" min="-6" max="6" step="1" value="${state1D.absolute.h}">
      </div>
      <div class="slider-group">
        <div class="slider-header">
          <span>Radius <i>r</i>: <strong id="val-r">${state1D.absolute.r}</strong></span>
        </div>
        <input type="range" id="slider-r" min="1" max="7" step="1" value="${state1D.absolute.r}">
      </div>
    `;
    bindSlider("slider-h", "val-h", (v) => { state1D.absolute.h = parseInt(v); });
    bindSlider("slider-r", "val-r", (v) => { state1D.absolute.r = parseInt(v); });

  } else if (state1D.type === "quadratic") {
    container.innerHTML = `
      <div class="slider-group">
        <div class="slider-header">
          <span>Root 1 (<i>r₁</i>): <strong id="val-r1">${state1D.quadratic.r1}</strong></span>
        </div>
        <input type="range" id="slider-r1" min="-6" max="5" step="1" value="${state1D.quadratic.r1}">
      </div>
      <div class="slider-group">
        <div class="slider-header">
          <span>Root 2 (<i>r₂</i>): <strong id="val-r2">${state1D.quadratic.r2}</strong></span>
        </div>
        <input type="range" id="slider-r2" min="-5" max="6" step="1" value="${state1D.quadratic.r2}">
      </div>
    `;
    bindSlider("slider-r1", "val-r1", (v) => { state1D.quadratic.r1 = parseInt(v); });
    bindSlider("slider-r2", "val-r2", (v) => { state1D.quadratic.r2 = parseInt(v); });
  }
}

function bindSlider(sliderId, labelId, onUpdate) {
  const slider = document.getElementById(sliderId);
  const label = document.getElementById(labelId);
  if (!slider) return;
  slider.addEventListener("input", (e) => {
    onUpdate(e.target.value);
    label.textContent = e.target.value;
    update1DVisualizer();
  });
}

function update1DVisualizer() {
  const rel = state1D.rel;
  const isStrict = rel === "<" || rel === ">";
  const isGreater = rel === ">" || rel === ">=";

  let formulaTex = "";
  let solutionTex = "";
  let setTex = "";
  let intervals = []; // array of { start: -Infinity | number, end: Infinity | number, includeStart, includeEnd }

  if (state1D.type === "linear") {
    const { a, b, c } = state1D.linear;
    const aStr = a === 1 ? "" : (a === -1 ? "-" : `${a}`);
    const bStr = b > 0 ? ` + ${b}` : (b < 0 ? ` - ${Math.abs(b)}` : "");
    const relTex = rel === "<=" ? "\\le" : (rel === ">=" ? "\\ge" : rel);

    formulaTex = `${aStr}x${bStr} ${relTex} ${c}`;

    // Solve: ax + b rel c => ax rel c - b
    const rhs = c - b;
    const root = rhs / a;
    const formattedRoot = Number.isInteger(root) ? root : root.toFixed(2);

    let effectiveRel = rel;
    if (a < 0) {
      // Flip relation
      if (rel === "<") effectiveRel = ">";
      else if (rel === "<=") effectiveRel = ">=";
      else if (rel === ">") effectiveRel = "<";
      else if (rel === ">=") effectiveRel = "<=";
    }

    const effRelTex = effectiveRel === "<=" ? "\\le" : (effectiveRel === ">=" ? "\\ge" : effectiveRel);
    setTex = `\\{x \\in \\mathbb{R} \\mid x ${effRelTex} ${formattedRoot}\\}`;

    if (effectiveRel === "<") {
      solutionTex = `x \\in (-\\infty, ${formattedRoot})`;
      intervals = [{ start: -Infinity, end: root, includeStart: false, includeEnd: false }];
    } else if (effectiveRel === "<=") {
      solutionTex = `x \\in (-\\infty, ${formattedRoot}]`;
      intervals = [{ start: -Infinity, end: root, includeStart: false, includeEnd: true }];
    } else if (effectiveRel === ">") {
      solutionTex = `x \\in (${formattedRoot}, \\infty)`;
      intervals = [{ start: root, end: Infinity, includeStart: false, includeEnd: false }];
    } else if (effectiveRel === ">=") {
      solutionTex = `x \\in [${formattedRoot}, \\infty)`;
      intervals = [{ start: root, end: Infinity, includeStart: true, includeEnd: false }];
    }

  } else if (state1D.type === "absolute") {
    const { h, r } = state1D.absolute;
    const hStr = h > 0 ? ` - ${h}` : (h < 0 ? ` + ${Math.abs(h)}` : "");
    const relTex = rel === "<=" ? "\\le" : (rel === ">=" ? "\\ge" : rel);

    formulaTex = `|x${hStr}| ${relTex} ${r}`;

    const leftBound = h - r;
    const rightBound = h + r;

    if (rel === "<" || rel === "<=") {
      const bra = rel === "<=" ? "[" : "(";
      const ket = rel === "<=" ? "]" : ")";
      const setRel = rel === "<=" ? "\\le" : "<";
      solutionTex = `x \\in ${bra}${leftBound}, ${rightBound}${ket}`;
      setTex = `\\{x \\in \\mathbb{R} \\mid ${leftBound} ${setRel} x ${setRel} ${rightBound}\\}`;
      intervals = [{ start: leftBound, end: rightBound, includeStart: !isStrict, includeEnd: !isStrict }];
    } else {
      const bra = rel === ">=" ? "[" : "(";
      const ket = rel === ">=" ? "]" : ")";
      const setRelL = rel === ">=" ? "\\le" : "<";
      const setRelR = rel === ">=" ? "\\ge" : ">";
      solutionTex = `x \\in (-\\infty, ${leftBound}${ket} \\cup ${bra}${rightBound}, \\infty)`;
      setTex = `\\{x \\in \\mathbb{R} \\mid x ${setRelL} ${leftBound} \\lor x ${setRelR} ${rightBound}\\}`;
      intervals = [
        { start: -Infinity, end: leftBound, includeStart: false, includeEnd: !isStrict },
        { start: rightBound, end: Infinity, includeStart: !isStrict, includeEnd: false }
      ];
    }

  } else if (state1D.type === "quadratic") {
    let { r1, r2 } = state1D.quadratic;
    if (r1 > r2) [r1, r2] = [r2, r1]; // sort

    const r1Str = r1 >= 0 ? `- ${r1}` : `+ ${Math.abs(r1)}`;
    const r2Str = r2 >= 0 ? `- ${r2}` : `+ ${Math.abs(r2)}`;
    const relTex = rel === "<=" ? "\\le" : (rel === ">=" ? "\\ge" : rel);

    formulaTex = `(x ${r1Str})(x ${r2Str}) ${relTex} 0`;

    if (r1 === r2) {
      if (rel === "<") {
        solutionTex = "\\emptyset \\quad (\\text{No solution})";
        setTex = "\\emptyset";
        intervals = [];
      } else if (rel === "<=") {
        solutionTex = `x = ${r1}`;
        setTex = `\\{${r1}\\}`;
        intervals = [{ start: r1, end: r1, includeStart: true, includeEnd: true }];
      } else if (rel === ">") {
        solutionTex = `x \\in \\mathbb{R} \\setminus \\{${r1}\\}`;
        setTex = `\\{x \\in \\mathbb{R} \\mid x \\neq ${r1}\\}`;
        intervals = [
          { start: -Infinity, end: r1, includeStart: false, includeEnd: false },
          { start: r1, end: Infinity, includeStart: false, includeEnd: false }
        ];
      } else {
        solutionTex = `x \\in \\mathbb{R}`;
        setTex = "\\mathbb{R}";
        intervals = [{ start: -Infinity, end: Infinity, includeStart: false, includeEnd: false }];
      }
    } else if (rel === "<" || rel === "<=") {
      const bra = rel === "<=" ? "[" : "(";
      const ket = rel === "<=" ? "]" : ")";
      const setRel = rel === "<=" ? "\\le" : "<";
      solutionTex = `x \\in ${bra}${r1}, ${r2}${ket}`;
      setTex = `\\{x \\in \\mathbb{R} \\mid ${r1} ${setRel} x ${setRel} ${r2}\\}`;
      intervals = [{ start: r1, end: r2, includeStart: !isStrict, includeEnd: !isStrict }];
    } else {
      const bra = rel === ">=" ? "[" : "(";
      const ket = rel === ">=" ? "]" : ")";
      const setRelL = rel === ">=" ? "\\le" : "<";
      const setRelR = rel === ">=" ? "\\ge" : ">";
      solutionTex = `x \\in (-\\infty, ${r1}${ket} \\cup ${bra}${r2}, \\infty)`;
      setTex = `\\{x \\in \\mathbb{R} \\mid x ${setRelL} ${r1} \\lor x ${setRelR} ${r2}\\}`;
      intervals = [
        { start: -Infinity, end: r1, includeStart: false, includeEnd: !isStrict },
        { start: r2, end: Infinity, includeStart: !isStrict, includeEnd: false }
      ];
    }
  }

  renderLatex("formula-katex", formulaTex, true);
  renderLatex("solution-katex", solutionTex, true);
  renderLatex("set-katex", setTex, true);

  renderNumberLineSVG(intervals);
}

function renderNumberLineSVG(intervals) {
  const svg = document.getElementById("numberline-svg");
  if (!svg) return;

  const width = 800;
  const height = 130;
  const minVal = -10;
  const maxVal = 10;
  const paddingX = 40;
  const axisY = 65;

  const valToX = (v) => {
    return paddingX + ((v - minVal) / (maxVal - minVal)) * (width - 2 * paddingX);
  };

  let html = "";

  // Base Axis Line
  html += `<line x1="${paddingX - 15}" y1="${axisY}" x2="${width - paddingX + 15}" y2="${axisY}" stroke="#334155" stroke-width="2" />`;
  // Arrow heads
  html += `<polygon points="${paddingX - 20},${axisY} ${paddingX - 10},${axisY - 5} ${paddingX - 10},${axisY + 5}" fill="#64748b" />`;
  html += `<polygon points="${width - paddingX + 20},${axisY} ${width - paddingX + 10},${axisY - 5} ${width - paddingX + 10},${axisY + 5}" fill="#64748b" />`;

  // Ticks & Labels
  for (let v = minVal; v <= maxVal; v += 1) {
    const x = valToX(v);
    const isMajor = v % 2 === 0;
    const tickLen = isMajor ? 10 : 5;
    const color = v === 0 ? "#94a3b8" : "#475569";
    html += `<line x1="${x}" y1="${axisY - tickLen}" x2="${x}" y2="${axisY + tickLen}" stroke="${color}" stroke-width="${v === 0 ? 2 : 1}" />`;

    if (isMajor) {
      html += `<text x="${x}" y="${axisY + 28}" text-anchor="middle" font-family="'Fira Code', monospace" font-size="12" fill="${v === 0 ? '#f1f5f9' : '#64748b'}">${v}</text>`;
    }
  }

  // Draw Solution Interval Overlays
  intervals.forEach(iv => {
    const startX = iv.start === -Infinity ? paddingX - 15 : valToX(iv.start);
    const endX = iv.end === Infinity ? width - paddingX + 15 : valToX(iv.end);

    // Glowing highlight line
    html += `<line x1="${startX}" y1="${axisY}" x2="${endX}" y2="${axisY}" stroke="#22d3ee" stroke-width="7" stroke-linecap="round" opacity="0.9" />`;
    html += `<line x1="${startX}" y1="${axisY}" x2="${endX}" y2="${axisY}" stroke="#818cf8" stroke-width="12" stroke-linecap="round" opacity="0.25" />`;

    // Arrow at boundary if infinite
    if (iv.start === -Infinity) {
      html += `<polygon points="${paddingX - 25},${axisY} ${paddingX - 12},${axisY - 7} ${paddingX - 12},${axisY + 7}" fill="#22d3ee" />`;
    } else {
      // Start node
      const r = 6;
      const fill = iv.includeStart ? "#22d3ee" : "#070a11";
      html += `<circle cx="${startX}" cy="${axisY}" r="${r}" fill="${fill}" stroke="#22d3ee" stroke-width="3" />`;
    }

    if (iv.end === Infinity) {
      html += `<polygon points="${width - paddingX + 25},${axisY} ${width - paddingX + 12},${axisY - 7} ${width - paddingX + 12},${axisY + 7}" fill="#22d3ee" />`;
    } else {
      // End node
      const r = 6;
      const fill = iv.includeEnd ? "#22d3ee" : "#070a11";
      html += `<circle cx="${endX}" cy="${axisY}" r="${r}" fill="${fill}" stroke="#22d3ee" stroke-width="3" />`;
    }
  });

  svg.innerHTML = html;
}

/* ========================================================
   3. 2D CARTESIAN PLANE & HALF-PLANE VISUALIZER
   ======================================================== */
const state2D = {
  m: 1.0,
  b: 0.0,
  rel: ">="
};

function init2DPlane() {
  const mSlider = document.getElementById("m-slider");
  const bSlider = document.getElementById("b-slider");
  const mVal = document.getElementById("m-val");
  const bVal = document.getElementById("b-val");

  mSlider.addEventListener("input", (e) => {
    state2D.m = parseFloat(e.target.value);
    mVal.textContent = state2D.m.toFixed(1);
    draw2DPlane();
  });

  bSlider.addEventListener("input", (e) => {
    state2D.b = parseFloat(e.target.value);
    bVal.textContent = state2D.b.toFixed(1);
    draw2DPlane();
  });

  const relBtns = document.querySelectorAll("#plane-rel-selector .rel-btn");
  relBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      relBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state2D.rel = btn.getAttribute("data-rel");
      draw2DPlane();
    });
  });

  // Mouse coordinate probe
  const canvas = document.getElementById("cartesian-canvas");
  const probe = document.getElementById("coord-probe");

  canvas.addEventListener("mousemove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Map to math coords
    const scale = canvas.width / 12; // [-6, 6]
    const mx = (px - canvas.width / 2) / scale;
    const my = (canvas.height / 2 - py) / scale;

    const lineY = state2D.m * mx + state2D.b;
    let satisfies = false;
    if (state2D.rel === ">=") satisfies = my >= lineY;
    else if (state2D.rel === "<=") satisfies = my <= lineY;
    else if (state2D.rel === ">") satisfies = my > lineY;
    else if (state2D.rel === "<") satisfies = my < lineY;

    probe.innerHTML = `Pointer: <strong>(${mx.toFixed(2)}, ${my.toFixed(2)})</strong> &rarr; ` +
      (satisfies 
        ? `<span style="color:#10b981; font-weight:600;">✓ Inside Solution Set</span>` 
        : `<span style="color:#f43f5e; font-weight:600;">✕ Outside Solution Set</span>`);
  });

  canvas.addEventListener("mouseleave", () => {
    probe.textContent = "Hover plane to probe points";
  });

  draw2DPlane();
}

window.setPlanePreset = function(m, b, rel) {
  state2D.m = m;
  state2D.b = b;
  state2D.rel = rel;

  document.getElementById("m-slider").value = m;
  document.getElementById("m-val").textContent = m.toFixed(1);
  document.getElementById("b-slider").value = b;
  document.getElementById("b-val").textContent = b.toFixed(1);

  const relBtns = document.querySelectorAll("#plane-rel-selector .rel-btn");
  relBtns.forEach(btn => {
    if (btn.getAttribute("data-rel") === rel) btn.classList.add("active");
    else btn.classList.remove("active");
  });

  draw2DPlane();
};

function draw2DPlane() {
  const canvas = document.getElementById("cartesian-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const w = canvas.width;
  const h = canvas.height;
  const centerX = w / 2;
  const centerY = h / 2;
  const gridRange = 6; // from -6 to 6
  const scale = w / (gridRange * 2);

  // Update formula text
  const m = state2D.m;
  const b = state2D.b;
  const rel = state2D.rel;
  const relTex = rel === "<=" ? "\\le" : (rel === ">=" ? "\\ge" : rel);
  const mStr = m === 1 ? "" : (m === -1 ? "-" : `${m}`);
  const bStr = b > 0 ? ` + ${b}` : (b < 0 ? ` - ${Math.abs(b)}` : "");
  renderLatex("plane-katex", `y ${relTex} ${mStr}x${bStr}`);

  // Clear canvas
  ctx.fillStyle = "#090d16";
  ctx.fillRect(0, 0, w, h);

  // Grid Lines
  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  ctx.lineWidth = 1;

  for (let x = -gridRange; x <= gridRange; x++) {
    const px = centerX + x * scale;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }
  for (let y = -gridRange; y <= gridRange; y++) {
    const py = centerY - y * scale;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();
  }

  // Shading the Inequation Region
  ctx.save();
  ctx.fillStyle = "rgba(34, 211, 238, 0.16)";
  ctx.beginPath();

  // Find line coordinates across canvas bounds x from -gridRange to +gridRange
  const xLeft = -gridRange - 2;
  const xRight = gridRange + 2;
  const yAtLeft = m * xLeft + b;
  const yAtRight = m * xRight + b;

  const px1 = centerX + xLeft * scale;
  const py1 = centerY - yAtLeft * scale;
  const px2 = centerX + xRight * scale;
  const py2 = centerY - yAtRight * scale;

  if (rel === ">=" || rel === ">") {
    // Shade above line: polygon through top corners
    ctx.moveTo(px1, py1);
    ctx.lineTo(px2, py2);
    ctx.lineTo(w + 10, -10);
    ctx.lineTo(-10, -10);
    ctx.closePath();
  } else {
    // Shade below line: polygon through bottom corners
    ctx.moveTo(px1, py1);
    ctx.lineTo(px2, py2);
    ctx.lineTo(w + 10, h + 10);
    ctx.lineTo(-10, h + 10);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();

  // Draw Axes
  ctx.strokeStyle = "rgba(148, 163, 184, 0.5)";
  ctx.lineWidth = 2;

  // X-Axis
  ctx.beginPath();
  ctx.moveTo(0, centerY);
  ctx.lineTo(w, centerY);
  ctx.stroke();

  // Y-Axis
  ctx.beginPath();
  ctx.moveTo(centerX, 0);
  ctx.lineTo(centerX, h);
  ctx.stroke();

  // Draw Boundary Line
  ctx.save();
  const isDashed = rel === "<" || rel === ">";
  if (isDashed) {
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = "#f43f5e"; // Rose for strict boundary
  } else {
    ctx.setLineDash([]);
    ctx.strokeStyle = "#22d3ee"; // Cyan for solid boundary
  }
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px1, py1);
  ctx.lineTo(px2, py2);
  ctx.stroke();
  ctx.restore();

  // Label Origin & Axis Marks
  ctx.fillStyle = "#64748b";
  ctx.font = "10px 'Fira Code', monospace";
  ctx.fillText("0", centerX + 5, centerY + 12);
  ctx.fillText("x", w - 15, centerY - 6);
  ctx.fillText("y", centerX + 8, 15);
}

/* ========================================================
   4. EULER'S IDENTITY & UNIT CIRCLE VISUALIZER
   ======================================================== */
function initEulerVisualizer() {
  const slider = document.getElementById("euler-slider");
  const angleLabel = document.getElementById("euler-angle-val");
  const canvas = document.getElementById("euler-canvas");
  if (!slider || !canvas) return;

  const ctx = canvas.getContext("2d");

  function draw() {
    const theta = parseFloat(slider.value);
    const deg = Math.round((theta * 180) / Math.PI);
    
    // Pi fraction text
    let piFraction = (theta / Math.PI).toFixed(2) + "\\pi";
    if (Math.abs(theta - Math.PI) < 0.08) piFraction = "\\pi";
    else if (Math.abs(theta - Math.PI / 2) < 0.08) piFraction = "\\frac{\\pi}{2}";
    else if (Math.abs(theta - 2 * Math.PI) < 0.08) piFraction = "2\\pi";

    angleLabel.innerHTML = `${theta.toFixed(2)} rad (${deg}°)`;

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // KaTeX render for the dynamic evaluation
    const sign = sinT >= 0 ? "+" : "-";
    const evalLatex = `e^{i(${theta.toFixed(2)})} = \\cos(${deg}^\\circ) + i\\sin(${deg}^\\circ) = ${cosT.toFixed(2)} ${sign} ${Math.abs(sinT).toFixed(2)}i`;
    renderLatex("euler-eval-katex", evalLatex);

    // Canvas rendering
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const radius = 100;

    ctx.clearRect(0, 0, w, h);

    // Coordinate grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0); ctx.lineTo(cx, h);
    ctx.moveTo(0, cy); ctx.lineTo(w, cy);
    ctx.stroke();

    // Unit circle
    ctx.strokeStyle = "rgba(99, 102, 241, 0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
    ctx.stroke();

    // Angle sector arc
    ctx.fillStyle = "rgba(34, 211, 238, 0.12)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 32, 0, -theta, true);
    ctx.closePath();
    ctx.fill();

    // Point on unit circle
    const px = cx + radius * cosT;
    const py = cy - radius * sinT; // invert Y for canvas

    // Triangle projections (cos & sin components)
    ctx.strokeStyle = "rgba(245, 158, 11, 0.6)"; // Cosine line
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, cy);
    ctx.stroke();

    ctx.strokeStyle = "rgba(16, 185, 129, 0.6)"; // Sine line
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Vector line
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Glowing tip dot
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "#22d3ee";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.shadowBlur = 0; // reset

    // Re & Im axis labels
    ctx.fillStyle = "#64748b";
    ctx.font = "11px 'Fira Code', monospace";
    ctx.fillText("Re", w - 24, cy - 8);
    ctx.fillText("Im", cx + 8, 18);
    ctx.fillText("1", cx + radius + 4, cy - 6);
    ctx.fillText("-1", cx - radius - 18, cy - 6);
  }

  slider.addEventListener("input", draw);
  draw();
}
