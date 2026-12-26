// Tuyết rơi cho nền tối. Tự dừng khi: chuyển sang sáng, người dùng tắt, tab bị ẩn, hoặc máy bật giảm chuyển động.
// Dùng: const snow = createSnow(); snow.setEnabled(true | false);
export function createSnow(): { setEnabled(on: boolean): void } {
  const canvas = document.createElement("canvas");
  canvas.className = "snow";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let flakes: { x: number; y: number; r: number; speed: number; phase: number }[] = [];
  let enabled = false;
  let frame = 0;
  let last = 0;

  const newFlake = (y: number) => ({
    x: Math.random() * innerWidth,
    y,
    r: 1 + Math.random() * 2.2,
    speed: 18 + Math.random() * 34, // px mỗi giây
    phase: Math.random() * Math.PI * 2,
  });

  function resize(): void {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.min(110, Math.round(innerWidth / 14));
    flakes = Array.from({ length: count }, () => newFlake(Math.random() * innerHeight));
  }

  function draw(now: number): void {
    if (!ctx) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.fillStyle = "rgba(235, 244, 255, 0.65)";
    for (const f of flakes) {
      f.y += f.speed * dt;
      f.x += Math.sin(now / 1400 + f.phase) * 12 * dt;
      if (f.y > innerHeight + 4) Object.assign(f, newFlake(-4));
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    frame = requestAnimationFrame(draw);
  }

  function update(): void {
    cancelAnimationFrame(frame);
    const run = enabled && !reduced.matches && !document.hidden;
    if (!run) {
      canvas.remove();
      return;
    }
    if (!canvas.isConnected) {
      document.body.append(canvas);
      resize();
    }
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }

  addEventListener("resize", () => canvas.isConnected && resize());
  document.addEventListener("visibilitychange", update);
  reduced.addEventListener("change", update);
  return {
    setEnabled(on: boolean): void {
      enabled = on;
      update();
    },
  };
}
