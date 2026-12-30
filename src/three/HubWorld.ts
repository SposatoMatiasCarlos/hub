import * as THREE from "three";
import {rememberRoom} from "../boot/boot.ts";
import {HOME_PAGE, type BubbleStyle, type IconStyle, type Page, type Section} from "../model/model.ts";
import {Backdrop, type BackdropSpec, type ViewSample} from "./backdrop.ts";
import {Bubble, FloorShadows, Particles} from "./bubble.ts";
import {BubbleCluster} from "./cluster.ts";
import {Room} from "./room.ts";
import {copyScene, disposeSceneCopy} from "./sceneCopy.ts";
import {themeColor} from "./theme.ts";

const FOV = 50;
const HUB_Y = 11.4;
const CAMERA_Y = 3.1;
const CAMERA_Z = 28;
/** Quanto la camera segue il mouse e quanto ondeggia da sola: lo sfondo deve coprire anche le posizioni estreme. */
const CAMERA_SWAY = {pointerX: 2.4, driftX: 0.45, pointerY: 0.7, driftY: 0.12, intro: 3};
const MAX_AUTO_SPIN = 0.55;
/** Rigidità della molla che apre e chiude: più alta, più svelta. */
const OPEN_SPRING = 12;
const CLOSE_SPRING = 14;
/** Dopo questo tempo la finestra che si chiude è già invisibile e si può togliere. */
export const CLOSE_SECONDS = 0.42;
/** Di quanto arretrano le bolle dietro una finestra aperta: lo stesso valore del grappolo. */
const RECEDE_Z = 16;
const MAX_BUBBLES = 16;
/** Sotto questa risoluzione la grafica si sgranerebbe: meglio qualche fotogramma in meno. */
const MIN_RATIO = 0.85;

function smoother(t: number): number {
    return t * t * t * (t * (t * 6 - 15) + 10);
}

function ramp(from: number, to: number, value: number): number {
    return THREE.MathUtils.clamp((value - from) / (to - from), 0, 1);
}

/**
 * La stanza. La camera resta bassa e quasi ferma: a muoversi sono le bolle. Aprire una sezione
 * gonfia la bolla, che si scioglie mentre dal suo stesso punto si allarga la finestra.
 *
 * Tutto si disegna su una tela opaca, senza strati del browser sotto o sopra: è ciò che la rende veloce.
 */
export class HubWorld {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly world = new THREE.Scene();
    private readonly front = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 3000);
    private readonly observer: ResizeObserver;
    private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    private readonly room = new Room(themeColor);
    private readonly backdrop: Backdrop;
    private readonly bubbles = new Map<string, Bubble>();
    private readonly drawList: Bubble[] = [];
    private readonly anchors = new Map<string, {element: HTMLElement; x: number; y: number; size: number; z: number}>();
    private readonly cluster = new BubbleCluster();
    private readonly particles = new Particles();
    private readonly shadows = new FloorShadows(MAX_BUBBLES + 2);

    private sections: Section[] = [];
    private page: Page = HOME_PAGE;
    private iconStyle: IconStyle = "color";
    private bubbleStyle: BubbleStyle = "icona";
    /** La scena è buia: i nomi scritti direttamente sopra diventano chiari. */
    private dark = false;
    private accent = "#45bdf0";
    private readonly pointer = new THREE.Vector2();
    private readonly smoothPointer = new THREE.Vector2();
    private width = 1;
    private height = 1;
    private time = 0;
    private lastFrame = performance.now();
    private frame = 0;
    private tick = 0;
    private paused = false;
    private started = false;
    private intro = 0;
    private readonly scratch = new THREE.Vector3();
    private readonly place = new THREE.Vector3();
    private readonly lookAt = new THREE.Vector3(0, HUB_Y, 0);

    private dragging = false;
    private lastGesture = {x: 0, y: 0, at: 0};
    private hovering = false;
    private editing = false;
    private lastPointerAt = performance.now();

    // Apertura della finestra: un unico valore da 0 a 1 che segue una molla senza rimbalzi.
    // Bolla e finestra leggono lo stesso numero, e si può invertire a metà senza strappi.
    private open = 0;
    private openSpeed = 0;
    private focusId: string | null = null;
    /** Dove sta sullo schermo la bolla da cui nasce la finestra. */
    private origin = {x: 0, y: 0, size: 0};
    private windowElement: HTMLElement | null = null;
    /** Si misura una volta sola: leggerla a ogni fotogramma forzerebbe il layout proprio mentre la pagina si monta. */
    private windowSize: {width: number; height: number} | null = null;
    private windowState = "";

    // Qualità adattiva: se i fotogrammi costano troppo a lungo si riduce un poco la risoluzione.
    private readonly adaptive = !new URLSearchParams(window.location.search).has("fixedq");
    private readonly maxRatio = Math.min(window.devicePixelRatio, 1.75);
    private ratio = this.maxRatio;
    private frameTotal = 0;
    private frameCount = 0;
    private slowWindows = 0;
    private calmWindows = 0;

    private readonly onPointerMove = (event: PointerEvent) => {
        this.pointer.set(event.clientX / this.width * 2 - 1, event.clientY / this.height * 2 - 1);
        if (this.open > 0.01 || !this.started) return;
        const now = performance.now();
        const point = this.toPlane(event.clientX, event.clientY);
        this.cluster.setPointer(point.x, point.y, (now - this.lastPointerAt) / 1000);
        this.lastPointerAt = now;
    };

    private readonly onVisibility = () => this.backdrop.setPaused(document.hidden || this.paused);

    /** Promette il primo fotogramma dello sfondo: il caricamento iniziale aspetta questo. */
    readonly ready: Promise<void>;
    private markReady: () => void = () => undefined;

    constructor(private readonly host: HTMLElement) {
        this.ready = new Promise(resolve => { this.markReady = resolve; });

        this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: false, powerPreference: "high-performance", stencil: false});
        this.renderer.setPixelRatio(this.ratio);
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        this.renderer.autoClear = false;
        this.renderer.setClearColor(0x071a33, 1);
        host.appendChild(this.renderer.domElement);

        this.backdrop = new Backdrop(() => this.markReady(), look => {
            this.room.setLook(look);
            rememberRoom(look);
            this.dark = look.deep > 0.5;
            this.paintFaces();
        });
        this.world.add(this.backdrop.group, this.room.group, this.shadows.mesh);
        this.front.add(this.particles.points);

        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(host);
        this.resize();

        window.addEventListener("pointermove", this.onPointerMove, {passive: true});
        document.addEventListener("visibilitychange", this.onVisibility);
        this.frame = requestAnimationFrame(this.loop);
    }

    /** Allinea le bolle all'elenco delle sezioni; nuove e rimosse entrano ed escono animate. */
    setSections(sections: Section[]): void {
        this.sections = sections;
        const visible = new Set(sections.map(section => section.id));

        this.bubbles.forEach((bubble, id) => {
            if (!visible.has(id)) bubble.leaving = true;
        });
        sections.forEach((section, i) => {
            let bubble = this.bubbles.get(section.id);
            if (bubble?.leaving) {
                this.front.remove(bubble.group);
                bubble.dispose();
                bubble = undefined;
            }
            if (!bubble) {
                const spawnAt = this.started ? this.time : Number.POSITIVE_INFINITY;
                bubble = new Bubble(2, i * 0.37 + 0.1, spawnAt);
                this.bubbles.set(section.id, bubble);
                this.front.add(bubble.group);
            }
        });
        this.paintFaces();
        this.layout();
    }

    private paintFaces(): void {
        for (const section of this.sections) {
            this.bubbles.get(section.id)?.setFace({
                icon: section.icon,
                label: section.label,
                style: this.bubbleStyle,
                tint: this.iconStyle === "theme" ? this.accent : null,
                dark: this.dark,
            });
        }
    }

    private layout(): void {
        this.cluster.setOrder(this.sections.map(section => section.id), this.width / this.height);
        const distance = this.distance();
        this.cluster.openLift = (HUB_Y - CAMERA_Y) * RECEDE_Z / distance;
        // La camera guarda in alto: il piano delle bolle si inclina quanto basta per esserle di fronte.
        this.cluster.tilt = -Math.atan2(HUB_Y - CAMERA_Y, distance);
        this.backdrop.setView(this.viewSamples(distance));
    }

    /** I raggi ai bordi e dentro lo schermo per ogni posizione estrema della camera: dicono quanto panorama serve. */
    private viewSamples(distance: number): ViewSample[] {
        const probe = new THREE.PerspectiveCamera(FOV, this.width / this.height, 0.5, 3000);
        const sideways = CAMERA_SWAY.pointerX + CAMERA_SWAY.driftX;
        const upDown = CAMERA_SWAY.pointerY + CAMERA_SWAY.driftY;
        const samples: ViewSample[] = [];
        for (const x of [-sideways, 0, sideways]) {
            for (const y of [CAMERA_Y - upDown, CAMERA_Y + upDown]) {
                for (const z of [distance, distance + CAMERA_SWAY.intro]) {
                    probe.position.set(x, y, z);
                    probe.lookAt(this.lookAt);
                    probe.updateMatrixWorld();
                    for (let i = 0; i <= 8; i++) {
                        for (let j = 0; j <= 8; j++) {
                            const point = new THREE.Vector3(i / 4 - 1, j / 4 - 1, 0.5).unproject(probe);
                            samples.push({origin: probe.position.clone(), direction: point.sub(probe.position).normalize()});
                        }
                    }
                }
            }
        }
        return samples;
    }

    /** Fine del caricamento iniziale: le bolle compaiono una dopo l'altra. */
    reveal(): void {
        if (this.started) return;
        this.started = true;
        [...this.bubbles.values()].forEach((bubble, i) => {
            bubble.spawnAt = this.time + 0.02 + i * 0.045;
        });
    }

    private distance(): number {
        const aspect = this.width / this.height;
        const halfHorizontal = Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * aspect);
        const needed = (this.cluster.extentX + 1.6) / Math.tan(halfHorizontal);
        // Mai oltre la vetrata: la camera deve restare dentro la stanza.
        return THREE.MathUtils.clamp(needed, CAMERA_Z, 42);
    }

    goTo(page: Page): void {
        if (page === this.page) return;
        if (page !== HOME_PAGE) {
            const bubble = this.bubbles.get(page);
            this.focusId = bubble ? page : null;
            this.origin = bubble
                ? this.screenOf(bubble)
                : {x: this.width / 2, y: this.height / 2, size: this.width * 0.6};
        }
        this.page = page;
        if (this.reducedMotion) {
            this.open = page === HOME_PAGE ? 0 : 1;
            this.openSpeed = 0;
        }
    }

    private screenOf(bubble: Bubble): {x: number; y: number; size: number} {
        const perspective = this.height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
        const distance = this.scratch.copy(bubble.group.position).distanceTo(this.camera.position);
        const radius = bubble.currentRadius / distance * perspective;
        this.scratch.copy(bubble.group.position).project(this.camera);
        return {x: (this.scratch.x + 1) / 2 * this.width, y: (1 - this.scratch.y) / 2 * this.height, size: radius * 2};
    }

    setWindow(element: HTMLElement | null): void {
        this.windowElement = element;
        this.windowSize = null;
        this.windowState = "";
    }

    setAnchor(id: string, element: HTMLElement | null): void {
        if (element) this.anchors.set(id, {element, x: NaN, y: NaN, size: NaN, z: NaN});
        else this.anchors.delete(id);
    }

    setHover(id: string | null): void {
        this.hovering = id !== null;
        this.bubbles.forEach((bubble, key) => {
            bubble.hoverTarget = key === id ? 1 : 0;
        });
    }

    /** Il colore del tema arriva a bolle, icone e pavimento. */
    setTheme(color: string): void {
        themeColor.set(color);
        this.accent = color;
        if (this.iconStyle === "theme") this.paintFaces();
    }

    setIconStyle(style: IconStyle): void {
        this.iconStyle = style;
        this.paintFaces();
    }

    setBubbleStyle(style: BubbleStyle): void {
        this.bubbleStyle = style;
        this.paintFaces();
    }

    /** Da 0 (ferme) a 1: la velocità con cui le bolle girano da sole. */
    setAutoRotation(amount: number): void {
        this.cluster.autoSpeed = this.reducedMotion ? 0 : amount * MAX_AUTO_SPIN;
    }

    setEditing(editing: boolean): void {
        this.editing = editing;
        this.cluster.ghostGrab = editing;
        this.bubbles.forEach(bubble => {
            bubble.jiggleTarget = editing ? 1 : 0;
        });
    }

    /** Dal punto dello schermo al piano delle bolle, in coordinate del grappolo. */
    private toPlane(clientX: number, clientY: number): {x: number; y: number} {
        const direction = this.scratch.set(clientX / this.width * 2 - 1, 1 - clientY / this.height * 2, 0.5)
            .unproject(this.camera)
            .sub(this.camera.position);
        const sin = Math.sin(this.cluster.tilt);
        const cos = Math.cos(this.cluster.tilt);
        const originY = this.camera.position.y - HUB_Y;
        const originZ = this.camera.position.z;
        // Il piano passa per il centro del grappolo e ha normale (0, sin, cos).
        const t = -(originY * sin + originZ * cos) / (direction.y * sin + direction.z * cos);
        return {x: this.camera.position.x + direction.x * t, y: (originY + direction.y * t) / cos};
    }

    startSpin(clientX: number, clientY: number): void {
        this.dragging = true;
        this.lastGesture = {x: clientX, y: clientY, at: performance.now()};
    }

    moveSpin(clientX: number, clientY: number): void {
        const from = this.toPlane(this.lastGesture.x, this.lastGesture.y);
        const to = this.toPlane(clientX, clientY);
        const now = performance.now();
        this.cluster.spinBy(from.x, from.y, to.x, to.y, (now - this.lastGesture.at) / 1000);
        this.lastGesture = {x: clientX, y: clientY, at: now};
    }

    endSpin(): void {
        this.dragging = false;
    }

    grabBubble(id: string, clientX: number, clientY: number): void {
        const point = this.toPlane(clientX, clientY);
        this.dragging = true;
        this.cluster.setGrab(id, point.x, point.y);
    }

    moveGrab(clientX: number, clientY: number): void {
        const id = this.cluster.grabbed;
        if (!id) return;
        const point = this.toPlane(clientX, clientY);
        this.cluster.setGrab(id, point.x, point.y);
        if (!this.editing) return;
        // La bolla su cui la stai per lasciare si fa notare.
        const item = this.cluster.items.get(id);
        const under = item ? this.cluster.neighbourAt(item.x, item.y, id) : null;
        this.bubbles.forEach((bubble, key) => {
            bubble.hoverTarget = key === under ? 1 : 0;
        });
    }

    /** Lascia la bolla: rimbalza da sola al suo posto. Restituisce quella su cui è stata lasciata. */
    releaseGrab(): string | null {
        const id = this.cluster.grabbed;
        this.dragging = false;
        if (!id) return null;
        const item = this.cluster.items.get(id);
        const under = item ? this.cluster.neighbourAt(item.x, item.y, id) : null;
        this.cluster.setGrab(null);
        this.bubbles.forEach(bubble => {
            bubble.hoverTarget = 0;
        });
        return under;
    }

    /** Con un file a tutto schermo la stanza non si vede: fermarla lascia la potenza all'editor. */
    setPaused(paused: boolean): void {
        if (this.paused === paused) return;
        this.paused = paused;
        this.backdrop.setPaused(paused || document.hidden);
        if (!paused) this.lastFrame = performance.now();
    }

    setBackdrop(spec: BackdropSpec): void {
        this.backdrop.set(spec);
        this.particles.setKind(this.backdrop.particleKind.value);
    }

    private resize(): void {
        this.width = Math.max(this.host.clientWidth, 1);
        this.height = Math.max(this.host.clientHeight, 1);
        this.renderer.setSize(this.width, this.height);
        this.camera.aspect = this.width / this.height;
        this.camera.updateProjectionMatrix();
        this.particles.setPixelScale(this.height);
        this.windowState = "";
        this.windowSize = null;
        this.layout();
    }

    private updateCamera(delta: number): void {
        this.smoothPointer.lerp(this.pointer, 1 - Math.exp(-delta * 3));
        if (this.started) this.intro = Math.min(this.intro + delta / 1.2, 1);
        const motion = this.reducedMotion ? 0 : 1;
        // La camera si sposta davvero: è lo scarto fra sala vicina e sfondo lontano a far sentire la profondità.
        const reach = motion * (1 - 0.6 * smoother(this.open));
        const drift = motion * Math.sin(this.time * 0.13) * CAMERA_SWAY.driftX;
        this.camera.position.set(
            (this.smoothPointer.x * CAMERA_SWAY.pointerX + drift) * reach,
            CAMERA_Y + Math.max(-this.smoothPointer.y * CAMERA_SWAY.pointerY * reach, -1.4) + motion * Math.sin(this.time * 0.17) * CAMERA_SWAY.driftY,
            this.distance() + (1 - smoother(this.intro)) * CAMERA_SWAY.intro * motion,
        );
        this.camera.lookAt(this.lookAt);
        this.camera.updateMatrixWorld();
    }

    private stepOpen(delta: number): void {
        const target = this.page === HOME_PAGE ? 0 : 1;
        if (this.open === target && this.openSpeed === 0) return;
        const stiffness = target === 1 ? OPEN_SPRING : CLOSE_SPRING;
        // Soluzione esatta della molla a smorzamento critico: non dipende da quanto dura il fotogramma.
        const offset = this.open - target;
        const push = (this.openSpeed + stiffness * offset) * delta;
        const decay = Math.exp(-stiffness * delta);
        this.openSpeed = (this.openSpeed - stiffness * push) * decay;
        this.open = target + (offset + push) * decay;
        if (Math.abs(this.open - target) < 0.0015) {
            this.open = target;
            this.openSpeed = 0;
        }
    }

    /** La bolla si gonfia mentre arriva al centro e si scioglie nella finestra; le altre svaniscono dietro di lei. */
    private updateOpening(elapsed: number): void {
        // La molla è esatta anche su un fotogramma lungo: su un PC lento arriva in tempo invece di rallentare.
        this.stepOpen(Math.min(elapsed, 0.12));
        if (this.open === 0) this.focusId = null;
        const t = this.open;
        this.cluster.open = smoother(ramp(0, 0.9, t));

        const others = 1 - 0.1 * this.cluster.open;
        const othersFade = 1 - smoother(ramp(0.04, 0.6, t));
        // Al centro sarebbe alta quanto la finestra: la si vede sciogliersi quando le due misure coincidono.
        const share = this.windowSize ? this.windowSize.height / this.height : 0.8;
        const reach = share * (this.camera.position.z - 2) * Math.tan(THREE.MathUtils.degToRad(FOV / 2));

        this.bubbles.forEach((bubble, id) => {
            if (id === this.focusId) {
                bubble.focusAmount = t;
                bubble.focusTarget.set(0, HUB_Y, 2);
                bubble.focusScale = THREE.MathUtils.lerp(1, reach / Math.max(bubble.radius, 0.1), t);
                bubble.fade = 1 - smoother(ramp(0.12, 0.42, t));
                bubble.scaleMul = 1;
            } else {
                bubble.focusAmount = 0;
                bubble.focusScale = 1;
                bubble.fade = othersFade;
                bubble.scaleMul = others;
            }
        });
    }

    /**
     * La finestra nasce dal punto in cui stava la bolla, alta quanto lei, e si allarga fino al centro.
     * A riposo è in posizione intera e senza livello separato, così il testo resta nitido.
     */
    private updateWindow(): void {
        const element = this.windowElement;
        if (!element) return;
        const t = this.open;
        if (t <= 0) {
            this.setWindowState(element, "translate3d(-9999px, 0, 0)", "0", false, false);
            return;
        }
        this.windowSize ??= {width: element.offsetWidth, height: element.offsetHeight};
        const {width, height} = this.windowSize;
        const left = Math.round((this.width - width) / 2);
        const top = Math.round((this.height - height) / 2);
        if (t >= 1 || this.reducedMotion) {
            this.setWindowState(element, `translate(${left}px, ${top}px)`, "1", true, false);
            return;
        }
        const start = THREE.MathUtils.clamp(this.origin.size / height, 0.15, 0.92);
        const scale = THREE.MathUtils.lerp(start, 1, t);
        const x = THREE.MathUtils.lerp(this.origin.x, this.width / 2, t) - width / 2 * scale;
        const y = THREE.MathUtils.lerp(this.origin.y, this.height / 2, t) - height / 2 * scale;
        this.setWindowState(
            element,
            `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
            smoother(ramp(0.08, 0.34, t)).toFixed(3),
            // Risponde già mentre si assesta negli ultimi pixel: l'attesa non si deve sentire.
            t > 0.9,
            true,
        );
    }

    private setWindowState(element: HTMLElement, transform: string, opacity: string, interactive: boolean, moving: boolean): void {
        const state = `${transform}|${opacity}`;
        if (state === this.windowState) return;
        this.windowState = state;
        element.classList.toggle("os-window--moving", moving);
        element.style.transform = transform;
        element.style.opacity = opacity;
        element.style.pointerEvents = interactive ? "auto" : "none";
    }

    /** Solo un cerchio invisibile per i clic che segue ogni bolla: scrive sulla pagina solo se qualcosa è cambiato. */
    private updateAnchors(): void {
        if (this.anchors.size === 0) return;
        this.anchors.forEach((anchor, id) => {
            const bubble = this.bubbles.get(id);
            if (!bubble) return;
            const screen = this.screenOf(bubble);
            const x = Math.round(screen.x * 4) / 4;
            const y = Math.round(screen.y * 4) / 4;
            const size = Math.round(screen.size * 2) / 2;
            if (x !== anchor.x || y !== anchor.y || size !== anchor.size) {
                anchor.x = x;
                anchor.y = y;
                anchor.size = size;
                const scale = size / 200;
                anchor.element.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px) scale(${scale.toFixed(4)})`;
                if (this.editing) anchor.element.style.setProperty("--inverse", (1 / scale).toFixed(3));
            }
            // La bolla più vicina resta cliccabile sopra quelle dietro di lei.
            const distance = this.scratch.copy(bubble.group.position).distanceTo(this.camera.position);
            const z = 10 + Math.round((90 - distance) * 4);
            if (z !== anchor.z) {
                anchor.z = z;
                anchor.element.style.zIndex = String(z);
            }
        });
    }

    private updateBubbles(delta: number): void {
        const still = this.dragging || this.editing || this.hovering;
        this.bubbles.forEach((bubble, id) => {
            const item = this.cluster.items.get(id);
            if (item) item.grow = 1 + bubble.hover * 0.1;
        });
        this.cluster.step(delta, this.time, {still, dragging: this.dragging, reducedMotion: this.reducedMotion});

        const list = this.drawList;
        list.length = 0;
        this.bubbles.forEach((bubble, id) => {
            const item = this.cluster.items.get(id);
            if (item) {
                bubble.radius = item.radius;
                this.cluster.worldPosition(item, HUB_Y, this.place);
            } else {
                this.place.copy(bubble.group.position);
            }
            const scale = bubble.update(this.time, delta, this.reducedMotion, this.place);
            if (bubble.gone) {
                this.front.remove(bubble.group);
                bubble.dispose();
                this.bubbles.delete(id);
                return;
            }
            if (!bubble.group.visible) return;
            list.push(bubble);
            // Più la bolla è alta, più l'ombra è larga e leggera; svanisce con lei.
            const lift = THREE.MathUtils.clamp(bubble.group.position.y / 24, 0, 1);
            const size = scale * bubble.fade;
            this.shadows.add(bubble.group.position.x, bubble.group.position.z, size * (3.4 + lift * 1.6), size * (2.6 + lift * 1.2));
        });

        const camera = this.camera.position;
        list.sort((a, b) => b.group.position.distanceToSquared(camera) - a.group.position.distanceToSquared(camera));
        list.forEach((bubble, i) => bubble.setDrawOrder(2 + i));
    }

    private adjustQuality(seconds: number): void {
        // Un singolo fotogramma lungo (cambio di scheda, caricamento di un file) non dice niente.
        if (!this.adaptive || seconds > 0.1) return;
        this.frameTotal += seconds;
        if (++this.frameCount < 40) return;
        const average = this.frameTotal / this.frameCount;
        this.frameTotal = 0;
        this.frameCount = 0;
        if (average > 0.022) {
            this.calmWindows = 0;
            if (++this.slowWindows < 3 || this.ratio <= MIN_RATIO) return;
            this.slowWindows = 0;
            this.ratio = Math.max(this.ratio * 0.9, MIN_RATIO);
        } else {
            this.slowWindows = 0;
            if (this.ratio >= this.maxRatio || ++this.calmWindows < 15) return;
            this.calmWindows = 0;
            this.ratio = Math.min(this.ratio * 1.1, this.maxRatio);
        }
        this.renderer.setPixelRatio(this.ratio);
        this.renderer.setSize(this.width, this.height);
    }

    private readonly loop = () => {
        this.frame = requestAnimationFrame(this.loop);
        const now = performance.now();
        const raw = (now - this.lastFrame) / 1000;
        if (this.paused) {
            this.lastFrame = now;
            return;
        }
        const settled = this.open >= 1 && this.page !== HOME_PAGE;
        // A finestra aperta si vede solo ciò che le sta attorno: basta metà dei fotogrammi.
        if (settled && ++this.tick % 2 === 1) return;
        this.lastFrame = now;
        const delta = Math.min(raw, 0.05);
        this.time += delta;

        if (!settled) this.adjustQuality(raw);
        this.updateOpening(raw);
        this.updateCamera(delta);
        this.shadows.begin();
        if (!settled) {
            this.updateBubbles(delta);
            this.particles.update(this.time);
        }
        // Anche la finestra ha la sua ombra a terra: è sospesa nella stanza, non incollata allo schermo.
        const presence = smoother(ramp(0.2, 0.9, this.open));
        if (presence > 0.01) this.shadows.add(0, 2, 44 * presence, 18 * presence);
        this.shadows.end();
        this.room.update(this.time, delta);
        // Mentre una finestra si apre o si chiude il video resta fermo per un attimo: caricarlo costa più di tutto il resto.
        this.backdrop.holdVideo(this.open > 0.05 && this.open < 0.95);
        this.backdrop.update(delta, this.camera);
        this.updateWindow();
        this.updateAnchors();

        const renderer = this.renderer;
        renderer.clear();
        renderer.render(this.world, this.camera);
        if (settled) return;
        // Il vetro opaco mostra lo sfondo sfocato: gli serve una copia di ciò che è appena stato disegnato.
        if (this.bubbleStyle === "vetro") copyScene(renderer);
        renderer.render(this.front, this.camera);
    };

    dispose(): void {
        cancelAnimationFrame(this.frame);
        this.observer.disconnect();
        window.removeEventListener("pointermove", this.onPointerMove);
        document.removeEventListener("visibilitychange", this.onVisibility);
        this.backdrop.dispose();
        this.particles.dispose();
        this.shadows.dispose();
        disposeSceneCopy();
        this.bubbles.forEach(bubble => bubble.dispose());
        this.world.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (mesh.geometry) mesh.geometry.dispose();
            const material = mesh.material as THREE.Material | undefined;
            material?.dispose?.();
        });
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }
}
