import { FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import type { Technique } from './ink.ts';
import { oval, polygon } from './outline.ts';
import type { Ground, Style } from './style.ts';

const { width, height } = FRAME;

/** Draws what is behind a scene. Scenes that follow each other get different ones. */
export function drawBackdrop(canvas: Canvas2D, style: Style, index: number, time: number): void {
  const ground = style.grounds[index % style.grounds.length]!;
  const sky = canvas.createLinearGradient(0, 0, 0, height);

  sky.addColorStop(0, ground.sky[0]);
  sky.addColorStop(1, ground.sky[1]);
  canvas.fillStyle = sky;
  canvas.fillRect(0, 0, width, height);
  settings[style.technique](canvas, ground, index, time);
}

/** Draws what is around a scene and stays in front of shapes that run off the edge. */
export function drawSurround(canvas: Canvas2D, style: Style): void {
  surrounds[style.technique]?.(canvas, style.grounds[0]);
}

const surrounds: Partial<Record<Technique, (canvas: Canvas2D, ground: Ground) => void>> = {
  paper(canvas) {
    paperGrain ??= specks(1500, 3, 1.4);
    canvas.fillStyle = '#5a3a1e1a';
    canvas.fill(paperGrain);
  },
  chalk(canvas, ground) {
    // The board shows through chalk wherever it is rough.
    boardGrain ??= specks(5200, 2, 2);
    canvas.fillStyle = `${ground.sky[1]}a6`;
    canvas.fill(boardGrain);
    drawBoardFrame(canvas);
  },
  pen: drawBinding
};

let paperGrain: Path2D | undefined;

let boardGrain: Path2D | undefined;

/** Small marks all over the frame. */
function specks(count: number, long: number, thick: number): Path2D {
  const marks = new Path2D();

  for (let mark = 0; mark < count; mark++)
    marks.rect(scatter(mark * 2 + 0.5) * width, scatter(mark * 3 + 0.7) * height, long, thick);

  return marks;
}

/** The wire that holds the notebook together. */
function drawBinding(canvas: Canvas2D, ground: Ground): void {
  for (let x = 30; x < width; x += 44) {
    canvas.fillStyle = `${ground.ink}4d`;
    canvas.fill(new Path2D(oval(x, 32, 9)));
    canvas.strokeStyle = '#6f7690';
    canvas.lineWidth = 5;
    canvas.lineCap = 'round';
    canvas.stroke(new Path2D(`M${x} 32C${x - 12} 22 ${x - 10} 4 ${x + 2} -8`));
  }
}

const settings: Record<
  Technique,
  (canvas: Canvas2D, ground: Ground, index: number, time: number) => void
> = {
  paper(canvas, ground, index, time) {
    const [far, middle, near] = ground.land!;

    drawSky(canvas, ground, index, time);
    // Nearer layers drift further, which gives the paper its depth.
    drawRidge(canvas, far, { base: 1108, swell: 36, phase: index * 1.7 + time * 0.02 });
    drawRidge(canvas, middle, { base: 1150, swell: 26, phase: index * 2.9 + 2 + time * 0.04 });

    if (!ground.night) drawTrees(canvas, near, index);

    drawRidge(canvas, near, { base: 1196, swell: 18, phase: index * 0.8 + 4 + time * 0.06 });
  },
  chalk(canvas, _ground, index) {
    // What is left of the lesson before this one, wiped off with the side of a hand.
    canvas.lineCap = 'round';

    for (let swipe = 0; swipe < 9; swipe++) {
      const [x, y] = [scatter(swipe + index * 9) * width, scatter(swipe * 3 + index + 1) * height];

      canvas.strokeStyle = swipe % 2 ? '#ffffff08' : '#ffffff05';
      canvas.lineWidth = 60 + scatter(swipe + 5) * 90;
      canvas.beginPath();
      canvas.moveTo(x - 260, y);
      canvas.quadraticCurveTo(x, y - 90 + scatter(swipe) * 60, x + 300, y + 30);
      canvas.stroke();
    }

    canvas.fillStyle = '#ffffff1c';

    for (let grain = 0; grain < 260; grain++)
      canvas.fillRect(scatter(grain) * width, scatter(grain * 7 + 3) * height, 2, 2);
  },
  flat(canvas, ground, index, time) {
    // One large shape that leaves the frame, in a slightly different tone of the background.
    canvas.fillStyle = `${ground.ink}14`;
    canvas.save();

    if (index % 3 === 0) canvas.fill(new Path2D(oval(650, 1090, 430 + time * 5)));
    else if (index % 3 === 1)
      canvas.fill(
        new Path2D(
          polygon([
            { x: 0, y: 760 - time * 5 },
            { x: width, y: 1080 },
            { x: width, y: height },
            { x: 0, y: height }
          ])
        )
      );
    else drawHalftone(canvas, time);

    canvas.restore();
  },
  pen(canvas, ground) {
    canvas.fillStyle = '#d3e0f4';

    for (let y = 118; y < height; y += 58) canvas.fillRect(0, y, width, 2);

    canvas.fillStyle = `${ground.accent}59`;
    canvas.fillRect(24, 0, 3, height);
  },
  draft(canvas, ground, index) {
    for (let line = 0; line * 30 < height; line++) {
      canvas.fillStyle = line % 4 ? '#ffffff0f' : '#ffffff24';
      canvas.fillRect(0, line * 30, width, line % 4 ? 1 : 2);
      canvas.fillRect(line * 30, 0, line % 4 ? 1 : 2, height);
    }

    // Construction lines around the work.
    canvas.strokeStyle = `${ground.ink}2e`;
    canvas.lineWidth = 2;
    canvas.setLineDash([18, 10]);
    canvas.stroke(new Path2D(oval(index % 2 ? 120 : 620, index % 2 ? 1010 : 940, 330)));
    canvas.setLineDash([]);
    canvas.strokeRect(22, 22, width - 44, height - 44);

    // The zones of the sheet, marked along its border.
    for (let zone = 1; zone < 8; zone++) {
      canvas.fillStyle = `${ground.ink}59`;
      canvas.fillRect(8, zone * 160 - 1, 14, 2);
      canvas.fillRect(width - 22, zone * 160 - 1, 14, 2);

      if (zone < 5) canvas.fillRect(zone * 144 - 1, 8, 2, 14);
    }

    canvas.lineWidth = 5;
    canvas.strokeStyle = `${ground.ink}8c`;
    canvas.stroke(
      new Path2D(
        `M22 62V22H62M${width - 62} 22H${width - 22}V62M22 ${height - 62}V${height - 22}H62M${width - 62} ${height - 22}H${width - 22}V${height - 62}`
      )
    );
  }
};

/** Printed dots that grow towards the corner. */
function drawHalftone(canvas: Canvas2D, time: number): void {
  const dots = new Path2D();

  for (let row = 0; row < 15; row++)
    for (let column = 0; column < 17; column++) {
      const [x, y] = [column * 46 + (row % 2) * 23, height - row * 40];
      const radius = 23 - Math.hypot(x, height - y) / (31 + time * 0.4);

      if (radius > 2) dots.addPath(new Path2D(oval(x, y, radius)));
    }

  canvas.fill(dots);
}

/** The wood around the board, and the ledge below with the chalk and what it left behind. */
function drawBoardFrame(canvas: Canvas2D): void {
  canvas.fillStyle = '#8a5b36';
  canvas.fillRect(0, 0, width, 14);
  canvas.fillRect(0, 0, 14, height);
  canvas.fillRect(width - 14, 0, 14, height);
  canvas.fillStyle = '#00000038';
  canvas.fillRect(14, 14, width - 28, 6);
  canvas.fillRect(14, 14, 5, height);
  canvas.fillStyle = '#a26d43';
  canvas.fillRect(0, 1222, width, 58);
  canvas.fillStyle = '#6d4526';
  canvas.fillRect(0, 1240, width, 40);

  for (const [x, long, colour] of [
    [88, 74, '#f6f3e6'],
    [186, 46, '#ff9db0'],
    [560, 62, '#ffe07a']
  ] as const) {
    canvas.fillStyle = colour;
    canvas.beginPath();
    canvas.roundRect(x, 1211, long, 14, 6);
    canvas.fill();
  }
}

function drawSky(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
  const x = [560, 170, 540][index % 3]!;

  if (ground.night) {
    canvas.fillStyle = `${ground.ink}cc`;

    for (let star = 0; star < 46; star++) {
      const twinkle = 1.5 + scatter(star) * 2.5 + Math.sin(time * 2 + star) * 0.8;

      canvas.fill(
        new Path2D(oval(scatter(star * 3 + 1) * width, scatter(star * 5 + 2) * 860, twinkle))
      );
    }
  }

  canvas.fillStyle = `${ground.night ? ground.ink : '#ffffff'}2e`;

  for (const radius of [330, 240, 150]) canvas.fill(new Path2D(oval(x, 800 - time * 3, radius)));
}

function drawRidge(
  canvas: Canvas2D,
  colour: string,
  { base, swell, phase }: { base: number; swell: number; phase: number }
): void {
  const ridge = (lift: number) => {
    canvas.beginPath();
    canvas.moveTo(0, height);

    for (let x = 0; x <= width; x += 20)
      canvas.lineTo(
        x,
        base -
          lift +
          Math.sin(x / 150 + phase) * swell +
          Math.sin(x / 61 + phase * 2) * swell * 0.25
      );

    canvas.lineTo(width, height);
    canvas.fill();
  };

  canvas.fillStyle = '#0b13302b';
  ridge(12);
  canvas.fillStyle = colour;
  ridge(0);
}

function drawTrees(canvas: Canvas2D, colour: string, index: number): void {
  canvas.fillStyle = colour;

  for (let tree = 0; tree < 7; tree++) {
    const x =
      tree < 4 ? scatter(tree + index) * 170 - 10 : width - scatter(tree + index) * 170 + 10;
    const tall = 60 + scatter(tree * 7 + index) * 68;

    for (const tier of [0, 0.28, 0.56]) {
      const top = 1192 - tall + tall * tier;
      const half = tall * (0.16 + tier * 0.24);

      canvas.fill(
        new Path2D(
          polygon([
            { x, y: top },
            { x: x + half, y: top + tall * 0.42 },
            { x: x - half, y: top + tall * 0.42 }
          ])
        )
      );
    }
  }
}

/** A number between 0 and 1 that is always the same for the same seed. */
function scatter(seed: number): number {
  const wild = Math.sin(seed * 127.1 + 311.7) * 43758.5453;

  return wild - Math.floor(wild);
}
