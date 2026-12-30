/** L'aria di ciò che sta oltre il vetro, per i video e le immagini. */
export type Mood = "water" | "day" | "golden" | "night";

/** Come la scena illumina la sala. */
export interface Look {
    /** Il colore della luce che arriva sulle superfici. */
    light: [number, number, number];
    /** Il colore dell'orizzonte: tinge il pavimento dove lo si guarda di taglio, come su una porcellana satinata. */
    horizon: [number, number, number];
    /** Da 0, sala di porcellana chiara, a 1, sala di grafite: con una scena buia un pavimento bianco sembrerebbe acceso. */
    deep: number;
    /** I riflessi dell'acqua sul pavimento. */
    caustics: number;
}

type Rgb = [number, number, number];

const WHITE: Rgb = [1, 1, 1];
const PROBE = {width: 32, height: 18};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function step(from: number, to: number, value: number): number {
    const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return t * t * (3 - 2 * t);
}

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function average(pixels: Uint8ClampedArray, fromRow: number, toRow: number): Rgb {
    const sum: Rgb = [0, 0, 0];
    for (let i = fromRow * PROBE.width * 4; i < toRow * PROBE.width * 4; i += 4) {
        sum[0] += pixels[i];
        sum[1] += pixels[i + 1];
        sum[2] += pixels[i + 2];
    }
    const count = (toRow - fromRow) * PROBE.width * 255;
    return [sum[0] / count, sum[1] / count, sum[2] / count];
}

/**
 * Legge una foto o un fotogramma rimpicciolito a pochi punti e ne ricava la luce della sala:
 * così anche uno sfondo aggiunto dall'utente si accorda da solo con il pavimento.
 */
export function lookOfPicture(picture: CanvasImageSource, fallback: Look): Look {
    const canvas = document.createElement("canvas");
    canvas.width = PROBE.width;
    canvas.height = PROBE.height;
    const context = canvas.getContext("2d", {willReadFrequently: true});
    if (!context) return fallback;
    let pixels: Uint8ClampedArray;
    try {
        context.drawImage(picture, 0, 0, PROBE.width, PROBE.height);
        pixels = context.getImageData(0, 0, PROBE.width, PROBE.height).data;
    } catch {
        return fallback;
    }
    // La parte bassa dell'immagine è quella che tocca lo zoccolo: conta più del cielo.
    const horizon = average(pixels, Math.round(PROBE.height * 0.5), PROBE.height);
    const brightness = luminance(average(pixels, 0, PROBE.height)) * 0.3 + luminance(horizon) * 0.7;
    const peak = Math.max(...horizon, 0.02);
    const level = mix(0.62, 1, step(0.08, 0.42, brightness));
    return {
        light: WHITE.map((white, i) => mix(white, horizon[i] / peak, 0.3) * level) as Rgb,
        horizon,
        // Il passaggio è breve: a metà strada fra porcellana e grafite il pavimento sembrerebbe fango.
        deep: 1 - step(0.26, 0.4, brightness),
        caustics: fallback.caustics,
    };
}
