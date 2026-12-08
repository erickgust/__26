const FRAME_DELIMITER = "\n---FRAME---\n";

const FPS = 20;
const FRAME_DURATION = 1000 / FPS;

const modules = import.meta.glob<string>("../ascii/chunks/*.txt", {
  query: "?raw",
  import: "default",
});

const pre = document.querySelector<HTMLPreElement>("pre[data-ascii-animation]");

let timer: ReturnType<typeof setInterval> | undefined;
let framesPromise: Promise<string[]> | undefined;
let frameIndex = 0;
let direction = 1;
let paused = false;
let onScreen = false;

const shouldRun = () => onScreen && !paused && !document.hidden;

async function loadFrames() {
  const keys = Object.keys(modules).sort();
  const chunks = await Promise.all(keys.map((key) => modules[key]()));
  return chunks.flatMap((chunk) => chunk.split(FRAME_DELIMITER));
}

async function update() {
  clearInterval(timer);
  timer = undefined;
  if (!pre || !shouldRun()) return;

  framesPromise ??= loadFrames();
  const frames = await framesPromise;
  if (frames.length === 0 || timer !== undefined || !shouldRun()) return;

  timer = setInterval(() => {
    frameIndex += direction;
    if (frameIndex >= frames.length - 1) direction = -1;
    if (frameIndex <= 0) direction = 1;
    pre.textContent = frames[frameIndex];
  }, FRAME_DURATION);
}

if (pre && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    update();
  }).observe(pre);

  document.addEventListener("visibilitychange", update);

  document.addEventListener("click", (event) => {
    const toggle =
      event.target instanceof Element &&
      event.target.closest("button[data-ascii-toggle]");
    if (!toggle) return;

    paused = !paused;
    toggle.textContent = paused ? "[▶]" : "[⬛]";
    toggle.setAttribute("aria-pressed", String(paused));
    update();
  });
}
