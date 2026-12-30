import "./theme.ts";
import * as THREE from "three";
import {lookOfPicture, type Look, type Mood} from "./look.ts";
import {createEarth, createSaturn, type Planet} from "./planets.ts";
import {ROOM} from "./room.ts";
import {createStars} from "./stars.ts";
import {VideoLoop} from "./video.ts";

/** Che cosa c'è oltre il vetro. I mondi veri sono oggetti 3D; video e immagini diventano un panorama curvo. */
export type BackdropSpec =
    | {type: "sky" | "earth" | "moon" | "saturn" | "mars"}
    | {type: "video" | "image"; url: string; mood?: Mood};

interface Atmosphere {
    look: Look;
    rays: number;
    sky: [THREE.ColorRepresentation, THREE.ColorRepresentation];
    particles: "bubbles" | "dust" | "none";
}

type World = Exclude<BackdropSpec["type"], "video" | "image">;

const WORLDS: Record<World, Atmosphere> = {
    sky: {look: {light: [1, 1, 1], horizon: [0.79, 0.88, 0.96], deep: 0, caustics: 0}, rays: 0, sky: [0xcfe4f5, 0x5fa4e6], particles: "none"},
    earth: {look: {light: [0.66, 0.74, 0.9], horizon: [0.1, 0.17, 0.31], deep: 1, caustics: 0}, rays: 0, sky: [0x02030a, 0x02030a], particles: "none"},
    moon: {look: {light: [0.86, 0.87, 0.9], horizon: [0.46, 0.46, 0.45], deep: 0.86, caustics: 0}, rays: 0, sky: [0x010206, 0x010206], particles: "none"},
    saturn: {look: {light: [0.78, 0.74, 0.7], horizon: [0.2, 0.17, 0.15], deep: 1, caustics: 0}, rays: 0, sky: [0x02030a, 0x02030a], particles: "none"},
    mars: {look: {light: [0.98, 0.84, 0.7], horizon: [0.6, 0.45, 0.33], deep: 0.3, caustics: 0}, rays: 0, sky: [0xc6ab7f, 0x8d6c55], particles: "dust"},
};

/** Finché la foto o il video non sono arrivati vale questo; poi la luce si legge dal primo fotogramma. */
const MOODS: Record<Mood, Atmosphere> = {
    water: {look: {light: [0.86, 0.95, 1], horizon: [0.25, 0.55, 0.72], deep: 0.4, caustics: 0.55}, rays: 0.5, sky: [0x2c7fb8, 0x9ad7f2], particles: "bubbles"},
    day: {look: {light: [0.98, 0.99, 1], horizon: [0.6, 0.68, 0.74], deep: 0.2, caustics: 0}, rays: 0, sky: [0x8fb4d0, 0x5f86a8], particles: "none"},
    golden: {look: {light: [1, 0.88, 0.74], horizon: [0.62, 0.46, 0.34], deep: 0.4, caustics: 0}, rays: 0, sky: [0xd19a66, 0x8a6a58], particles: "dust"},
    night: {look: {light: [0.6, 0.62, 0.76], horizon: [0.1, 0.1, 0.18], deep: 1, caustics: 0}, rays: 0, sky: [0x101428, 0x05060f], particles: "none"},
};

/**
 * Un panorama curvo copre almeno questa ampiezza davanti a noi. Se la camera vede più in là,
 * l'immagine si ingrandisce quanto basta: lo specchio oltre i bordi resta solo come riserva e non si vede mai.
 */
const PANORAMA = {azimuth: 1.56, horizon: 0.37};
/** Il cielo a 360° è conservato solo dove si può guardare: da 8 gradi sotto l'orizzonte a 60 sopra. */
const SKY_BAND = {bottom: 0.45557, top: 0.8335};
/** Dove guarda il cielo all'avvio (radianti) e quanto corrono le nuvole: un giro in un'ora e mezza. */
const SKY_DRIFT = {start: -0.1, speed: 0.0012};
/** La Via Lattea è salvata più chiara del vero, per non perdere le sfumature più scure. */
const GLOW_GAIN = 0.62;
/** Dove si vede il cuore della Via Lattea (radianti, da dritto davanti) e quanto è inclinata la sua fascia. */
interface SkyTilt {
    azimuth: number;
    elevation: number;
    roll: number;
}

/** Il ritaglio della valle di Taurus-Littrow: 105 gradi, con il piano della valle appena sopra lo zoccolo. */
const MOON_GROUND = {azimuth: 1.83, horizon: 0.1};

/** Una direzione che la camera può guardare, dal punto in cui si trova: lì l'immagine deve esserci. */
export interface ViewSample {
    origin: THREE.Vector3;
    direction: THREE.Vector3;
}

/** La stessa misura verticale dello shader: tangente dell'altezza sul cilindro, quasi un piano con `flat` vicino a 1. */
function straightOf(x: number, y: number, z: number, flat: number): number {
    const around = Math.hypot(x, z);
    return y / Math.max(THREE.MathUtils.lerp(around, Math.max(-z, around * 0.3), flat), 0.001);
}

/** Dove finisce lo zoccolo lungo quella direzione: più in basso lo sfondo è coperto dalla sala. */
function plinthTop(origin: THREE.Vector3, direction: THREE.Vector3, flat: number): number {
    const length = Math.hypot(direction.x, direction.z) || 1;
    const hx = direction.x / length;
    const hz = direction.z / length;
    const along = origin.x * hx + origin.z * hz;
    const reach = -along + Math.sqrt(Math.max(along * along - (origin.x * origin.x + origin.z * origin.z - ROOM.radius * ROOM.radius), 0));
    return straightOf(hx * reach, ROOM.base - origin.y, hz * reach, flat);
}

/** Quanto si allarga la parte visibile del panorama, in orizzontale (angolo) e in verticale (misura dello shader). */
function viewBounds(samples: ViewSample[], flat: number): {azimuth: number; top: number; bottom: number} {
    let azimuth = 0;
    let top = -Infinity;
    let bottom = Infinity;
    for (const {origin, direction} of samples) {
        // Ogni colonna dello schermo mostra lo sfondo nella parte alta; sotto lo zoccolo conta solo dove lo zoccolo finisce.
        const visible = Math.max(straightOf(direction.x, direction.y, direction.z, flat), plinthTop(origin, direction, flat));
        azimuth = Math.max(azimuth, Math.abs(Math.atan2(direction.x, -direction.z)));
        top = Math.max(top, visible);
        bottom = Math.min(bottom, visible);
    }
    return {azimuth, top, bottom};
}

const FAR_VERTEX = /* glsl */ `
    uniform mat4 uInverse;
    varying vec3 vDirection;
    void main() {
        vec4 far = uInverse * vec4(position.xy, 1.0, 1.0);
        vDirection = far.xyz / far.w - cameraPosition;
        gl_Position = vec4(position.xy, 1.0, 1.0);
    }
`;

const MIRROR = /* glsl */ `
    float mirror(float x) {
        float m = mod(x, 2.0);
        return m > 1.0 ? 2.0 - m : m;
    }
`;

/** 0: due colori sfumati. 1: panorama curvo. 2: giro completo dell'orizzonte. */
const MODE = {gradient: 0, panorama: 1, around: 2};

const BACKDROP_FRAGMENT = /* glsl */ `
    #define PI 3.14159265359
    uniform sampler2D uMap;
    uniform sampler2D uNext;
    uniform float uMix;
    uniform int uMode;
    uniform vec4 uProjection; /* ampiezza, altezza, centro verticale, bordo sfumato */
    uniform vec2 uBand;
    uniform vec3 uSkyLow;
    uniform vec3 uSkyHigh;
    uniform float uRays;
    uniform float uTime;
    uniform float uGain;
    uniform float uFlat;
    uniform mat3 uRotation;
    varying vec3 vDirection;
    ${MIRROR}
    void main() {
        vec3 d = normalize(vDirection);
        vec3 color;
        if (uMode == ${MODE.around}) {
            vec3 s = uRotation * d;
            float v = asin(clamp(s.y, -1.0, 1.0)) / PI + 0.5;
            vec2 uv = vec2(atan(s.x, -s.z) / (2.0 * PI) + 0.5, (v - uBand.x) / (uBand.y - uBand.x));
            color = texture2D(uMap, uv).rgb * uGain;
        } else {
            float h = d.y / max(length(d.xz), 0.001);
            color = mix(uSkyLow, uSkyHigh, smoothstep(-0.1, 1.3, h));
            if (uMode == ${MODE.panorama}) {
                float az = atan(d.x, -d.z);
                /* Con il cilindro una linea orizzontale si incurva appena la camera guarda in alto; su un piano resta dritta. */
                float around = length(d.xz);
                float straight = d.y / max(mix(around, max(-d.z, around * 0.3), uFlat), 0.001);
                vec2 uv = vec2(mirror(az / uProjection.x + 0.5), (straight - uProjection.z) / uProjection.y + 0.5);
                /* Oltre i bordi l'immagine si specchia; un panorama con il suo cielo sfuma invece nel colore del cielo. */
                vec2 safe = vec2(uv.x, mirror(uv.y));
                vec3 image = texture2D(uMap, safe).rgb;
                if (uMix > 0.0) image = mix(image, texture2D(uNext, safe).rgb, uMix);
                color = uProjection.w > 0.0 ? mix(image, color, smoothstep(1.0 - uProjection.w, 1.0, uv.y)) : image;
            }
            if (uRays > 0.0) {
                float az = atan(d.x, -d.z);
                float rays = sin(az * 13.0 + uTime * 0.14) * sin(az * 31.0 - uTime * 0.09);
                color += vec3(0.32, 0.46, 0.55) * uRays * max(rays, 0.0) * smoothstep(0.2, 1.0, h);
            }
        }
        /* Un granello casuale, meno di un livello di colore: senza, nelle sfumature scure si vedono i gradini. */
        color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor = vec4(color, 1.0);
    }
`;

/** Il terreno davanti alle stelle: una foto ritagliata lungo il profilo dei monti. */
const GROUND_FRAGMENT = /* glsl */ `
    uniform sampler2D uMap;
    uniform vec3 uFrame; /* ampiezza, altezza, centro verticale */
    varying vec3 vDirection;
    ${MIRROR}
    void main() {
        vec3 d = normalize(vDirection);
        float v = (d.y / max(length(d.xz), 0.001) - uFrame.z) / uFrame.y + 0.5;
        if (v > 1.0) discard;
        vec4 ground = texture2D(uMap, vec2(mirror(atan(d.x, -d.z) / uFrame.x + 0.5), max(v, 0.0)));
        /* Senza aria le ombre sono nette: un contrasto più duro di quello della scansione. */
        vec3 rock = pow(ground.rgb, vec3(1.45)) * vec3(1.03, 1.02, 1.0);
        gl_FragColor = vec4(rock * ground.a, ground.a);
    }
`;

const SCENE_BASE = "/scenes";

function loadTexture(name: string, mipmaps = false): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
        const url = name.startsWith("/") ? name : `${SCENE_BASE}/${name}`;
        new THREE.TextureLoader().load(url, texture => {
            texture.colorSpace = THREE.NoColorSpace;
            texture.generateMipmaps = mipmaps;
            texture.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter;
            texture.wrapS = THREE.RepeatWrapping;
            resolve(texture);
        }, undefined, reject);
    });
}

const aspectOf = (texture: THREE.Texture) => {
    const image = texture.image as {width: number; height: number};
    return image.width / image.height;
};

export class Backdrop {
    readonly group = new THREE.Group();
    readonly particleKind = {value: "none" as Atmosphere["particles"]};
    private readonly material: THREE.ShaderMaterial;
    private readonly quad: THREE.Mesh;
    /** Dal piano lontano dello schermo al mondo: la usano il cielo e il terreno. */
    private readonly inverse = {value: new THREE.Matrix4()};
    private readonly bodies = new THREE.Group();
    private readonly owned: THREE.Texture[] = [];
    private planets: Planet[] = [];
    private stars: THREE.Points | null = null;
    private video: VideoLoop | null = null;
    private skyTurn: number | null = null;
    private token = 0;
    private paused = false;
    private time = 0;
    private readonly placeholder = new THREE.DataTexture(new Uint8Array([20, 60, 100, 255]), 1, 1);
    /** L'inquadratura voluta per il panorama in corso; quella vera può essere più stretta (immagine più grande). */
    private framing: {aspect: number; azimuth: number; horizon: number; edge: number} | null = null;
    private view: ViewSample[] = [];

    constructor(private readonly onReady: () => void, private readonly onLook: (look: Look) => void) {
        this.placeholder.needsUpdate = true;
        this.material = new THREE.ShaderMaterial({
            vertexShader: FAR_VERTEX,
            fragmentShader: BACKDROP_FRAGMENT,
            depthTest: false,
            depthWrite: false,
            uniforms: {
                uInverse: this.inverse,
                uMap: {value: this.placeholder},
                uNext: {value: this.placeholder},
                uMix: {value: 0},
                uMode: {value: MODE.gradient},
                uProjection: {value: new THREE.Vector4(PANORAMA.azimuth, PANORAMA.azimuth / (16 / 9), PANORAMA.horizon, 0)},
                uBand: {value: new THREE.Vector2(0, 1)},
                uSkyLow: {value: new THREE.Color()},
                uSkyHigh: {value: new THREE.Color()},
                uRays: {value: 0},
                uTime: {value: 0},
                uFlat: {value: 0},
                uGain: {value: 1},
                uRotation: {value: new THREE.Matrix3()},
            },
        });
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
        this.quad.frustumCulled = false;
        this.quad.renderOrder = -10;
        this.group.add(this.quad, this.bodies);
    }

    private clear(): void {
        this.video?.dispose();
        this.video = null;
        this.skyTurn = null;
        this.stars = null;
        this.planets = [];
        this.framing = null;
        this.owned.splice(0).forEach(texture => texture.dispose());
        this.bodies.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (mesh.geometry !== this.quad.geometry) mesh.geometry?.dispose();
            (mesh.material as THREE.Material | undefined)?.dispose?.();
        });
        this.bodies.clear();
    }

    /** Ciò che la camera può arrivare a vedere, nelle sue posizioni estreme: il panorama lo copre tutto. */
    setView(samples: ViewSample[]): void {
        this.view = samples;
        this.applyFraming();
    }

    private applyFraming(): void {
        const framing = this.framing;
        if (!framing) return;
        let {azimuth, horizon} = framing;
        let height = azimuth / framing.aspect;
        // Un panorama che sfuma nel suo cielo (Marte) ha già i bordi giusti; gli altri si allargano quanto serve.
        if (framing.edge === 0 && this.view.length > 0) {
            const bounds = viewBounds(this.view, this.material.uniforms.uFlat.value as number);
            const top = bounds.top + 0.012;
            const bottom = bounds.bottom - 0.012;
            azimuth = Math.max(azimuth, bounds.azimuth * 2 * 1.015);
            height = azimuth / framing.aspect;
            if (height < top - bottom) {
                height = top - bottom;
                azimuth = height * framing.aspect;
            }
            horizon = THREE.MathUtils.clamp(horizon, top - height / 2, bottom + height / 2);
        }
        (this.material.uniforms.uProjection.value as THREE.Vector4).set(azimuth, height, horizon, framing.edge);
    }

    private showPanorama(aspect: number, azimuth = PANORAMA.azimuth, horizon = PANORAMA.horizon, edge = 0): void {
        this.material.uniforms.uMode.value = MODE.panorama;
        this.framing = {aspect, azimuth, horizon, edge};
        this.applyFraming();
    }

    set(spec: BackdropSpec): void {
        const token = ++this.token;
        this.clear();
        const media = spec.type === "video" || spec.type === "image" ? spec : null;
        const mood = media?.mood ?? "day";
        const air = media ? MOODS[mood] : WORLDS[spec.type as World];
        const uniforms = this.material.uniforms;
        uniforms.uMode.value = MODE.gradient;
        uniforms.uFlat.value = media && mood !== "water" ? 0.9 : 0;
        uniforms.uSkyLow.value.set(air.sky[0]);
        uniforms.uSkyHigh.value.set(air.sky[1]);
        uniforms.uRays.value = air.rays;
        uniforms.uMix.value = 0;
        uniforms.uGain.value = 1;
        uniforms.uBand.value.set(0, 1);
        uniforms.uMap.value = this.placeholder;
        uniforms.uNext.value = this.placeholder;
        this.particleKind.value = air.particles;
        this.onLook(air.look);

        if (media?.type === "video") this.openVideo(media.url, air.look, token);
        else void this.load(spec, air.look, token);
    }

    private openVideo(url: string, look: Look, token: number): void {
        this.video = new VideoLoop(url, frame => {
            if (token !== this.token) return;
            this.showPanorama(frame.videoWidth / frame.videoHeight);
            this.onLook(lookOfPicture(frame, look));
            this.onReady();
        }, () => {
            if (token !== this.token) return;
            console.error("Sfondo non leggibile:", url);
            this.onReady();
        });
        if (this.paused) this.video.setPaused(true);
    }

    private async load(spec: BackdropSpec, look: Look, token: number): Promise<void> {
        const names = spec.type === "image" ? [spec.url] : {
            sky: ["sky.jpg"],
            mars: ["mars.jpg"],
            earth: ["milkyway.jpg", "earth-day.jpg", "earth-night.jpg", "earth-clouds.jpg"],
            moon: ["milkyway.jpg", "moon.webp", "earth-day.jpg", "earth-night.jpg", "earth-clouds.jpg"],
            saturn: ["milkyway.jpg", "saturn.jpg", "saturn-ring.png"],
        }[spec.type as World];
        try {
            // Dalla Luna la Terra è piccola: senza versioni ridotte delle sue texture scintillerebbe.
            const textures = await Promise.all(names.map(name => loadTexture(name, spec.type === "moon" && name.startsWith("earth"))));
            if (token !== this.token) {
                textures.forEach(texture => texture.dispose());
                return;
            }
            this.owned.push(...textures);
            this.build(spec.type, textures, look);
        } catch (err) {
            if (token !== this.token) return;
            console.error("Sfondo non leggibile:", err);
        }
        this.onReady();
    }

    private build(type: BackdropSpec["type"], textures: THREE.Texture[], look: Look): void {
        const uniforms = this.material.uniforms;
        const [first, ...rest] = textures;
        switch (type) {
            case "image":
                uniforms.uMap.value = first;
                this.showPanorama(aspectOf(first));
                this.onLook(lookOfPicture(first.image as CanvasImageSource, look));
                break;
            case "mars":
                first.wrapS = THREE.ClampToEdgeWrapping;
                uniforms.uMap.value = first;
                // Il ritaglio copre 198 gradi; l'orizzonte è al 27% dall'alto e resta appena sopra il pavimento.
                // Il cielo della foto passa piano in quello dipinto: con una sfumatura stretta si vedeva una riga.
                this.showPanorama(aspectOf(first), 3.456, -0.025, 0.24);
                break;
            case "sky":
                uniforms.uMap.value = first;
                uniforms.uMode.value = MODE.around;
                uniforms.uBand.value.set(SKY_BAND.bottom, SKY_BAND.top);
                this.skyTurn = SKY_DRIFT.start;
                break;
            case "earth": {
                this.addStars(first, {azimuth: 0.42, elevation: 0.5, roll: -0.75}, 1);
                const [day, night, clouds] = rest;
                // Il Sole di lato: metà giorno e metà notte, con l'Europa davanti quando si apre l'hub.
                this.addPlanet(createEarth({day, night, clouds}, {
                    center: new THREE.Vector3(-150, -165, -560), radius: 330, sun: new THREE.Vector3(0.95, -0.12, 0.1), turn: -1.8, grain: 1,
                }));
                break;
            }
            case "moon": {
                this.addStars(first, {azimuth: -0.38, elevation: 0.62, roll: 0.35}, 0.8);
                const [ground, day, night, clouds] = rest;
                this.addGround(ground);
                // La Terra sta sopra la fine del pendio; il Sole viene da sinistra, come nella foto.
                this.addPlanet(createEarth({day, night, clouds}, {
                    center: new THREE.Vector3(330, 470, -745), radius: 76, sun: new THREE.Vector3(-0.85, 0.3, 0.55), turn: -2.9, grain: 0, round: true,
                }));
                break;
            }
            case "saturn":
                this.addStars(first, {azimuth: -0.4, elevation: 0.42, roll: 0.95}, 1);
                this.addPlanet(createSaturn(rest[0], rest[1]));
        }
    }

    private addStars(glow: THREE.Texture, tilt: SkyTilt, brightness: number): void {
        const uniforms = this.material.uniforms;
        uniforms.uMode.value = MODE.around;
        uniforms.uMap.value = glow;
        uniforms.uGain.value = GLOW_GAIN * brightness;
        const turn = new THREE.Matrix4().makeRotationZ(tilt.roll)
            .multiply(new THREE.Matrix4().makeRotationX(-tilt.elevation))
            .multiply(new THREE.Matrix4().makeRotationY(tilt.azimuth));
        uniforms.uRotation.value.setFromMatrix4(turn);
        this.stars = createStars(glow, uniforms.uRotation.value, brightness);
        this.bodies.add(this.stars);
    }

    private addPlanet(planet: Planet): void {
        this.planets.push(planet);
        this.bodies.add(planet.object);
    }

    private addGround(texture: THREE.Texture): void {
        texture.wrapS = THREE.ClampToEdgeWrapping;
        const height = MOON_GROUND.azimuth / aspectOf(texture);
        const ground = new THREE.Mesh(this.quad.geometry, new THREE.ShaderMaterial({
            vertexShader: FAR_VERTEX,
            fragmentShader: GROUND_FRAGMENT,
            depthTest: false,
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            uniforms: {
                uInverse: this.inverse,
                uMap: {value: texture},
                // Nella foto il piano della valle è al 47,7% dal basso.
                uFrame: {value: new THREE.Vector3(MOON_GROUND.azimuth, height, MOON_GROUND.horizon + 0.023 * height)},
            },
        }));
        ground.frustumCulled = false;
        ground.renderOrder = -8;
        this.bodies.add(ground);
    }

    setPaused(paused: boolean): void {
        this.paused = paused;
        this.video?.setPaused(paused);
    }

    holdVideo(held: boolean): void {
        this.video?.textures.forEach(texture => { texture.held = held; });
    }

    update(delta: number, camera: THREE.PerspectiveCamera): void {
        this.time += delta;
        const uniforms = this.material.uniforms;
        uniforms.uTime.value = this.time;
        this.inverse.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
        if (this.video) {
            const frame = this.video.update(delta);
            uniforms.uMap.value = frame.current;
            uniforms.uNext.value = frame.next;
            uniforms.uMix.value = frame.mix;
        }
        if (this.skyTurn !== null) {
            this.skyTurn += SKY_DRIFT.speed * delta;
            const cos = Math.cos(this.skyTurn);
            const sin = Math.sin(this.skyTurn);
            uniforms.uRotation.value.set(cos, 0, sin, 0, 1, 0, -sin, 0, cos);
        }
        if (this.stars) (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
        for (const planet of this.planets) planet.update(delta);
    }

    dispose(): void {
        this.token++;
        this.clear();
        this.placeholder.dispose();
        this.quad.geometry.dispose();
        this.material.dispose();
    }
}
