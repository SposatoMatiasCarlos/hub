import * as THREE from "three";
import type {Look} from "./look.ts";
import {darkness} from "./theme.ts";

/** La sala: un pavimento rotondo chiuso da uno zoccolo pieno, e sopra solo vetro, libero fino in alto. */
export const ROOM = {
    radius: 46,
    base: 2.4,
    bays: 16,
};

/** In quanti secondi, circa, la sala prende la luce di una scena nuova. */
const LOOK_SECONDS = 0.45;

const float = (value: number) => value.toFixed(2);

const WORLD_VERTEX = /* glsl */ `
    varying vec3 vWorld;
    varying vec3 vNormalW;
    void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalW = normal;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

const LIGHTING = /* glsl */ `
    uniform vec3 uLight;
    uniform vec3 uHorizon;
    uniform float uDeep;
    uniform vec3 uAccent;
    varying vec3 vWorld;
    varying vec3 vNormalW;

    /* La luce del tema: su fondo chiaro è un colore, su fondo scuro è una luce accesa. */
    vec3 lamp(vec3 color, float amount) {
        vec3 tint = mix(uAccent, vec3(1.0), mix(0.12, 0.5, uDeep));
        return mix(mix(color, tint, amount), color + tint * amount, uDeep * 0.8);
    }
`;

const FLOOR_FRAGMENT = /* glsl */ `
    #define PI 3.14159265359
    uniform float uCaustics;
    uniform float uTime;
    ${LIGHTING}
    float ring(float value, float at, float width) {
        float w = fwidth(value) + width;
        return 1.0 - smoothstep(0.0, w, abs(value - at));
    }

    void main() {
        float r = length(vWorld.xz);
        vec3 toCamera = normalize(cameraPosition - vWorld);

        /* Porcellana o grafite, più chiara al centro dove cade la luce. */
        float pool = smoothstep(${float(ROOM.radius)}, 5.0, r);
        vec3 color = mix(
            mix(vec3(0.79, 0.82, 0.86), vec3(0.965, 0.975, 0.985), pool),
            mix(vec3(0.034, 0.038, 0.05), vec3(0.135, 0.147, 0.175), pool),
            uDeep) * uLight;

        /* Le linee sono incise: la prospettiva le fa convergere verso il fondo. */
        float angle = atan(vWorld.x, vWorld.z);
        float spokes = abs(fract(angle / (2.0 * PI) * ${float(ROOM.bays)} + 0.5) - 0.5) * 2.0 * PI * r / ${float(ROOM.bays)};
        float lines = (1.0 - smoothstep(0.0, fwidth(spokes) + 0.02, spokes)) * smoothstep(15.0, 17.0, r) * 0.8;
        lines = max(lines, ring(r, 27.0, 0.02));
        lines = max(lines, ring(r, 38.0, 0.02));
        color = mix(color, mix(color * 0.8, color * 1.75, uDeep), lines * mix(0.55, 0.6, uDeep));

        /* Guardato di taglio il pavimento satinato prende il colore dell'orizzonte: un velo, non uno specchio. */
        float graze = pow(1.0 - clamp(toCamera.y, 0.0, 1.0), 5.0);
        color = mix(color, uHorizon, graze * mix(0.42, 0.46, uDeep));

        /* Un solo filo di luce attorno al centro, con il suo alone sul pavimento. */
        float away = abs(r - 15.0);
        color = lamp(color, ring(r, 15.0, 0.035) * 0.75 + exp(-away * 0.75) * 0.075);

        if (uCaustics > 0.0) {
            vec2 p = vWorld.xz * 0.34;
            float a = sin(p.x * 2.1 + uTime * 0.62 + sin(p.y * 1.7 + uTime * 0.41) * 1.6);
            float b = sin(p.y * 2.4 - uTime * 0.53 + sin(p.x * 1.3 - uTime * 0.37) * 1.9);
            float caustic = pow(max(1.0 - abs(a + b) * 0.62, 0.0), 3.0);
            color += vec3(0.3, 0.42, 0.5) * caustic * uCaustics * mix(1.0, 0.5, uDeep) * smoothstep(${float(ROOM.radius)}, 24.0, r);
        }

        /* Dove il pavimento incontra lo zoccolo la luce cala: è ciò che li fa sembrare un pezzo solo. */
        color *= mix(0.7, 1.0, smoothstep(${float(ROOM.radius)}, ${float(ROOM.radius - 6)}, r));
        gl_FragColor = vec4(color, 1.0);
    }
`;

const BASE_FRAGMENT = /* glsl */ `
    ${LIGHTING}
    void main() {
        /* Come il pavimento, un po' in ombra in basso dove i due si toccano. */
        float rise = smoothstep(0.0, ${float(ROOM.base * 0.85)}, vWorld.y);
        vec3 color = mix(
            mix(vec3(0.62, 0.67, 0.73), vec3(0.95, 0.965, 0.98), rise),
            mix(vec3(0.035, 0.04, 0.05), vec3(0.115, 0.125, 0.15), rise),
            uDeep) * uLight;
        color = mix(color, uHorizon, mix(0.22, 0.3, uDeep) * rise);
        /* Un filo di luce del colore del tema appena sotto il vetro. */
        float strip = smoothstep(0.17, 0.05, abs(vWorld.y - ${float(ROOM.base - 0.16)}));
        float halo = smoothstep(1.5, 0.0, abs(vWorld.y - ${float(ROOM.base - 0.16)}));
        color = lamp(color, strip * 0.62 + halo * halo * 0.1);
        gl_FragColor = vec4(color, 1.0);
    }
`;

/** Il vetro: nessuna struttura sopra la testa, solo un velo dell'orizzonte appoggiato allo zoccolo. */
const GLASS_FRAGMENT = /* glsl */ `
    ${LIGHTING}
    void main() {
        float haze = smoothstep(8.0, ${float(ROOM.base)}, vWorld.y);
        vec3 tint = mix(uHorizon, uAccent * uLight, 0.2);
        gl_FragColor = vec4(tint * haze * haze * mix(0.2, 0.34, uDeep), 1.0);
    }
`;

export class Room {
    readonly group = new THREE.Group();
    private target: Look | null = null;
    private readonly uniforms;

    constructor(accent: THREE.Color) {
        const R = ROOM.radius;
        const uniforms = this.uniforms = {
            uLight: {value: new THREE.Vector3(1, 1, 1)},
            uHorizon: {value: new THREE.Vector3(0.8, 0.85, 0.9)},
            uDeep: darkness,
            uCaustics: {value: 0},
            uTime: {value: 0},
            uAccent: {value: accent},
        };

        const floor = new THREE.Mesh(
            new THREE.CircleGeometry(R + 0.2, 128),
            new THREE.ShaderMaterial({vertexShader: WORLD_VERTEX, fragmentShader: FLOOR_FRAGMENT, uniforms}),
        );
        floor.rotation.x = -Math.PI / 2;
        floor.renderOrder = 1;

        // Lo zoccolo parte da sotto il pavimento: fra i due non può vedersi nessuna fessura.
        const base = new THREE.Mesh(
            new THREE.LatheGeometry([
                new THREE.Vector2(R, -0.5),
                new THREE.Vector2(R, ROOM.base - 0.35),
                new THREE.Vector2(R + 0.1, ROOM.base - 0.1),
                new THREE.Vector2(R + 0.35, ROOM.base),
                new THREE.Vector2(R + 1.2, ROOM.base),
            ], 128),
            new THREE.ShaderMaterial({vertexShader: WORLD_VERTEX, fragmentShader: BASE_FRAGMENT, uniforms, side: THREE.DoubleSide}),
        );
        base.renderOrder = 2;

        // Molto più alto di ciò che si vede: la parete di vetro non finisce mai in un bordo.
        const shell = new THREE.Mesh(
            new THREE.CylinderGeometry(R + 1.2, R + 1.2, 120, 96, 1, true).translate(0, 60 + ROOM.base, 0),
            new THREE.ShaderMaterial({
                vertexShader: WORLD_VERTEX,
                fragmentShader: GLASS_FRAGMENT,
                uniforms,
                side: THREE.BackSide,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
            }),
        );
        shell.renderOrder = 3;
        this.group.add(floor, base, shell);
    }

    /** La prima luce vale subito; le successive arrivano piano, come quando cambia l'ora del giorno. */
    setLook(look: Look): void {
        const first = this.target === null;
        this.target = look;
        if (first) this.approach(1);
    }

    private approach(amount: number): void {
        const look = this.target;
        if (!look) return;
        const {uLight, uHorizon, uDeep, uCaustics} = this.uniforms;
        uLight.value.lerp({x: look.light[0], y: look.light[1], z: look.light[2]}, amount);
        uHorizon.value.lerp({x: look.horizon[0], y: look.horizon[1], z: look.horizon[2]}, amount);
        uDeep.value += (look.deep - uDeep.value) * amount;
        uCaustics.value += (look.caustics - uCaustics.value) * amount;
    }

    update(time: number, delta: number): void {
        this.uniforms.uTime.value = time;
        this.approach(1 - Math.exp(-delta / LOOK_SECONDS));
    }
}
