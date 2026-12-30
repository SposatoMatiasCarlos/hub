import type {HeartZones} from "./health.ts";

/** Curva del battito di un allenamento: un valore ogni `step` secondi, 0 dove manca la lettura. */
export interface HeartSeries {
    step: number;
    bpm: number[];
}

export type HeartStore = Record<string, HeartSeries | {error: string}>;

/**
 * Le cinque zone della band, dal 50% del massimo in su a passi del 10%: soglie verificate sui file veri.
 * Una sola tinta che si scurisce con l'intensità: l'ordine si legge anche senza distinguere i colori.
 */
export const ZONES: {key: keyof HeartZones; label: string; color: string; from: number}[] = [
    {key: "warmUp", label: "Riscaldamento", color: "#eda66f", from: 0.5},
    {key: "fatBurn", label: "Brucia grassi", color: "#e98046", from: 0.6},
    {key: "aerobic", label: "Aerobica", color: "#d94f36", from: 0.7},
    {key: "anaerobic", label: "Anaerobica", color: "#b3264b", from: 0.8},
    {key: "extreme", label: "Massima", color: "#6b1046", from: 0.9},
];

/** Sotto la prima zona. */
export const BELOW_ZONES = "#c3cad5";

export const zoneFloor = (index: number, hrMax: number) => Math.floor(hrMax * ZONES[index].from);

/** L'indice della zona, da 0 a 4; -1 sotto la prima. */
export function zoneIndex(bpm: number, hrMax: number): number {
    for (let i = ZONES.length - 1; i >= 0; i--) if (bpm >= zoneFloor(i, hrMax)) return i;
    return -1;
}

export function zoneRange(index: number, hrMax: number): string {
    return index === ZONES.length - 1 ? `da ${zoneFloor(index, hrMax)}` : `${zoneFloor(index, hrMax)}–${zoneFloor(index + 1, hrMax) - 1}`;
}

/** I buchi più corti si ricuciono; quelli più lunghi sono pause e restano vuoti. */
const BRIDGE_SECONDS = 20;

/** La curva ridotta a `points` valori medi, per disegnarla senza migliaia di punti. NaN dove la band non leggeva. */
export function resample({bpm}: HeartSeries, points: number): number[] {
    const size = bpm.length / points;
    if (size <= 1) return bpm.map(value => value || NaN);
    return Array.from({length: points}, (_, i) => {
        let sum = 0;
        let read = 0;
        for (let k = Math.floor(i * size); k < Math.min(Math.floor((i + 1) * size), bpm.length); k++) {
            if (bpm[k] === 0) continue;
            sum += bpm[k];
            read++;
        }
        return read ? sum / read : NaN;
    });
}

/** Media mobile che salta i buchi: `radius` secondi prima e dopo. NaN dove intorno non c'è niente. */
export function smooth({bpm, step}: HeartSeries, radius: number): number[] {
    const reach = Math.max(Math.round(radius / step), 1);
    const sums = new Float64Array(bpm.length + 1);
    const reads = new Uint32Array(bpm.length + 1);
    for (let i = 0; i < bpm.length; i++) {
        sums[i + 1] = sums[i] + bpm[i];
        reads[i + 1] = reads[i] + (bpm[i] ? 1 : 0);
    }
    return bpm.map((_, i) => {
        const from = Math.max(i - reach, 0);
        const to = Math.min(i + reach + 1, bpm.length);
        const read = reads[to] - reads[from];
        return read ? (sums[to] - sums[from]) / read : NaN;
    });
}

/** I tratti continui di una curva, in indici: fra uno e l'altro c'è una pausa. */
export function strokes(values: number[], step: number): [number, number][] {
    const pieces: [number, number][] = [];
    for (let i = 0; i < values.length; i++) {
        if (Number.isNaN(values[i])) continue;
        const last = pieces[pieces.length - 1];
        if (last && (i - last[1] === 1 || (i - last[1]) * step <= BRIDGE_SECONDS)) last[1] = i;
        else pieces.push([i, i]);
    }
    return pieces;
}

export interface HeartInterval {
    /** Secondi dall'inizio dell'allenamento. */
    start: number;
    end: number;
    avg: number;
    peak: number;
    /** Secondi per arrivare all'85% dall'inizio del blocco; null se non ci arriva. */
    toTarget: number | null;
    /** Secondi fra l'85 e il 95% del massimo. */
    inTarget: number;
    above: number;
    /** Il recupero che segue: quanti battiti si perdono nel primo minuto. */
    recovery: {seconds: number; lowest: number; dropAt60: number | null} | null;
}

export interface IntervalAnalysis {
    intervals: HeartInterval[];
    targetSeconds: number;
    aboveSeconds: number;
    /** Quattro blocchi da tre a sei minuti: la forma di un 4×4. */
    isFourByFour: boolean;
}

export const TARGET_LOW = 0.85;
export const TARGET_HIGH = 0.95;
/** Quanto deve scendere il battito fra due salite perché siano due blocchi diversi. */
const VALLEY_BPM = 14;
const MIN_BLOCK_SECONDS = 90;

/** Le valli abbastanza profonde da separare due salite: si tolgono le più piatte, una alla volta. */
function findValleys(values: number[]): number[] {
    const turns: number[] = [];
    let direction = 0;
    for (let i = 1; i < values.length; i++) {
        const change = Math.sign(values[i] - values[i - 1]);
        if (change === 0) continue;
        if (direction !== 0 && change !== direction) turns.push(i - 1);
        direction = change;
    }
    const points = [0, ...turns, values.length - 1];
    const isPeak = (at: number) => (at === 0 || values[points[at - 1]] <= values[points[at]]) && (at === points.length - 1 || values[points[at + 1]] <= values[points[at]]);
    for (;;) {
        let flattest = -1;
        let least = VALLEY_BPM;
        for (let i = 0; i < points.length - 1; i++) {
            const height = Math.abs(values[points[i + 1]] - values[points[i]]);
            if (height < least) {
                least = height;
                flattest = i;
            }
        }
        if (flattest < 0) break;
        // Un tratto troppo piatto sparisce con i suoi due estremi; ai bordi resta il capo della curva.
        if (flattest === 0) points.splice(1, 1);
        else if (flattest === points.length - 2) points.splice(flattest, 1);
        else points.splice(flattest, 2);
        if (points.length <= 2) break;
    }
    return points.filter((_, i) => i > 0 && i < points.length - 1 && !isPeak(i));
}

const analyses = new WeakMap<HeartSeries, Map<number, IntervalAnalysis>>();

/**
 * Riconosce i blocchi intensi dalla forma della curva: ogni salita fra due valli che supera l'82% del massimo.
 * Così due blocchi restano due anche quando nel recupero il battito non scende sotto la soglia.
 */
export function analyzeIntervals(series: HeartSeries, hrMax: number): IntervalAnalysis {
    const known = analyses.get(series)?.get(hrMax);
    if (known) return known;

    const {bpm, step} = series;
    let previous = 0;
    // Nelle pause si tiene l'ultimo valore: una lettura mancante non deve sembrare una valle.
    const curve = smooth(series, 8).map(value => {
        previous = Number.isNaN(value) ? previous : value;
        return previous;
    });
    const first = curve.findIndex(value => value > 0);
    for (let i = 0; i < first; i++) curve[i] = curve[first];

    const edges = curve.length > 2 ? [0, ...findValleys(curve), curve.length - 1] : [];
    const blocks: [number, number][] = [];
    for (let i = 0; i + 1 < edges.length; i++) {
        const [from, to] = [edges[i], edges[i + 1]];
        let top = from;
        for (let k = from; k <= to; k++) if (curve[k] > curve[top]) top = k;
        if (curve[top] < hrMax * 0.82) continue;
        // Il blocco va da metà della salita all'inizio della discesa; mai sotto il 72% del massimo.
        const floor = hrMax * 0.72;
        const rise = Math.max(curve[from] + (curve[top] - curve[from]) * 0.4, floor);
        const fall = Math.max(curve[to] + (curve[top] - curve[to]) * 0.6, floor);
        let start = top;
        while (start > from && curve[start - 1] >= rise) start--;
        let end = to;
        while (end > top && curve[end] < fall) end--;
        if ((end - start + 1) * step >= MIN_BLOCK_SECONDS) blocks.push([start, end]);
    }

    const low = hrMax * TARGET_LOW;
    const high = hrMax * TARGET_HIGH;
    const intervals = blocks.map(([from, to], index): HeartInterval => {
        const values = bpm.slice(from, to + 1).filter(value => value > 0);
        const reached = curve.slice(from, to + 1).findIndex(value => value >= low);
        const next = blocks[index + 1]?.[0] ?? bpm.length;
        const after = curve.slice(to + 1, next);
        const minute = Math.round(60 / step);
        return {
            start: from * step,
            end: (to + 1) * step,
            avg: Math.round(values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1)),
            peak: values.reduce((max, value) => Math.max(max, value), 0),
            toTarget: reached >= 0 ? reached * step : null,
            inTarget: values.filter(value => value >= low && value <= high).length * step,
            above: values.filter(value => value > high).length * step,
            recovery: after.length * step >= 45 ? {
                seconds: after.length * step,
                lowest: Math.round(Math.min(...after)),
                dropAt60: after.length >= minute ? Math.round(curve[to] - curve[to + minute]) : null,
            } : null,
        };
    });
    const proper = intervals.filter(({start, end}) => end - start >= 150 && end - start <= 390);
    const analysis = {
        intervals,
        targetSeconds: intervals.reduce((sum, interval) => sum + interval.inTarget, 0),
        aboveSeconds: intervals.reduce((sum, interval) => sum + interval.above, 0),
        isFourByFour: proper.length === 4 && intervals.length <= 5,
    };
    if (!analyses.has(series)) analyses.set(series, new Map());
    analyses.get(series)!.set(hrMax, analysis);
    return analysis;
}
