// Original artwork for the sample melodies, drawn in code. None of it copies a real album.
const SIZE = 512;

type Pen = CanvasRenderingContext2D;
type Stop = readonly [number, string];

/** The same seed always gives the same picture. */
function seeded(seed: number) {
  let value = seed;
  return () => (value = (value * 16807 + 11) % 2147483647) / 2147483647;
}

function gradient(pen: Pen, stops: readonly Stop[], x = 0, top = 0, bottom = SIZE) {
  const fill = pen.createLinearGradient(0, top, x, bottom);
  stops.forEach(([at, color]) => fill.addColorStop(at, color));
  return fill;
}

function background(pen: Pen, fill: string | CanvasGradient) {
  pen.fillStyle = fill;
  pen.fillRect(0, 0, SIZE, SIZE);
}

function circle(pen: Pen, x: number, y: number, radius: number, fill: string) {
  pen.fillStyle = fill;
  pen.beginPath();
  pen.arc(x, y, radius, 0, 7);
  pen.fill();
}

/** Fill everything below a line; `height` takes 0 to 1 across the picture. */
function hill(pen: Pen, fill: string | CanvasGradient, height: (u: number) => number) {
  pen.fillStyle = fill;
  pen.beginPath();
  pen.moveTo(0, SIZE);
  for (let x = 0; x <= SIZE; x += 4) pen.lineTo(x, SIZE * height(x / SIZE));
  pen.lineTo(SIZE, SIZE);
  pen.fill();
}

function dusk(pen: Pen) {
  background(pen, gradient(pen, [[0, "#2b2a6b"], [0.35, "#a3487f"], [0.6, "#ff8a5c"], [0.72, "#ffd08a"]]));
  circle(pen, SIZE * 0.62, SIZE * 0.6, SIZE * 0.13, "#fff0c9");
  ["#8b3f78", "#5b2c68", "#2f1c4e", "#170f30"].forEach((color, k) => hill(pen, color,
    (u) => 0.66 + k * 0.08 - Math.sin(u * (5 + k * 2) + k * 2) * 0.045 - Math.sin(u * 17 + k) * 0.012));
}

function bloom(pen: Pen) {
  background(pen, "#10241f");
  const random = seeded(4);
  const colors = ["#ff6f91", "#ffb3a7", "#ffd36e", "#f4f0e6", "#d63a6a"];
  for (let flower = 0; flower < 26; flower++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    const radius = SIZE * (0.05 + random() * 0.13);
    const petals = 5 + Math.floor(random() * 4);
    const turn = random() * 6;
    const color = colors[Math.floor(random() * colors.length)];
    for (let petal = 0; petal < petals; petal++) {
      pen.save();
      pen.translate(x, y);
      pen.rotate(turn + (petal * 2 * Math.PI) / petals);
      const fill = pen.createLinearGradient(0, 0, radius, 0);
      fill.addColorStop(0, "#7a1741");
      fill.addColorStop(0.6, color);
      pen.fillStyle = fill;
      pen.beginPath();
      pen.ellipse(radius * 0.55, 0, radius * 0.55, radius * 0.3, 0, 0, 7);
      pen.fill();
      pen.restore();
    }
    circle(pen, x, y, radius * 0.16, "#ffe08a");
  }
}

function tide(pen: Pen) {
  background(pen, "#e9f1ee");
  for (let k = 0; k < 34; k++) {
    hill(pen, `hsl(${196 + k * 0.9} ${58 + k * 0.6}% ${82 - k * 2}%)`,
      (u) => 0.18 + k * 0.027 + Math.sin(u * 7 + k * 0.32) * 0.035 * (k / 18) + Math.sin(u * 15 - k * 0.2) * 0.01);
  }
  circle(pen, SIZE * 0.3, SIZE * 0.2, SIZE * 0.085, "#ff6b4a");
}

function neon(pen: Pen) {
  background(pen, gradient(pen, [[0, "#0b0730"], [1, "#3c0c5c"]], SIZE));
  pen.globalCompositeOperation = "lighter";
  pen.lineWidth = SIZE * 0.007;
  for (let k = 0; k < 60; k++) {
    pen.strokeStyle = `hsla(${200 + k * 2.6} 95% 60% / .3)`;
    pen.beginPath();
    for (let a = 0; a <= 6.3; a += 0.05) {
      const radius = SIZE * (0.1 + k * 0.0058 + 0.055 * Math.sin(a * 3 + k * 0.08) + 0.03 * Math.sin(a * 7 - k * 0.1));
      pen.lineTo(SIZE / 2 + Math.cos(a) * radius, SIZE / 2 + Math.sin(a) * radius);
    }
    pen.stroke();
  }
  pen.globalCompositeOperation = "source-over";
}

function field(pen: Pen) {
  background(pen, gradient(pen, [[0, "#4fa8e0"], [0.55, "#d8f0f5"]]));
  const random = seeded(9);
  for (let cloud = 0; cloud < 6; cloud++) {
    const x = random() * SIZE;
    const y = SIZE * (0.12 + random() * 0.28);
    for (let puff = 0; puff < 14; puff++) {
      circle(pen, x + (random() - 0.5) * SIZE * 0.28, y + (random() - 0.5) * SIZE * 0.06, SIZE * (0.02 + random() * 0.04), "#ffffffdd");
    }
  }
  for (let blade = 0; blade < 2600; blade++) {
    const y = SIZE * (0.56 + 0.5 * Math.sqrt(blade / 2600));
    const near = (y / SIZE - 0.5) * 2;
    const x = random() * SIZE;
    pen.strokeStyle = `hsl(${78 + random() * 34} ${52 + random() * 20}% ${26 + random() * 34}%)`;
    pen.lineWidth = near * 3;
    pen.beginPath();
    pen.moveTo(x, y);
    pen.quadraticCurveTo(x + 4, y - near * SIZE * 0.05, x + (random() - 0.2) * SIZE * 0.05 * near, y - near * SIZE * 0.1);
    pen.stroke();
  }
  for (let flower = 0; flower < 150; flower++) {
    const y = SIZE * (0.6 + random() * 0.4);
    circle(pen, random() * SIZE, y, y * 0.011, "#ffd84d");
  }
}

function ink(pen: Pen) {
  background(pen, "#d9dde0");
  for (let k = 0; k < 6; k++) {
    const light = 66 - k * 11;
    const fill = gradient(pen, [[0, `hsl(205 24% ${light}%)`], [1, `hsla(205 20% ${light + 20}% / 0)`]], 0, SIZE * (0.3 + k * 0.1), SIZE * (0.62 + k * 0.11));
    hill(pen, fill, (u) => 0.44 + k * 0.085 - 0.12 * Math.abs(Math.sin(u * (3 + k) + k * 1.9))
      - 0.03 * Math.abs(Math.sin(u * 19 + k)) - 0.008 * Math.sin(u * 71));
  }
  circle(pen, SIZE * 0.72, SIZE * 0.22, SIZE * 0.06, "#c8372d");
}

const COVERS = { dusk, bloom, tide, neon, field, ink };
export type CoverId = keyof typeof COVERS;

export function drawCover(id: CoverId) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  COVERS[id](canvas.getContext("2d")!);
  return canvas;
}

/** Crop a picture to a square and copy it to a canvas, which is what the scenes read. */
export async function squareCover(picture: Blob) {
  const bitmap = await createImageBitmap(picture);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(1024, side);
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}
