import type {Recording, Request} from "./audio/recorder.ts";
import {RATE} from "./audio/studio.ts";
import {themeOf, type SoundEvent, type SoundTheme} from "./audio/themes.ts";
import type {Settings} from "./model/model.ts";

/** Oltre questo ritardo un suono non accompagna più il gesto: meglio il silenzio. L'avvio non ha un gesto, può aspettare. */
const LATE_MS = 400;
const LATE_STARTUP_MS = 2500;
/** Due richieste così vicine sono lo stesso gesto. */
const ECHO_MS = 45;

let settings: Settings["audio"] = {enabled: true, volume: 0.6};
let context: AudioContext | null = null;
const shelf = new Map<SoundTheme, Map<SoundEvent, AudioBuffer[]>>();
let awaited: {theme: SoundTheme; event: SoundEvent; until: number} | null = null;
let last: {event: SoundEvent; at: number; take: number} | null = null;

/** Fa preparare tutti i suoni di un tema, una volta sola. In memoria restano solo quello scelto e quello che stai provando. */
function prepare(theme: SoundTheme, first: SoundEvent): void {
    if (shelf.has(theme)) return;
    for (const other of shelf.keys()) {
        if (other !== themeOf(settings.theme)) shelf.delete(other);
    }
    const events = new Map<SoundEvent, AudioBuffer[]>();
    shelf.set(theme, events);
    const recorder = new Worker(new URL("./audio/recorder.ts", import.meta.url), {type: "module"});
    recorder.onmessage = ({data: {event, left, right}}: MessageEvent<Recording>) => {
        const buffer = new AudioBuffer({length: left.length, numberOfChannels: 2, sampleRate: RATE});
        buffer.copyToChannel(left, 0);
        buffer.copyToChannel(right, 1);
        const takes = events.get(event) ?? [];
        takes.push(buffer);
        events.set(event, takes);
        if (awaited?.theme !== theme || awaited.event !== event) return;
        const onTime = performance.now() < awaited.until;
        awaited = null;
        if (onTime) play(event, takes);
    };
    recorder.onerror = error => {
        console.error("Suoni non preparati:", error.message);
        shelf.delete(theme);
    };
    recorder.postMessage({theme, first} satisfies Request);
}

function play(event: SoundEvent, takes: AudioBuffer[]): void {
    context ??= new AudioContext({latencyHint: "interactive"});
    if (context.state === "suspended") void context.resume();
    // Mai la stessa versione due volte di fila.
    const take = takes.length === 1 ? 0 : ((last?.take ?? 0) + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
    last = {event, at: performance.now(), take};
    const source = context.createBufferSource();
    const volume = context.createGain();
    source.buffer = takes[take];
    // L'orecchio sente in proporzione: con il quadrato, metà cursore suona davvero la metà.
    volume.gain.value = settings.volume ** 2;
    source.connect(volume).connect(context.destination);
    source.start();
}

export function configureAudio(audio: Settings["audio"]): void {
    settings = audio;
    if (audio.enabled) prepare(themeOf(audio.theme), "startup");
}

export function playSound(event: SoundEvent, theme: SoundTheme = themeOf(settings.theme)): void {
    if (!settings.enabled || settings.volume <= 0) return;
    const now = performance.now();
    if (last?.event === event && now - last.at < ECHO_MS) return;
    const takes = shelf.get(theme)?.get(event);
    if (takes) {
        play(event, takes);
        return;
    }
    awaited = {theme, event, until: now + (event === "startup" ? LATE_STARTUP_MS : LATE_MS)};
    prepare(theme, event);
}

/** Il browser tiene muta la pagina finché non la tocchi: meglio saltare l'avvio che suonarlo in ritardo. */
export function playStartup(): void {
    if (!settings.enabled || settings.startup === false || settings.volume <= 0) return;
    context ??= new AudioContext({latencyHint: "interactive"});
    if (context.state === "running") {
        playSound("startup");
        return;
    }
    const waiting = context.resume();
    void Promise.race([waiting.then(() => true), new Promise<boolean>(resolve => window.setTimeout(() => resolve(false), 200))]).then(running => {
        if (running) playSound("startup");
    });
}
