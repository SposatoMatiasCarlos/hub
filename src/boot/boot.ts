import type {Look} from "../three/look.ts";

/*
 * L'avvio vive fuori da React: il logo è scritto in index.html e compare subito, qui il suo sole
 * sorge man mano che il caricamento avanza davvero e, alla fine, la finestra si apre sulla stanza.
 */

const MIN_MS = 1150;
/** Un video lentissimo non deve tenere fermo l'hub: oltre questo tempo si entra comunque. */
const MAX_MS = 5000;
/** Il sole deve finire di sorgere prima che la finestra si apra. */
const FULL_MS = 320;
const OPEN_MS = 900;
/** Quanto diventa larga la finestra, rispetto al lato lungo dello schermo: gli angoli tondi devono restare fuori. */
const REACH = 1.3;
const ROOM_KEY = "hub-boot";

const element = document.getElementById("boot");
let level = 0;
let leaving = false;
let opened: () => void = () => undefined;

/** Si avvera quando il logo comincia ad aprirsi: è il momento in cui le bolle possono comparire. */
export const bootOpened = new Promise<void>(resolve => { opened = resolve; });

/** Porta il sole fino a un punto, da 0 a 1; non torna mai indietro. */
export function raiseSun(to: number, seconds = 0.5): void {
    if (!element || leaving || to <= level) return;
    level = to;
    element.style.setProperty("--level", String(to));
    element.style.setProperty("--pace", `${seconds}s`);
}

function open(): void {
    opened();
    if (!element) return;
    const frame = element.querySelector<HTMLElement>(".boot__window");
    if (frame) element.style.setProperty("--grow", String(Math.max(window.innerWidth, window.innerHeight) * REACH / frame.offsetWidth));
    element.classList.add("boot--open");
    window.setTimeout(() => element.remove(), OPEN_MS);
}

/** La stanza è pronta: il sole finisce di sorgere e la finestra si apre. */
export function finishBoot(): void {
    if (leaving) return;
    raiseSun(1, FULL_MS / 1000);
    leaving = true;
    window.clearTimeout(latest);
    window.setTimeout(open, element ? Math.max(FULL_MS, MIN_MS - performance.now()) : 0);
}

const latest = window.setTimeout(finishBoot, Math.max(0, MAX_MS - performance.now()));

/** L'avvio successivo parte già con i colori della sala in cui si sta per entrare: li legge index.html. */
export function rememberRoom({horizon, deep}: Look): void {
    const blend = (from: readonly number[], share: number) =>
        `rgb(${from.map((value, i) => Math.round((value + (horizon[i] - value) * share) * 255)).join(" ")})`;
    const dark = deep > 0.5;
    const room = dark
        ? {"--boot-top": blend([0.015, 0.025, 0.06], 0.14), "--boot-bottom": blend([0.06, 0.095, 0.19], 0.3), "--boot-shade": "0.55", "--boot-ink": "rgba(226, 236, 255, 0.72)"}
        : {"--boot-top": blend([1, 1, 1], 0.78), "--boot-bottom": blend([1, 1, 1], 0.2), "--boot-shade": "0.24", "--boot-ink": "rgba(21, 26, 35, 0.62)"};
    try {
        window.localStorage.setItem(ROOM_KEY, JSON.stringify(room));
    } catch {
        // Memoria del browser piena o disattivata: l'avvio userà i colori di partenza.
    }
}
