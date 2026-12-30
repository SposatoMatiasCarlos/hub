/*
 * Il piccolo studio in cui nascono i suoni dell'hub. Nessun campione registrato: si calcola come vibra un oggetto
 * quando lo si tocca (una barretta di legno, una corda smorzata, una bolla d'aria nell'acqua) e lo si mette in una
 * stanza. Sono conti puri su numeri, senza niente del browser: ogni suono si prepara una volta e poi si riproduce.
 */

export const RATE = 48000;
/** Ogni quanti campioni si aggiorna ciò che cambia lentamente. */
const BLOCK = 48;

/** Un modo di vibrare: rapporto con la nota, forza, e secondi per spegnersi del tutto. */
export type Mode = readonly [ratio: number, gain: number, decay: number];

export interface Room {
    /** Quanta stanza si sente, da 0 a 1. */
    wet: number;
    /** Secondi di coda. */
    decay: number;
    /** Grandezza: 1 è una stanza da letto. */
    size: number;
}

export interface Sound {
    left: Float32Array;
    right: Float32Array;
}

/** Numeri a caso ma sempre gli stessi per lo stesso seme: un suono non cambia da un avvio all'altro. */
export function dice(seed: number): () => number {
    let state = seed * 0x9e3779b1 >>> 0;
    return () => {
        state = state + 0x6d2b79f5 >>> 0;
        let t = Math.imul(state ^ state >>> 15, 1 | state);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

const samples = (seconds: number) => Math.max(1, Math.round(seconds * RATE));

export class Studio {
    private readonly left: Float32Array;
    private readonly right: Float32Array;
    private readonly random: () => number;

    constructor(seconds: number, seed: number) {
        this.left = new Float32Array(samples(seconds));
        this.right = new Float32Array(samples(seconds));
        this.random = dice(seed);
    }

    /** Uno scarto a caso attorno a 1: nessuno tocca due volte allo stesso modo. */
    around(amount: number): number {
        return 1 + (this.random() * 2 - 1) * amount;
    }

    /**
     * Un colpo su un oggetto che risuona. `touch` è quanto dura il contatto, in millisecondi: corto è un'unghia, lungo
     * è un dito o un feltro. È lui a decidere quanto il suono è chiaro, come succede davvero.
     */
    strike({at = 0, hz, modes, touch, gain = 1, pan = 0, grain = 0}: {at?: number; hz: number; modes: readonly Mode[]; touch: number; gain?: number; pan?: number; grain?: number}): void {
        const start = samples(at);
        const contact = samples(touch / 1000);
        const force = new Float32Array(contact);
        let sum = 0;
        for (let i = 0; i < contact; i++) {
            const push = Math.sin(Math.PI * (i + 0.5) / contact) ** 2;
            sum += push;
            force[i] = push * (1 + grain * (this.random() * 2 - 1));
        }
        const toLeft = Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2;
        const toRight = Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
        for (const [ratio, level, decay] of modes) {
            const frequency = hz * ratio;
            if (frequency > RATE * 0.42) continue;
            const angle = 2 * Math.PI * frequency / RATE;
            const damping = Math.exp(-6.9078 / (decay * RATE));
            const a = 2 * damping * Math.cos(angle);
            const b = damping * damping;
            const push = Math.sin(angle) * level * gain / sum;
            let y1 = 0;
            let y2 = 0;
            const end = Math.min(this.left.length, start + contact + samples(decay * 1.1));
            for (let i = start; i < end; i++) {
                const step = i - start;
                const y = a * y1 - b * y2 + (step < contact ? force[step] * push : 0);
                y2 = y1;
                y1 = y;
                this.left[i] += y * toLeft;
                this.right[i] += y * toRight;
            }
        }
    }

    /** Una bolla d'aria nell'acqua: mentre si richiude la sua nota sale. È questo, e nient'altro, a suonare bagnato. */
    drop({at = 0, hz, rise, decay, gain = 1, pan = 0}: {at?: number; hz: number; rise: number; decay: number; gain?: number; pan?: number}): void {
        const start = samples(at);
        const end = Math.min(this.left.length, start + samples(decay * 1.2));
        const attack = samples(0.0022);
        const toLeft = Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2;
        const toRight = Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
        let phase = 0;
        for (let i = start; i < end; i++) {
            const step = i - start;
            const t = step / RATE;
            phase += 2 * Math.PI * hz * Math.max(0.2, 1 + rise * t) / RATE;
            const onset = step < attack ? Math.sin(Math.PI / 2 * step / attack) ** 2 : 1;
            const y = Math.sin(phase) * onset * Math.exp(-6.9078 * t / decay) * gain;
            this.left[i] += y * toLeft;
            this.right[i] += y * toRight;
        }
    }

    /** Un soffio: aria che passa, da una altezza all'altra. Diverso nei due orecchi, quindi largo. */
    breath({at = 0, length, from, to, width = 1.2, gain = 1, peak = 0.4}: {at?: number; length: number; from: number; to: number; width?: number; gain?: number; peak?: number}): void {
        const start = samples(at);
        const count = Math.min(samples(length), this.left.length - start);
        for (const channel of [this.left, this.right]) {
            let low = 0;
            let band = 0;
            let g = 0;
            for (let i = 0; i < count; i++) {
                const t = i / count;
                if (i % BLOCK === 0) g = Math.tan(Math.PI * from * (to / from) ** t / RATE);
                const input = this.random() * 2 - 1;
                const high = (input - (width + g) * band - low) / (1 + g * (g + width));
                const nextBand = g * high + band;
                band = g * high + nextBand;
                const nextLow = g * nextBand + low;
                low = g * nextBand + nextLow;
                const shape = t < peak ? Math.sin(Math.PI / 2 * t / peak) ** 2 : Math.cos(Math.PI / 2 * (t - peak) / (1 - peak)) ** 2;
                channel[start + i] += nextBand * width * shape * gain;
            }
        }
    }

    /** Una nota tenuta che sale e scende senza attacco: poche armoniche, appena scordate fra i due orecchi. */
    swell({at = 0, hz, length, attack, gain = 1, warmth = 0.3, glide = 1}: {at?: number; hz: number; length: number; attack: number; gain?: number; warmth?: number; glide?: number}): void {
        const start = samples(at);
        const count = Math.min(samples(length), this.left.length - start);
        const rise = attack / length;
        for (const [channel, detune] of [[this.left, 0.9985], [this.right, 1.0015]] as const) {
            for (let harmonic = 1; harmonic <= 6; harmonic++) {
                const level = gain * warmth ** (harmonic - 1);
                if (level < 0.002 || hz * harmonic > 9000) break;
                const shapeAt = (t: number) => t < rise
                    ? Math.sin(Math.PI / 2 * t / rise) ** 2
                    // Le armoniche alte si spengono prima: la coda si scurisce, come in ogni cosa vera.
                    : Math.max(Math.cos(Math.PI / 2 * (t - rise) / (1 - rise)), 0) ** (2 + harmonic * 0.8);
                let phase = this.random() * Math.PI * 2;
                let shape = 0;
                // Forza e altezza cambiano piano: basta ricalcolarle ogni tanto e unire i punti.
                for (let block = 0; block < count; block += BLOCK) {
                    const size = Math.min(BLOCK, count - block);
                    const slope = (shapeAt(Math.min((block + size) / count, 1)) - shape) / size;
                    const turn = 2 * Math.PI * hz * detune * harmonic * glide ** Math.min(1, block / count * 1.6) / RATE;
                    for (let i = 0; i < size; i++) {
                        phase += turn;
                        shape += slope;
                        channel[start + block + i] += Math.sin(phase) * shape * level;
                    }
                }
            }
        }
    }

    /**
     * Chiude il suono: la stanza, un taglio agli estremi (`tone` è l'acuto più alto che resta) e il volume. Il volume è
     * quello percepito, misurato sul decimo di secondo più forte: così cambiando tema nessun suono salta fuori.
     */
    finish(room: Room, tone: number, loudness: number): Sound {
        const {left, right} = this;
        this.reverb(room);
        for (const channel of [left, right]) {
            softTop(channel, tone);
            cutLow(channel, 70);
        }
        const level = 10 ** (loudness / 20) / Math.max(loudest(left, right), 1e-6);
        let peak = 0;
        for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        const gain = Math.min(level, 0.92 / Math.max(peak, 1e-6));

        // Si butta la coda che non si sente più, e quel che resta sfuma invece di fermarsi.
        let last = left.length - 1;
        const silence = 0.0002 / gain;
        while (last > 0 && Math.abs(left[last]) < silence && Math.abs(right[last]) < silence) last--;
        const length = Math.min(left.length, last + samples(0.02));
        const fade = Math.min(length, samples(0.03));
        const sound = {left: left.slice(0, length), right: right.slice(0, length)};
        for (let i = 0; i < length; i++) {
            const end = length - i < fade ? (length - i) / fade : 1;
            sound.left[i] *= gain * end;
            sound.right[i] *= gain * end;
        }
        return sound;
    }

    /** Otto ritardi che si rimandano il suono fra loro, ogni volta un po' più scuro e più piano. */
    private reverb({wet, decay, size}: Room): void {
        if (wet <= 0) return;
        const {left, right} = this;
        const lengths = [11.3, 13.7, 17.1, 19.9, 23.3, 27.7, 31.1, 36.7].map(ms => samples(ms * size / 1000));
        const lines = lengths.map(length => new Float32Array(length));
        const feedback = lengths.map(length => 10 ** (-3 * length / RATE / decay));
        const dark = new Float32Array(8);
        const out = new Float32Array(8);
        const at = new Int32Array(8);
        const wait = samples(0.006 * size);
        const early = {left: left.slice(), right: right.slice()};
        for (let i = 0; i < left.length; i++) {
            let sum = 0;
            for (let k = 0; k < 8; k++) {
                dark[k] += (lines[k][at[k]] - dark[k]) * 0.42;
                out[k] = dark[k] * feedback[k];
                sum += out[k];
            }
            const inLeft = i >= wait ? early.left[i - wait] : 0;
            const inRight = i >= wait ? early.right[i - wait] : 0;
            for (let k = 0; k < 8; k++) {
                lines[k][at[k]] = out[k] - sum * 0.25 + (k % 2 === 0 ? inLeft : inRight);
                at[k] = (at[k] + 1) % lengths[k];
            }
            left[i] += (out[0] - out[2] + out[4] - out[6]) * wet;
            right[i] += (out[1] - out[3] + out[5] - out[7]) * wet;
        }
    }
}

/** Passa-basso dolce, due poli: toglie il sibilo senza ovattare. */
function softTop(channel: Float32Array, hz: number): void {
    const amount = 1 - Math.exp(-2 * Math.PI * hz / RATE);
    let a = 0;
    let b = 0;
    for (let i = 0; i < channel.length; i++) {
        a += (channel[i] - a) * amount;
        b += (a - b) * amount;
        channel[i] = b;
    }
}

function cutLow(channel: Float32Array, hz: number): void {
    const amount = 1 - Math.exp(-2 * Math.PI * hz / RATE);
    let low = 0;
    for (let i = 0; i < channel.length; i++) {
        low += (channel[i] - low) * amount;
        channel[i] -= low;
    }
}

/** La finestra di un decimo di secondo più forte. I bassi contano meno, come per l'orecchio e per le casse di un portatile. */
function loudest(left: Float32Array, right: Float32Array): number {
    const window = samples(0.1);
    const ear = [left.slice(), right.slice()];
    ear.forEach(channel => cutLow(channel, 320));
    let sum = 0;
    let best = 0;
    for (let i = 0; i < left.length; i++) {
        sum += ear[0][i] ** 2 + ear[1][i] ** 2;
        if (i >= window) sum -= ear[0][i - window] ** 2 + ear[1][i - window] ** 2;
        best = Math.max(best, sum);
    }
    return Math.sqrt(best / 2 / window);
}

/** Da "D4" ai suoi Hz. */
export function note(name: string): number {
    const [, letter, sharp, octave] = /^([A-G])(#?)(\d)$/.exec(name)!;
    const step = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11}[letter]! + (sharp ? 1 : 0);
    return 440 * 2 ** ((step - 9) / 12 + Number(octave) - 4);
}

