import { takeStarOrigin } from "./store";

type Star = { x: number; y: number; toX: number; toY: number; radius: number; phase: number };
const MOST = 160;

/** One light in the sky for each finished task or focus round. */
export class StarField {
  private readonly stars: Star[] = [];
  private readonly pen: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement, count: number) {
    this.pen = canvas.getContext("2d")!;
    this.match(count);
    for (const star of this.stars) Object.assign(star, { x: star.toX, y: star.toY });
  }

  /** Positions are shares of the window, so stars keep their place when it is resized. */
  match(count: number) {
    const wanted = Math.min(count, MOST);
    this.stars.length = Math.min(this.stars.length, wanted);
    if (this.stars.length === wanted) return;
    const origin = takeStarOrigin() ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    while (this.stars.length < wanted) {
      this.stars.push({
        x: origin.x / window.innerWidth, y: origin.y / window.innerHeight,
        toX: 0.08 + Math.random() * 0.84, toY: 0.08 + Math.random() * 0.42,
        radius: 2 + Math.random() * 2, phase: Math.random() * 6,
      });
    }
  }

  draw(seconds: number, time: number) {
    const { canvas, pen } = this;
    const { innerWidth: width, innerHeight: height } = window;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    pen.clearRect(0, 0, width, height);
    pen.globalCompositeOperation = "lighter";
    for (const star of this.stars) {
      star.x += (star.toX - star.x) * Math.min(1, seconds * 0.9);
      star.y += (star.toY - star.y) * Math.min(1, seconds * 0.7);
      const x = star.x * width + Math.sin(time * 0.3 + star.phase) * 9;
      const y = star.y * height + Math.cos(time * 0.24 + star.phase) * 7;
      const size = star.radius * (4 + 1.4 * Math.sin(time * 1.3 + star.phase));
      const glow = pen.createRadialGradient(x, y, 0, x, y, size * 2.4);
      glow.addColorStop(0, "rgba(255,250,225,1)");
      glow.addColorStop(0.12, "rgba(255,232,170,.8)");
      glow.addColorStop(1, "rgba(255,200,120,0)");
      pen.fillStyle = glow;
      pen.fillRect(x - size * 3, y - size * 3, size * 6, size * 6);
    }
  }
}
