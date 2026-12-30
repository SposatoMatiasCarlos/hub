import {note, Studio, type Mode, type Room, type Sound} from "./studio.ts";

export type SoundEvent = "click" | "open" | "close" | "confirm" | "remove" | "startup";
export type SoundTheme = "legno" | "feltro" | "kalimba" | "acqua" | "tasti" | "aria";

export const DEFAULT_THEME: SoundTheme = "legno";

export const SOUND_THEMES: {id: SoundTheme; label: string; note: string}[] = [
    {id: "legno", label: "Legno", note: "Dita su una marimba, calda e asciutta"},
    {id: "feltro", label: "Feltro", note: "Un pianoforte con il panno sulle corde"},
    {id: "kalimba", label: "Kalimba", note: "Lamelle pizzicate con i pollici"},
    {id: "acqua", label: "Acqua", note: "Gocce in una grotta, come le bolle"},
    {id: "tasti", label: "Tasti", note: "Solo tocchi, nessuna nota"},
    {id: "aria", label: "Aria", note: "Soffi e note senza attacco"},
];

export const SOUND_EVENTS: {id: SoundEvent; label: string}[] = [
    {id: "click", label: "Clic"},
    {id: "open", label: "Apertura"},
    {id: "close", label: "Chiusura"},
    {id: "confirm", label: "Conferma"},
    {id: "remove", label: "Eliminazione"},
    {id: "startup", label: "Avvio"},
];

/** Quanto è forte ogni gesto, in decibel: ciò che si sente cento volte al giorno sta più indietro. */
const LOUDNESS: Record<SoundEvent, number> = {click: -24, open: -18, close: -20, confirm: -18, remove: -20, startup: -16};
/** Quante versioni appena diverse: due clic identici di fila suonano finti. */
export const TAKES: Record<SoundEvent, number> = {click: 4, open: 2, close: 2, confirm: 1, remove: 1, startup: 1};

interface Material {
    room: Room;
    /** L'acuto più alto che resta, in Hz. */
    tone: number;
    play: Record<SoundEvent, (studio: Studio) => void>;
    /** Correzione del volume, in decibel: un colpo secchissimo a parità di energia punge di più. */
    trim?: number;
    /** Secondi di spazio da preparare, coda compresa: un po' di più per l'avvio. */
    seconds: number;
}

/*
 * Tutti i temi dicono le stesse cose con le stesse note, in re maggiore: aprire sale di una quinta, chiudere la
 * riscende, confermare aggiunge un gradino, eliminare è un solo tocco grave. Le note cadono su una griglia regolare.
 */
const STEP = 0.075;

const BAR: Mode[] = [[1, 1, 0.55], [3.99, 0.42, 0.12], [9.2, 0.14, 0.035]];
const BLOCK: Mode[] = [[1, 1, 0.05], [2.777, 0.5, 0.026], [5.1, 0.22, 0.014]];
const bar = (studio: Studio, name: string, at: number, gain = 1, pan = 0, long = 1) => {
    studio.strike({at, hz: note(name), modes: BAR.map(([ratio, level, decay]) => [ratio, level, decay * long]), touch: 1.05 * studio.around(0.1), gain, pan, grain: 0.2});
    // Il polpastrello sul legno: si sente appena, ma è ciò che rende la nota toccata e non suonata da una macchina.
    studio.strike({at, hz: 330, modes: BLOCK, touch: 1.6, gain: gain * 0.13, pan, grain: 0.6});
};

/** Una corda: tante armoniche, un filo più larghe del dovuto, le alte spente presto dal panno. */
const STRING: Mode[] = Array.from({length: 9}, (_, i) => {
    const n = i + 1;
    return [n * Math.sqrt(1 + 0.0005 * n * n), n ** -1.35, 1.5 / n ** 0.85] as const;
});
const felt = (studio: Studio, name: string, at: number, gain = 1, pan = 0, long = 0.5) => {
    const hz = note(name);
    // Due corde quasi uguali per nota, come in un pianoforte: è il loro lento battere a renderla viva.
    for (const detune of [0.9996, 1.0005]) {
        studio.strike({at, hz: hz * detune, modes: STRING.map(([ratio, level, decay]) => [ratio, level, decay * long]), touch: 1.9, gain: gain * 0.5, pan, grain: 0.1});
    }
    studio.strike({at, hz: 118, modes: [[1, 1, 0.07], [1.9, 0.6, 0.045], [3.3, 0.35, 0.03]], touch: 4, gain: gain * 0.12, pan, grain: 0.9});
};

const TINE: Mode[] = [[1, 1, 0.75], [2.02, 0.07, 0.3], [6.27, 0.2, 0.07], [11.4, 0.05, 0.025]];
const tine = (studio: Studio, name: string, at: number, gain = 1, pan = 0, long = 1) => {
    studio.strike({at, hz: note(name), modes: TINE.map(([ratio, level, decay]) => [ratio, level, decay * long]), touch: 0.8 * studio.around(0.1), gain, pan, grain: 0.1});
    // La cassa di legno sotto le lamelle.
    studio.strike({at, hz: 172, modes: [[1, 1, 0.09], [2.3, 0.4, 0.05]], touch: 3, gain: gain * 0.1, pan, grain: 0.3});
};

const key = (studio: Studio, at: number, size: number, gain = 1, pan = 0) => {
    // Il tasto che arriva in fondo: plastica spessa, corta, senza una nota riconoscibile.
    studio.strike({at, hz: 340 * size, modes: [[1, 0.6, 0.04], [1.83, 0.8, 0.03], [3.41, 0.9, 0.022], [6.2, 0.7, 0.014], [9.7, 0.4, 0.009]], touch: 0.32, gain, pan, grain: 0.9});
};

const water = (studio: Studio, hz: number, at: number, gain = 1, pan = 0, decay = 0.16) => {
    studio.drop({at, hz: hz * studio.around(0.015), rise: 3.4, decay, gain, pan});
    // La goccia che tocca la superficie, un attimo prima della bolla.
    studio.strike({at: Math.max(0, at - 0.004), hz: hz * 2.3, modes: [[1, 1, 0.014], [1.7, 0.6, 0.009]], touch: 0.6, gain: gain * 0.16, pan, grain: 0.9});
};

const MATERIALS: Record<SoundTheme, Material> = {
    legno: {
        room: {wet: 0.11, decay: 0.5, size: 0.9},
        tone: 8500,
        seconds: 1.3,
        play: {
            click: studio => studio.strike({hz: 415 * studio.around(0.03), modes: BLOCK, touch: 0.8 * studio.around(0.15), grain: 0.5}),
            open: studio => {
                bar(studio, "D4", 0, 0.8, -0.15);
                bar(studio, "A4", STEP, 1, 0.15);
            },
            close: studio => {
                bar(studio, "A4", 0, 0.8, 0.15);
                bar(studio, "D4", STEP, 1, -0.15);
            },
            confirm: studio => {
                bar(studio, "D4", 0, 0.7, -0.2);
                bar(studio, "A4", STEP, 0.8);
                bar(studio, "D5", STEP * 2, 1, 0.2, 1.2);
            },
            remove: studio => bar(studio, "A2", 0, 1, 0, 0.6),
            startup: studio => {
                ["D3", "A3", "D4", "F#4", "A4", "E5"].forEach((name, i) => bar(studio, name, i * STEP * 2, 0.6 + i * 0.07, (i % 2 ? 1 : -1) * 0.3, 1.9));
                studio.swell({at: 0.1, hz: note("D3"), length: 2.6, attack: 0.7, gain: 0.05, warmth: 0.45});
                studio.swell({at: 0.3, hz: note("A3"), length: 2.4, attack: 0.7, gain: 0.04, warmth: 0.4});
            },
        },
    },
    feltro: {
        room: {wet: 0.16, decay: 0.9, size: 1.3},
        tone: 5200,
        seconds: 1.8,
        play: {
            click: studio => felt(studio, "D4", 0, 1, 0, 0.09 * studio.around(0.15)),
            open: studio => {
                felt(studio, "D4", 0, 0.8, -0.2);
                felt(studio, "A4", STEP, 0.9, 0.2);
            },
            close: studio => {
                felt(studio, "A4", 0, 0.7, 0.2, 0.35);
                felt(studio, "D4", STEP, 0.9, -0.2, 0.4);
            },
            confirm: studio => {
                felt(studio, "D4", 0, 0.7, -0.2);
                felt(studio, "A4", STEP, 0.7);
                felt(studio, "F#5", STEP * 2, 0.8, 0.2, 0.7);
            },
            remove: studio => felt(studio, "D3", 0, 1, 0, 0.18),
            startup: studio => {
                felt(studio, "D3", 0, 0.9, -0.3, 1.5);
                felt(studio, "A3", 0.15, 0.6, -0.1, 1.5);
                felt(studio, "F#4", 0.3, 0.6, 0.1, 1.4);
                felt(studio, "C#5", 0.6, 0.6, 0.25, 1.3);
                felt(studio, "E5", 0.9, 0.65, 0.35, 1.3);
            },
        },
    },
    kalimba: {
        room: {wet: 0.14, decay: 0.8, size: 1.1},
        tone: 7500,
        seconds: 1.6,
        play: {
            click: studio => tine(studio, "D5", 0, 1, 0, 0.13 * studio.around(0.15)),
            open: studio => {
                tine(studio, "A4", 0, 0.8, -0.2, 0.7);
                tine(studio, "E5", STEP, 0.9, 0.2);
            },
            close: studio => {
                tine(studio, "E5", 0, 0.7, 0.2, 0.5);
                tine(studio, "A4", STEP, 0.9, -0.2, 0.7);
            },
            confirm: studio => {
                tine(studio, "A4", 0, 0.7, -0.2, 0.7);
                tine(studio, "D5", STEP, 0.8, 0, 0.7);
                tine(studio, "F#5", STEP * 2, 0.9, 0.2);
            },
            remove: studio => tine(studio, "D4", 0, 1, 0, 0.25),
            startup: studio => ["D4", "A4", "D5", "F#5", "E5", "A5"].forEach((name, i) => tine(studio, name, [0, 0.15, 0.3, 0.45, 0.75, 1.05][i], 0.75, (i % 2 ? 1 : -1) * 0.3, 1.6)),
        },
    },
    acqua: {
        room: {wet: 0.2, decay: 1.1, size: 1.7},
        tone: 7000,
        seconds: 1.6,
        play: {
            click: studio => water(studio, 720 * studio.around(0.06), 0, 1, 0, 0.075),
            open: studio => {
                water(studio, 400, 0, 0.8, -0.25);
                water(studio, 600, STEP, 1, 0.25, 0.2);
            },
            close: studio => {
                water(studio, 600, 0, 0.7, 0.25, 0.12);
                water(studio, 400, STEP, 1, -0.25);
            },
            confirm: studio => {
                water(studio, 400, 0, 0.7, -0.3, 0.12);
                water(studio, 600, STEP, 0.8, 0, 0.14);
                water(studio, 800, STEP * 2, 1, 0.3, 0.24);
            },
            remove: studio => studio.drop({hz: 330, rise: -2.6, decay: 0.2}),
            startup: studio => {
                studio.breath({length: 2.4, from: 260, to: 700, width: 1.6, gain: 0.05, peak: 0.5});
                [400, 600, 450, 675, 800, 600, 900].forEach((hz, i) => water(studio, hz, 0.15 + [0, 1, 3, 4, 6, 7, 10][i] * STEP * 1.6, 0.5 + 0.07 * i, Math.sin(i * 2.1) * 0.6, 0.2 + i * 0.015));
            },
        },
    },
    tasti: {
        room: {wet: 0.05, decay: 0.22, size: 0.6},
        tone: 9000,
        trim: -6,
        seconds: 0.5,
        play: {
            click: studio => key(studio, 0, studio.around(0.05)),
            open: studio => {
                key(studio, 0, 0.92, 0.7, -0.15);
                key(studio, STEP, 1.25, 1, 0.15);
            },
            close: studio => {
                key(studio, 0, 1.25, 0.7, 0.15);
                key(studio, STEP, 0.86, 1, -0.15);
            },
            confirm: studio => [1, 1.15, 1.4].forEach((size, i) => key(studio, i * STEP, size, 0.6 + i * 0.2, (i - 1) * 0.2)),
            remove: studio => {
                key(studio, 0, 0.62);
                studio.strike({at: 0.004, hz: 105, modes: [[1, 1, 0.09]], touch: 5, gain: 0.9});
            },
            // Una manopola che scatta sul ritmo, poi l'interruttore.
            startup: studio => {
                [0, 1, 2, 3, 4, 6].forEach(i => key(studio, i * STEP, 1.1 + i * 0.05, 0.35 + i * 0.05, -0.4 + i * 0.13));
                key(studio, STEP * 8, 0.7, 1.1);
                studio.strike({at: STEP * 8 + 0.004, hz: 98, modes: [[1, 1, 0.16]], touch: 6, gain: 0.9});
            },
        },
    },
    aria: {
        room: {wet: 0.24, decay: 1.4, size: 1.9},
        tone: 5500,
        seconds: 2,
        play: {
            click: studio => {
                studio.swell({hz: note("A4") * studio.around(0.004), length: 0.09, attack: 0.012, gain: 1, warmth: 0.18});
                studio.breath({length: 0.06, from: 1300, to: 900, gain: 0.5, peak: 0.2});
            },
            open: studio => {
                studio.swell({hz: note("D4"), length: 0.5, attack: 0.05, gain: 0.7, warmth: 0.25});
                studio.swell({at: STEP, hz: note("A4"), length: 0.6, attack: 0.07, gain: 0.7, warmth: 0.22});
                studio.breath({length: 0.42, from: 420, to: 1500, gain: 0.55, peak: 0.45});
            },
            close: studio => {
                studio.swell({hz: note("A4"), length: 0.36, attack: 0.04, gain: 0.6, warmth: 0.2});
                studio.swell({at: STEP, hz: note("D4"), length: 0.46, attack: 0.06, gain: 0.8, warmth: 0.25});
                studio.breath({length: 0.36, from: 1300, to: 380, gain: 0.5, peak: 0.25});
            },
            confirm: studio => {
                ["D4", "A4", "F#5"].forEach((name, i) => studio.swell({at: i * STEP, hz: note(name), length: 0.6, attack: 0.045, gain: 0.7 - i * 0.1, warmth: 0.22}));
                studio.breath({length: 0.3, from: 900, to: 1600, gain: 0.25, peak: 0.3});
            },
            remove: studio => {
                studio.swell({hz: note("D4"), length: 0.32, attack: 0.02, gain: 0.9, warmth: 0.25, glide: 0.6});
                studio.breath({length: 0.28, from: 800, to: 240, gain: 0.45, peak: 0.15});
            },
            startup: studio => {
                ["D3", "A3", "F#4", "C#5", "E5"].forEach((name, i) => studio.swell({at: i * 0.15, hz: note(name), length: 2.7 - i * 0.15, attack: 0.8, gain: 0.5 - i * 0.06, warmth: 0.32}));
                studio.breath({length: 2.4, from: 300, to: 1400, width: 1.5, gain: 0.3, peak: 0.45});
            },
        },
    },
};

/** I temi di prima, rifatti da zero il 25/12/2026: chi ne aveva scelto uno passa a quello che gli somiglia. */
const REPLACED_THEMES: Record<string, SoundTheme> = {bolla: "acqua", terminale: "tasti", cristallo: "kalimba"};

export function themeOf(saved: string | undefined): SoundTheme {
    if (saved === undefined) return DEFAULT_THEME;
    return Object.hasOwn(MATERIALS, saved) ? saved as SoundTheme : REPLACED_THEMES[saved] ?? DEFAULT_THEME;
}

export function record(theme: SoundTheme, event: SoundEvent, take: number): Sound {
    const {room, tone, trim = 0, seconds, play} = MATERIALS[theme];
    const studio = new Studio(event === "startup" ? seconds + 2.6 : seconds, take * 31 + event.length * 7 + 5);
    play[event](studio);
    // Un clic è un gesto, non una nota: la stanza si deve appena intuire.
    return studio.finish(event === "click" ? {...room, wet: room.wet * 0.45, decay: room.decay * 0.6} : room, tone, LOUDNESS[event] + trim);
}
