// Vẽ hạt theo mùa trên một canvas nằm sau nội dung (mở rộng từ snow.ts).
// Tự dừng khi: gọi show(null), mùa đó không có hạt, tab bị ẩn, hoặc máy bật giảm chuyển động.
// Dùng: const scene = createSeasonScene(); scene.show("autumn", "dark"); scene.show(null);
import { PARTICLES, SUNLIGHT, type Season, type Shape, type Theme } from "./seasons";

interface Item {
  shape: Shape;
  color: string;
  x: number;
  y: number;
  size: number;
  speed: number; // px mỗi giây
  phase: number;
  spin: number;
}

/** Ít hạt: [nhiều nhất, số px bề rộng cho mỗi hạt]. */
const DENSITY: Record<Shape, readonly [number, number]> = { snow: [60, 22], petal: [26, 45], blossom: [26, 45], leaf: [20, 60], firefly: [24, 48] };
const SIZE: Record<Shape, readonly [number, number]> = { snow: [1, 3.2], petal: [5, 8], blossom: [3, 4.5], leaf: [8, 13], firefly: [1.4, 2.4] };
const SPEED: Record<Shape, readonly [number, number]> = { snow: [18, 52], petal: [20, 40], blossom: [18, 34], leaf: [22, 46], firefly: [6, 16] };
const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);

function trace(ctx: CanvasRenderingContext2D, shape: Shape, r: number): void {
  ctx.beginPath();
  if (shape === "petal") {
    // Cánh đào: nhọn ở cuống, khuyết nhẹ ở đầu.
    ctx.moveTo(0, r);
    ctx.bezierCurveTo(-r * 1.1, r * 0.2, -r * 0.8, -r, -r * 0.15, -r * 0.85);
    ctx.lineTo(0, -r * 0.6);
    ctx.lineTo(r * 0.15, -r * 0.85);
    ctx.bezierCurveTo(r * 0.8, -r, r * 1.1, r * 0.2, 0, r);
  } else if (shape === "blossom") {
    // Hoa mai: năm cánh tròn.
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.moveTo(Math.cos(a) * r + r * 0.72, Math.sin(a) * r);
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r, r * 0.72, 0, Math.PI * 2);
    }
  } else if (shape === "leaf") {
    ctx.moveTo(0, r);
    ctx.quadraticCurveTo(-r * 0.95, 0, 0, -r);
    ctx.quadraticCurveTo(r * 0.95, 0, 0, r);
  } else {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
}

function drawItem(ctx: CanvasRenderingContext2D, item: Item, now: number): void {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.fillStyle = item.color;
  if (item.shape === "firefly") {
    const glow = Math.max(0, Math.sin(now / 1100 + item.phase)); // sáng dần rồi tắt dần
    ctx.globalAlpha = glow * 0.18;
    trace(ctx, "firefly", item.size * 4);
    ctx.fill();
    ctx.globalAlpha = glow * 0.9;
  } else if (item.shape === "snow") {
    ctx.globalAlpha = 0.65;
  } else {
    ctx.rotate(item.phase + (now / 1000) * item.spin);
    ctx.scale(0.35 + 0.65 * Math.abs(Math.cos(now / 1600 + item.phase)), 1); // lật nghiêng khi rơi
  }
  trace(ctx, item.shape, item.size);
  ctx.fill();
  if (item.shape === "leaf") {
    // Gân lá: khoét một đường mảnh cho thấy nền.
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, item.size * 0.9);
    ctx.lineTo(0, -item.size * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSunlight(ctx: CanvasRenderingContext2D, now: number): void {
  const reach = Math.max(innerWidth, innerHeight) * 0.55;
  const light = ctx.createRadialGradient(innerWidth, 0, 0, innerWidth, 0, reach);
  light.addColorStop(0, SUNLIGHT);
  light.addColorStop(1, `${SUNLIGHT}00`);
  ctx.globalAlpha = 0.75 + 0.15 * Math.sin(now / 2600);
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.globalAlpha = 1;
}

export interface SeasonScene {
  /** null = tắt. Gọi lại với cùng tham số thì không dựng lại. */
  show(season: Season | null, theme?: Theme): void;
}

/** onRunning: báo khi hạt bắt đầu hoặc ngừng hiện, để app lót nền cho chữ. */
export function createSeasonScene(onRunning: (running: boolean) => void = () => {}): SeasonScene {
  const canvas = document.createElement("canvas");
  canvas.className = "season-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let season: Season | null = null;
  let theme: Theme = "light";
  let items: Item[] = [];
  let frame = 0;
  let last = 0;

  function place(item: Item, y: number): void {
    item.x = Math.random() * innerWidth;
    item.y = y;
    item.size = between(SIZE[item.shape]);
    item.speed = between(SPEED[item.shape]);
    item.phase = Math.random() * Math.PI * 2;
    item.spin = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.7);
  }

  function rebuild(): void {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    const kinds = season ? PARTICLES[season][theme] : [];
    if (!kinds[0]) return void (items = []);
    const [most, every] = DENSITY[kinds[0].shape];
    items = Array.from({ length: Math.min(most, Math.round(innerWidth / every)) }, (_, i) => {
      const item: Item = { ...kinds[i % kinds.length]!, x: 0, y: 0, size: 0, speed: 0, phase: 0, spin: 0 };
      place(item, Math.random() * innerHeight);
      return item;
    });
  }

  function move(item: Item, now: number, dt: number): void {
    if (item.shape === "firefly") {
      const heading = item.phase + Math.sin(now / 2300 + item.phase) * 2;
      item.x = (item.x + Math.cos(heading) * item.speed * dt + innerWidth) % innerWidth;
      item.y = (item.y + Math.sin(heading) * item.speed * dt + innerHeight) % innerHeight;
      return;
    }
    item.y += item.speed * dt;
    item.x += Math.sin(now / 1400 + item.phase) * (item.shape === "snow" ? 12 : 26) * dt;
    if (item.y > innerHeight + item.size) place(item, -14);
  }

  function draw(now: number): void {
    if (!ctx) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const item of items) {
      move(item, now, dt);
      drawItem(ctx, item, now);
    }
    if (season === "summer" && theme === "light") {
      ctx.globalCompositeOperation = "destination-over"; // nắng nằm sau lá
      drawSunlight(ctx, now);
      ctx.globalCompositeOperation = "source-over";
    }
    frame = requestAnimationFrame(draw);
  }

  function update(): void {
    cancelAnimationFrame(frame);
    const running = season !== null && PARTICLES[season][theme].length > 0 && !reduced.matches && !document.hidden;
    if (running !== canvas.isConnected) onRunning(running);
    if (!running) return canvas.remove();
    if (!canvas.isConnected) document.body.append(canvas);
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }

  addEventListener("resize", () => canvas.isConnected && rebuild());
  document.addEventListener("visibilitychange", update);
  reduced.addEventListener("change", update);
  return {
    show(nextSeason, nextTheme = theme) {
      if (nextSeason === season && nextTheme === theme) return;
      season = nextSeason;
      theme = nextTheme;
      rebuild();
      update();
    },
  };
}
