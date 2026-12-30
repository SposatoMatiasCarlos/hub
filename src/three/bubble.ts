import * as THREE from "three";
import {iconUrl} from "../data/iconSet.ts";
import type {BubbleStyle} from "../model/model.ts";
import {BUBBLE_LOOKS, FACE_REACH, QUAD_REACH, type FaceLook} from "./bubbleStyles.ts";
import {sceneCopy} from "./sceneCopy.ts";
import {darkness, themeColor} from "./theme.ts";

/*
 * Ogni bolla è un solo quadrato rivolto alla camera, su cui lo shader calcola corpo, ombra, icona e nome in un unico
 * passaggio. Che aspetto abbia lo dice lo stile scelto nelle impostazioni (bubbleStyles.ts).
 */

const BUBBLE_VERTEX = /* glsl */ `
    uniform float uRadius;
    varying vec2 vP;
    void main() {
        vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vP = position.xy;
        gl_Position = projectionMatrix * vec4(center.xy + position.xy * uRadius, center.z, 1.0);
    }
`;

const QUAD = new THREE.PlaneGeometry(QUAD_REACH * 2, QUAD_REACH * 2);
const CANVAS_SIZE = 640;
/** Quanti punti della tela vale un raggio della bolla. */
const UNIT = CANVAS_SIZE / 2 / FACE_REACH;
const FONT = '"Onest Variable", "Segoe UI", sans-serif';
const images = new Map<string, Promise<HTMLImageElement>>();

/** Tutto ciò da cui dipende l'aspetto di una bolla. */
export interface Face {
    icon: string;
    label: string;
    style: BubbleStyle;
    /** Il colore con cui ridipingere l'icona, se non resta coi suoi. */
    tint: string | null;
    /** La scena è buia: i nomi scritti direttamente sopra devono essere chiari. */
    dark: boolean;
}

function loadImage(key: string): Promise<HTMLImageElement> {
    let image = images.get(key);
    if (!image) {
        image = new Promise((resolve, reject) => {
            const element = new Image();
            element.onload = () => resolve(element);
            element.onerror = reject;
            element.src = iconUrl(key);
        });
        images.set(key, image);
    }
    return image;
}

/** L'icona ridipinta in un colore solo: restano le sue luci e le sue ombre, i bianchi restano bianchi. */
function tinted(image: HTMLImageElement, color: string): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const brush = canvas.getContext("2d", {willReadFrequently: true})!;
    brush.drawImage(image, 0, 0, 256, 256);
    const pixels = brush.getImageData(0, 0, 256, 256);
    const base = new THREE.Color(color);
    for (let i = 0; i < pixels.data.length; i += 4) {
        const light = (0.2126 * pixels.data[i] + 0.7152 * pixels.data[i + 1] + 0.0722 * pixels.data[i + 2]) / 255;
        const white = THREE.MathUtils.smoothstep(light, 0.7, 1);
        const scale = 0.35 + light * 1.2;
        pixels.data[i] = THREE.MathUtils.lerp(base.r * scale, 1, white) * 255;
        pixels.data[i + 1] = THREE.MathUtils.lerp(base.g * scale, 1, white) * 255;
        pixels.data[i + 2] = THREE.MathUtils.lerp(base.b * scale, 1, white) * 255;
    }
    brush.putImageData(pixels, 0, 0);
    return canvas;
}

function paintName(ctx: CanvasRenderingContext2D, label: string, look: FaceLook["name"]): void {
    const middle = CANVAS_SIZE / 2;
    const y = middle + look.y * UNIT;
    let font = Math.round(look.size * UNIT);
    ctx.font = `600 ${font}px ${FONT}`;
    while (ctx.measureText(label).width > look.maxWidth * UNIT && font > 24) {
        font -= 2;
        ctx.font = `600 ${font}px ${FONT}`;
    }
    if (look.pill) {
        const width = ctx.measureText(label).width + font * 1.1;
        const height = font * 1.5;
        ctx.save();
        ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
        ctx.shadowColor = "rgba(5, 25, 55, 0.25)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        ctx.beginPath();
        ctx.roundRect(middle - width / 2, y - height / 2, width, height, height / 2);
        ctx.fill();
        ctx.restore();
    }
    ctx.fillStyle = look.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const halo of look.halo ?? []) {
        ctx.save();
        ctx.shadowColor = halo.color;
        ctx.shadowBlur = halo.blur * UNIT;
        ctx.shadowOffsetY = halo.drop * UNIT;
        ctx.fillText(label, middle, y + font * 0.04);
        ctx.restore();
    }
    ctx.fillText(label, middle, y + font * 0.04);
}

/** Disegna una volta sola icona, ombra e nome: da qui in poi costano quanto leggere una texture. */
async function paintFace(canvas: HTMLCanvasElement, face: Face, stale: () => boolean): Promise<void> {
    const [image] = await Promise.all([loadImage(face.icon), document.fonts.load(`600 48px ${FONT}`).catch(() => undefined)]);
    if (stale()) return;
    const look = BUBBLE_LOOKS[face.style].face(face.dark);
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    const {size, y, shadow} = look.icon;
    const side = size * UNIT;
    ctx.save();
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur * UNIT;
    ctx.shadowOffsetY = shadow.drop * UNIT;
    ctx.drawImage(face.tint ? tinted(image, face.tint) : image, (CANVAS_SIZE - side) / 2, CANVAS_SIZE / 2 + y * UNIT - side / 2, side, side);
    ctx.restore();

    // Il nome è parte della bolla: si muove con lei senza nessun elemento della pagina da aggiornare.
    paintName(ctx, face.label, look.name);
}

export class Bubble {
    readonly group = new THREE.Group();
    radius: number;
    hover = 0;
    hoverTarget = 0;
    jiggle = 0;
    jiggleTarget = 0;
    /** Mentre è true la bolla si sgonfia; al termine viene rimossa dalla scena. */
    leaving = false;
    /** Rimpicciolimento mentre arretra dietro una finestra aperta. */
    scaleMul = 1;
    /** Viaggio verso il centro quando è la bolla cliccata: 0 è al suo posto, 1 è arrivata. */
    readonly focusTarget = new THREE.Vector3();
    focusAmount = 0;
    focusScale = 1;
    fade = 1;
    spawnAt: number;
    private face = "";
    private paintToken = 0;
    private presence = 0;
    private readonly canvas = document.createElement("canvas");
    private readonly texture: THREE.CanvasTexture;
    private readonly material: THREE.ShaderMaterial;
    private readonly mesh: THREE.Mesh;

    constructor(radius: number, private readonly phase: number, spawnAt: number) {
        this.radius = radius;
        this.spawnAt = spawnAt;
        this.canvas.width = this.canvas.height = CANVAS_SIZE;
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.NoColorSpace;
        this.texture.premultiplyAlpha = true;
        this.texture.anisotropy = 4;
        this.texture.minFilter = THREE.LinearMipmapLinearFilter;
        this.material = new THREE.ShaderMaterial({
            vertexShader: BUBBLE_VERTEX,
            fragmentShader: BUBBLE_LOOKS.disco.fragment,
            transparent: true,
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            uniforms: {
                uIcon: {value: this.texture},
                uHasIcon: {value: 0},
                uRadius: {value: 1},
                uFade: {value: 1},
                uHover: {value: 0},
                uRoll: {value: 0},
                uSway: {value: new THREE.Vector2()},
                uTime: {value: 0},
                uPhase: {value: phase},
                uAccent: {value: themeColor},
                uDeep: darkness,
                uScene: sceneCopy.texture,
                uScreen: sceneCopy.screen,
            },
        });
        this.mesh = new THREE.Mesh(QUAD, this.material);
        this.mesh.frustumCulled = false;
        this.group.add(this.mesh);
    }

    /** Ridisegna la faccia solo se è cambiato qualcosa. Corpo e faccia cambiano insieme, nello stesso fotogramma. */
    setFace(face: Face): void {
        const wanted = JSON.stringify(face);
        if (wanted === this.face) return;
        this.face = wanted;
        const token = ++this.paintToken;
        const stale = () => token !== this.paintToken;
        void paintFace(this.canvas, face, stale).then(() => {
            if (stale()) return;
            this.texture.needsUpdate = true;
            this.material.uniforms.uHasIcon.value = 1;
            const {fragment} = BUBBLE_LOOKS[face.style];
            if (this.material.fragmentShader === fragment) return;
            this.material.fragmentShader = fragment;
            this.material.needsUpdate = true;
        }).catch(err => console.error(err));
    }

    setDrawOrder(order: number): void {
        this.mesh.renderOrder = order;
    }

    get gone(): boolean {
        return this.leaving && this.presence < 0.01;
    }

    /** Raggio con cui si disegna adesso, per chi deve sapere dove sta sullo schermo. */
    get currentRadius(): number {
        return this.radius * (1 + this.hover * 0.1) * this.scaleMul * this.focusScale;
    }

    /** Raggio attuale, compresa l'apparizione elastica. */
    update(time: number, delta: number, reducedMotion: boolean, place: THREE.Vector3): number {
        const ease = 1 - Math.exp(-delta * 9);
        this.hover += (this.hoverTarget - this.hover) * ease;
        this.jiggle += (this.jiggleTarget - this.jiggle) * ease;

        const elapsed = THREE.MathUtils.clamp((time - this.spawnAt) / 0.7, 0, 1);
        if (this.leaving) this.presence += -this.presence * (1 - Math.exp(-delta * 12));
        else this.presence = reducedMotion ? 1 : easeOutBack(elapsed);
        const scale = Math.max(this.radius * this.presence * (1 + this.hover * 0.1) * this.scaleMul * this.focusScale, 0.0001);

        const motion = reducedMotion ? 0 : 1;
        // Il tremolio delle icone di uno smartphone in modifica: rapido, piccolo e sfasato.
        const shake = this.jiggle * motion;
        this.group.position.copy(place);
        this.group.position.y += Math.sin(time * 19 + this.phase * 9) * 0.05 * shake;
        this.group.position.x += Math.sin(time * 15.5 + this.phase * 13) * 0.07 * shake;
        this.group.position.lerp(this.focusTarget, this.focusAmount);
        this.group.visible = this.fade > 0.004 && this.presence > 0.001;

        const uniforms = this.material.uniforms;
        uniforms.uRadius.value = scale;
        uniforms.uFade.value = this.fade;
        uniforms.uHover.value = this.hover;
        uniforms.uTime.value = time;
        uniforms.uRoll.value = Math.sin(time * 17 + this.phase * 7) * 0.075 * shake;
        // L'icona ondeggia appena, come sospesa nell'acqua.
        uniforms.uSway.value.set(
            motion * (Math.sin(time * 0.5 + this.phase * 4) * 0.018 + this.hover * Math.sin(time * 2.4) * 0.016),
            motion * Math.sin(time * 0.42 + this.phase) * 0.014,
        );
        return scale;
    }

    dispose(): void {
        this.paintToken++;
        this.texture.dispose();
        this.material.dispose();
    }
}

function easeOutBack(t: number): number {
    const c = 1.5;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

const POINT_VERTEX = /* glsl */ `
    attribute float aSize;
    uniform float uScale;
    varying float vDepthFade;
    void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(-view.z, 1.0);
        vDepthFade = clamp(1.0 + view.z / 110.0, 0.25, 1.0);
        gl_Position = projectionMatrix * view;
    }
`;

const BUBBLE_POINT_FRAGMENT = /* glsl */ `
    uniform float uOpacity;
    uniform vec3 uTint;
    varying float vDepthFade;
    void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ring = smoothstep(0.62, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r));
        float spot = smoothstep(0.34, 0.0, length(p - vec2(-0.32, -0.36)));
        gl_FragColor = vec4(uTint * (ring * 0.72 + spot * 0.9 + 0.05) * uOpacity * vDepthFade, 1.0);
    }
`;

const DUST_POINT_FRAGMENT = /* glsl */ `
    uniform float uOpacity;
    uniform vec3 uTint;
    varying float vDepthFade;
    void main() {
        float r = length(gl_PointCoord * 2.0 - 1.0);
        if (r > 1.0) discard;
        gl_FragColor = vec4(uTint * (1.0 - r) * uOpacity * vDepthFade, 1.0);
    }
`;

function pointMaterial(fragment: string, tint: THREE.ColorRepresentation, opacity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        vertexShader: POINT_VERTEX,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {uScale: {value: 900}, uOpacity: {value: opacity}, uTint: {value: new THREE.Color(tint)}},
    });
}

const POINT_COUNT = 70;

/** Bollicine che salgono o polvere sospesa: sono ciò che dà profondità all'aria della stanza. */
export class Particles {
    readonly points: THREE.Points;
    private readonly geometry = new THREE.BufferGeometry();
    private readonly positions = new Float32Array(POINT_COUNT * 3);
    private readonly seeds: {x: number; z: number; y: number; speed: number; drift: number}[] = [];
    private readonly bubbles = pointMaterial(BUBBLE_POINT_FRAGMENT, 0xd9f2ff, 0.7);
    private readonly dust = pointMaterial(DUST_POINT_FRAGMENT, 0xffd9b8, 0.34);
    private kind: "bubbles" | "dust" | "none" = "none";

    constructor() {
        const sizes = new Float32Array(POINT_COUNT);
        for (let i = 0; i < POINT_COUNT; i++) {
            const angle = Math.random() * Math.PI * 2;
            const distance = 12 + Math.sqrt(Math.random()) * 30;
            this.seeds.push({
                x: Math.cos(angle) * distance,
                z: Math.sin(angle) * distance * 0.9 - 6,
                y: Math.random() * 30,
                speed: 0.25 + Math.random() * 0.5,
                drift: Math.random() * 6,
            });
            sizes[i] = 0.12 + Math.pow(Math.random(), 2.4) * 0.4;
        }
        this.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
        this.geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
        this.points = new THREE.Points(this.geometry, this.bubbles);
        this.points.frustumCulled = false;
        this.points.renderOrder = 1;
        this.points.visible = false;
    }

    setKind(kind: "bubbles" | "dust" | "none"): void {
        this.kind = kind;
        this.points.visible = kind !== "none";
        this.points.material = kind === "dust" ? this.dust : this.bubbles;
    }

    setPixelScale(height: number): void {
        this.bubbles.uniforms.uScale.value = height * 1.35;
        this.dust.uniforms.uScale.value = height * 1.35;
    }

    update(time: number): void {
        if (this.kind === "none") return;
        const rising = this.kind === "bubbles";
        for (let i = 0; i < POINT_COUNT; i++) {
            const seed = this.seeds[i];
            const y = rising ? (seed.y + time * seed.speed) % 30 : seed.y + Math.sin(time * 0.1 + seed.drift) * 1.2;
            this.positions[i * 3] = seed.x + Math.sin(time * 0.3 + seed.drift) * 0.7;
            this.positions[i * 3 + 1] = y + 0.6;
            this.positions[i * 3 + 2] = seed.z + Math.cos(time * 0.24 + seed.drift) * 0.7;
        }
        this.geometry.attributes.position.needsUpdate = true;
    }

    dispose(): void {
        this.geometry.dispose();
        this.bubbles.dispose();
        this.dust.dispose();
    }
}

/** Le ombre sul pavimento: un quadrato per bolla, tutti in un solo disegno. */
export class FloorShadows {
    readonly mesh: THREE.InstancedMesh;
    private readonly material: THREE.ShaderMaterial;
    private readonly placer = new THREE.Object3D();

    constructor(private readonly capacity: number) {
        this.material = new THREE.ShaderMaterial({
            vertexShader: /* glsl */ `
                varying vec2 vUv;
                void main() {
                    vUv = uv * 2.0 - 1.0;
                    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uStrength;
                varying vec2 vUv;
                void main() {
                    float shade = smoothstep(1.0, 0.1, length(vUv));
                    gl_FragColor = vec4(vec3(0.03, 0.09, 0.18), shade * shade * uStrength);
                }
            `,
            uniforms: {uStrength: {value: 0.26}},
            transparent: true,
            depthWrite: false,
        });
        this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.material, capacity);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 2.5;
        this.mesh.count = 0;
    }

    begin(): void {
        this.mesh.count = 0;
    }

    add(x: number, z: number, width: number, depth: number): void {
        if (this.mesh.count >= this.capacity) return;
        this.placer.position.set(x, 0.05, z);
        this.placer.scale.set(width, 1, depth);
        this.placer.updateMatrix();
        this.mesh.setMatrixAt(this.mesh.count++, this.placer.matrix);
    }

    end(): void {
        this.mesh.instanceMatrix.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.material.dispose();
    }
}
