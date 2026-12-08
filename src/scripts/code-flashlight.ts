import { randomGlyph } from "../lib/glyphs";

const BASE_OPACITY = 0.06;
const CURSOR_RADIUS = 150;
const CURSOR_OPACITY = 0.25;
const WANDER_RADIUS = 260;
const WANDER_OPACITY = 0.25;
const FOLLOW = 0.18;
const FADE = 0.08;
const SETTLED = 0.5;
const FLICKER_PER_STEP = 36;
const STEP_INTERVAL = 50;
const TEXT_MARGIN = 3;
const FALLOFF = 140;
const ALPHA_STEPS = 20;
const BUILD_HOLD = 150;
const BUILD_JITTER = 60;
const BUILD_DURATION = 250;
const FLOWER_SLOWDOWN = 1.5;
const VERTICAL_COST = 3;
const BRANCH_COVERAGE = 0.5;
const BUILD_RESOLVE = 0.6;
const GROW_MS_PER_PX = 1.1;
const GAP_COST = 2;
const TRAIL_COST = 0.5;

const quantize = (alpha: number) =>
  Math.round(alpha * ALPHA_STEPS) / ALPHA_STEPS;

function start(canvas: HTMLCanvasElement, art: HTMLPreElement) {
  const artCanvas = document.createElement("canvas");
  artCanvas.className = canvas.className;
  artCanvas.setAttribute("aria-hidden", "true");
  canvas.after(artCanvas);
  const ctx = canvas.getContext("2d");
  const artCtx = artCanvas.getContext("2d");
  const area = canvas.parentElement;
  if (!ctx || !artCtx || !area) {
    art.style.color = "inherit";
    return;
  }

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const artStyle = getComputedStyle(art);
  const font = `${artStyle.fontSize} ${artStyle.fontFamily}`;
  const lineHeight = Number.parseFloat(artStyle.lineHeight);
  const uppercase = artStyle.textTransform === "uppercase";
  const color = getComputedStyle(document.documentElement).getPropertyValue(
    "--color-white",
  );
  const range = document.createRange();

  let width = 0;
  let height = 0;
  let grid = {
    x: 0,
    y: 0,
    cellWidth: 0,
    cols: 0,
    rows: 0,
    artCol: 0,
    artRow: 0,
  };
  let baseline = 0;
  let code: string[] = [];
  let buildStart: number[] = [];
  let buildEnd = 0;
  let buildDuration: number[] = [];
  let shownChar: string[] = [];
  let shownAlpha: number[] = [];
  let shownArtChar: string[] = [];
  let shownArtAlpha: number[] = [];
  let buildOrigin: number | null = reducedMotion
    ? Number.NEGATIVE_INFINITY
    : null;

  const drawCell = (
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    char: string,
    alpha: number,
  ) => {
    context.clearRect(x, y, grid.cellWidth, lineHeight);
    if (!char || alpha <= 0) return;
    context.globalAlpha = alpha;
    context.fillText(uppercase ? char.toUpperCase() : char, x, y + baseline);
  };

  const measure = (origin: DOMRect) => {
    let cellWidth = ctx.measureText("M").width;
    let artLeft = 0;
    let artTop = 0;
    const text = art.firstChild;
    if (text instanceof Text && art.offsetParent) {
      const length = text.data.indexOf("\n");
      range.setStart(text, 0);
      range.setEnd(text, length);
      const first = range.getBoundingClientRect();
      cellWidth = first.width / length;
      artLeft = first.left - origin.left;
      artTop = first.top - origin.top;
    }
    const x = (artLeft % cellWidth) - cellWidth;
    const y = (artTop % lineHeight) - lineHeight;
    return {
      x,
      y,
      cellWidth,
      cols: Math.ceil((width - x) / cellWidth),
      rows: Math.ceil((height - y) / lineHeight),
      artCol: Math.round((artLeft - x) / cellWidth),
      artRow: Math.round((artTop - y) / lineHeight),
    };
  };

  const blockedCells = (origin: DOMRect) => {
    const blocked = new Set<number>();
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || art.contains(node)) continue;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        const left = rect.left - origin.left - TEXT_MARGIN - grid.x;
        const top = rect.top - origin.top - TEXT_MARGIN - grid.y;
        const col0 = Math.max(0, Math.floor(left / grid.cellWidth));
        const col1 = Math.min(
          grid.cols,
          Math.ceil((left + rect.width + TEXT_MARGIN * 2) / grid.cellWidth),
        );
        const row0 = Math.max(0, Math.floor(top / lineHeight));
        const row1 = Math.min(
          grid.rows,
          Math.ceil((top + rect.height + TEXT_MARGIN * 2) / lineHeight),
        );
        for (let row = row0; row < row1; row++) {
          for (let col = col0; col < col1; col++)
            blocked.add(row * grid.cols + col);
        }
      }
    }
    return blocked;
  };

  const flood = (
    seeds: ArrayLike<number>,
    cost: (i: number) => number,
    { vertical = 1, passes = 64 } = {},
  ) => {
    const { cols, rows, cellWidth } = grid;
    const step = lineHeight * vertical;
    const diagonal = Math.hypot(cellWidth, step);
    const d = Float64Array.from(seeds);
    const factors = Float64Array.from(d, (_, i) => cost(i));
    const relax = (i: number, j: number, step: number) => {
      const factor = factors[i];
      if (factor && d[j] + step * factor < d[i]) {
        d[i] = d[j] + step * factor;
        return true;
      }
      return false;
    };
    for (let pass = 0, changed = true; changed && pass < passes; pass++) {
      changed = false;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const i = row * cols + col;
          if (col > 0) changed = relax(i, i - 1, cellWidth) || changed;
          if (row > 0) {
            changed = relax(i, i - cols, step) || changed;
            if (col > 0) changed = relax(i, i - cols - 1, diagonal) || changed;
            if (col < cols - 1)
              changed = relax(i, i - cols + 1, diagonal) || changed;
          }
        }
      }
      for (let row = rows - 1; row >= 0; row--) {
        for (let col = cols - 1; col >= 0; col--) {
          const i = row * cols + col;
          if (col < cols - 1) changed = relax(i, i + 1, cellWidth) || changed;
          if (row < rows - 1) {
            changed = relax(i, i + cols, step) || changed;
            if (col < cols - 1)
              changed = relax(i, i + cols + 1, diagonal) || changed;
            if (col > 0) changed = relax(i, i + cols - 1, diagonal) || changed;
          }
        }
      }
    }
    return d;
  };

  const planBuild = (artChars: string[], distance: Float64Array) => {
    const { cols, rows } = grid;
    let leftmost = Number.POSITIVE_INFINITY;
    artChars.forEach((char, i) => {
      if (char) leftmost = Math.min(leftmost, i % cols);
    });
    const firstColumn = artChars
      .map((char, i) => (char && i % cols === leftmost ? i : -1))
      .filter((i) => i >= 0);
    const seed = firstColumn[Math.floor(firstColumn.length / 2)];
    const grown = flood(
      artChars.map((_, i) => (i === seed ? 0 : Number.POSITIVE_INFINITY)),
      (i) => (artChars[i] ? 1 : distance[i] <= lineHeight * 1.1 ? GAP_COST : 0),
      { vertical: VERTICAL_COST },
    );
    const bridged = flood(
      grown.map((px, i) => (artChars[i] ? px : Number.POSITIVE_INFINITY)),
      (i) => (artChars[i] ? 1 : GAP_COST),
      { vertical: VERTICAL_COST },
    );
    const reached = artChars.map((char, i) =>
      char ? bridged[i] : Number.POSITIVE_INFINITY,
    );
    const trail = flood(reached, () => TRAIL_COST);
    buildStart = Array.from(
      trail,
      (px) => BUILD_HOLD + px * GROW_MS_PER_PX + Math.random() * BUILD_JITTER,
    );

    const coverage = Array.from(
      { length: rows },
      (_, row) =>
        artChars.slice(row * cols, (row + 1) * cols).filter(Boolean).length,
    );
    const branchCoverage = Math.max(...coverage) * BRANCH_COVERAGE;
    buildDuration = buildStart.map((_, i) =>
      coverage[Math.floor(i / cols)] >= branchCoverage
        ? BUILD_DURATION
        : BUILD_DURATION * FLOWER_SLOWDOWN,
    );
    buildEnd = buildStart.reduce(
      (end, start, i) =>
        Number.isFinite(start) ? Math.max(end, start + buildDuration[i]) : end,
      0,
    );
  };

  let artSource: Node | null = null;
  let artKey = "";
  let artChars: string[] = [];
  let distance = new Float64Array(0);

  const resetGrid = (next: typeof grid) => {
    grid = next;
    const size = grid.cols * grid.rows;
    code = Array.from({ length: size }, randomGlyph);
    buildStart = [];
    shownChar = [];
    shownAlpha = [];
    shownArtChar = [];
    shownArtAlpha = [];
    artKey = "";
    ctx.clearRect(0, 0, width, height);
    artCtx.clearRect(0, 0, width, height);
  };

  const compose = (now: number) => {
    const origin = area.getBoundingClientRect();
    const next = measure(origin);
    if (
      next.cellWidth !== grid.cellWidth ||
      next.x !== grid.x ||
      next.y !== grid.y ||
      next.cols !== grid.cols ||
      next.rows !== grid.rows
    ) {
      resetGrid(next);
    }
    grid.artCol = next.artCol;
    grid.artRow = next.artRow;

    const source =
      art.firstChild instanceof Text && art.offsetParent
        ? art.firstChild
        : null;
    if (source && buildOrigin === null) buildOrigin = now;

    const key = `${grid.artCol},${grid.artRow}`;
    if (source !== artSource || key !== artKey) {
      artSource = source;
      artKey = key;
      const lines = source?.data.split("\n") ?? [];
      artChars = Array.from({ length: grid.cols * grid.rows }, (_, i) => {
        const line = lines[Math.floor(i / grid.cols) - grid.artRow];
        return line?.[(i % grid.cols) - grid.artCol]?.trim() ?? "";
      });
      distance = flood(
        artChars.map((char) => (char ? 0 : Number.POSITIVE_INFINITY)),
        () => 1,
        { passes: 1 },
      );
    }
    if (Number.isFinite(buildOrigin) && !buildStart.length) {
      planBuild(artChars, distance);
    }
    const elapsed = now - (buildOrigin ?? now);
    const building = buildOrigin !== null && elapsed < buildEnd;
    if (buildOrigin !== null && !building) {
      buildOrigin = Number.NEGATIVE_INFINITY;
    }
    const blocked = blockedCells(origin);

    for (let i = 0; i < artChars.length; i++) {
      const artChar = artChars[i];
      const near = blocked.has(i) ? 0 : Math.max(0, 1 - distance[i] / FALLOFF);
      let codeChar = artChar ? "" : code[i];
      let codeAlpha = near;
      let topChar = artChar;
      let topAlpha = artChar ? 1 : 0;

      if (building) {
        const progress = (elapsed - buildStart[i]) / buildDuration[i];
        if (progress < 1) codeAlpha = 0;
        if (progress < 0) {
          topAlpha = 0;
        } else if (progress < 1 && artChar) {
          topChar = progress < BUILD_RESOLVE ? randomGlyph() : artChar;
          topAlpha = 1 - (1 - progress) ** 3;
        }
      }

      codeAlpha = quantize(codeAlpha);
      topAlpha = quantize(topAlpha);
      if (codeAlpha <= 0) codeChar = "";
      if (topAlpha <= 0) topChar = "";
      const codeChanged =
        shownChar[i] !== codeChar || shownAlpha[i] !== codeAlpha;
      const topChanged =
        shownArtChar[i] !== topChar || shownArtAlpha[i] !== topAlpha;
      if (!codeChanged && !topChanged) continue;
      const x = grid.x + (i % grid.cols) * grid.cellWidth;
      const y = grid.y + Math.floor(i / grid.cols) * lineHeight;
      if (codeChanged) {
        shownChar[i] = codeChar;
        shownAlpha[i] = codeAlpha;
        drawCell(ctx, x, y, codeChar, codeAlpha);
      }
      if (topChanged) {
        shownArtChar[i] = topChar;
        shownArtAlpha[i] = topAlpha;
        drawCell(artCtx, x, y, topChar, topAlpha);
      }
    }
    return building;
  };

  const layout = () => {
    ({ width, height } = area.getBoundingClientRect());
    const dpr = devicePixelRatio;
    for (const context of [ctx, artCtx]) {
      context.canvas.width = width * dpr;
      context.canvas.height = height * dpr;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.font = font;
      context.textBaseline = "alphabetic";
      context.fillStyle = color;
    }
    const metrics = ctx.measureText("M");
    baseline =
      (lineHeight -
        metrics.fontBoundingBoxAscent -
        metrics.fontBoundingBoxDescent) /
        2 +
      metrics.fontBoundingBoxAscent;
    grid.cellWidth = 0;
    compose(performance.now());
  };

  canvas.style.maskImage = [
    `radial-gradient(circle ${CURSOR_RADIUS}px at var(--cursor-x, 0px) var(--cursor-y, 0px), rgb(0 0 0 / var(--cursor-opacity, 0)), transparent)`,
    `radial-gradient(circle ${WANDER_RADIUS}px at var(--wander-x, 50%) var(--wander-y, 50%), rgb(0 0 0 / var(--wander-opacity, 0)), transparent)`,
    `linear-gradient(rgb(0 0 0 / ${BASE_OPACITY}), rgb(0 0 0 / ${BASE_OPACITY}))`,
  ].join(", ");

  const cursor = { x: 0, y: 0, targetX: 0, targetY: 0, power: 0, target: 0 };
  let cursorFrame = 0;

  const follow = () => {
    cursor.x += (cursor.targetX - cursor.x) * FOLLOW;
    cursor.y += (cursor.targetY - cursor.y) * FOLLOW;
    cursor.power += (cursor.target - cursor.power) * FADE;
    const settled =
      Math.abs(cursor.targetX - cursor.x) < SETTLED &&
      Math.abs(cursor.targetY - cursor.y) < SETTLED &&
      Math.abs(cursor.target - cursor.power) < 0.01;
    if (settled) {
      cursor.x = cursor.targetX;
      cursor.y = cursor.targetY;
      cursor.power = cursor.target;
    }

    const style = canvas.style;
    style.setProperty("--cursor-x", `${cursor.x}px`);
    style.setProperty("--cursor-y", `${cursor.y}px`);
    style.setProperty(
      "--cursor-opacity",
      String(cursor.power * CURSOR_OPACITY),
    );
    cursorFrame = settled ? 0 : requestAnimationFrame(follow);
  };

  const wake = () => {
    if (!cursorFrame) cursorFrame = requestAnimationFrame(follow);
  };

  area.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const rect = area.getBoundingClientRect();
    cursor.targetX = event.clientX - rect.left;
    cursor.targetY = event.clientY - rect.top;
    if (cursor.power < 0.01) {
      cursor.x = cursor.targetX;
      cursor.y = cursor.targetY;
    }
    cursor.target = 1;
    wake();
  });
  area.addEventListener("pointerleave", () => {
    cursor.target = 0;
    wake();
  });

  if (!reducedMotion) {
    canvas.style.setProperty("--wander-opacity", String(WANDER_OPACITY));
  }

  const wander = (now: number) => {
    canvas.style.setProperty(
      "--wander-x",
      `${50 + 40 * Math.sin(now / 7000)}%`,
    );
    canvas.style.setProperty(
      "--wander-y",
      `${50 + 35 * Math.sin(now / 5300 + 1)}%`,
    );
  };

  let cancel: (() => void) | null = null;
  let lastStep = 0;
  let visible = false;

  const tick = () => {
    const now = performance.now();
    if (!reducedMotion) {
      wander(now);
      if (now - lastStep >= STEP_INTERVAL * 0.9) {
        for (let i = 0; i < FLICKER_PER_STEP; i++) {
          code[Math.floor(Math.random() * code.length)] = randomGlyph();
        }
        lastStep = now;
      }
    }
    const building = compose(now);
    if (building) {
      const id = requestAnimationFrame(tick);
      cancel = () => cancelAnimationFrame(id);
    } else {
      const id = setTimeout(tick, STEP_INTERVAL);
      cancel = () => clearTimeout(id);
    }
  };

  const restart = () => {
    cancel?.();
    cancel = null;
    if (visible && !document.hidden) tick();
  };

  document.fonts
    .load(font)
    .catch(() => {})
    .then(() => {
      new ResizeObserver(layout).observe(area);
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        restart();
      }).observe(art);
      new MutationObserver(() => {
        if (cancel) restart();
      }).observe(art, { childList: true });
      document.addEventListener("visibilitychange", restart);
    });
}

const canvas = document.querySelector<HTMLCanvasElement>(
  "canvas[data-code-flashlight]",
);
const art = document.querySelector<HTMLPreElement>("pre[data-ascii-animation]");
if (canvas && art) start(canvas, art);
