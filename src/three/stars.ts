import * as THREE from "three";

const COUNT = 12000;
/** Sotto questa luminosità della Via Lattea le stelle sono rade come nel resto del cielo. */
const FLOOR_DENSITY = 0.05;

/** Dalle stelle azzurre, giovani e calde, alle arancioni; il peso dice quante se ne vedono. */
const COLORS: {color: [number, number, number]; weight: number}[] = [
    {color: [0.72, 0.83, 1], weight: 0.3},
    {color: [0.9, 0.95, 1], weight: 0.34},
    {color: [1, 0.95, 0.86], weight: 0.22},
    {color: [1, 0.82, 0.62], weight: 0.14},
];

/** Sempre lo stesso cielo a ogni avvio: un generatore con seme fisso. */
function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Quanto è luminosa la Via Lattea in ogni punto della mappa: lì le stelle sono più fitte. */
function densityOf(glow: THREE.Texture): (u: number, v: number) => number {
    const width = 256;
    const height = 128;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", {willReadFrequently: true})!;
    context.drawImage(glow.image as CanvasImageSource, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    return (u, v) => {
        const i = (Math.min(Math.floor((1 - v) * height), height - 1) * width + Math.min(Math.floor(u * width), width - 1)) * 4;
        return Math.min((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 765 * 2.6, 1);
    };
}

/**
 * Le stelle sono punti disegnati alla risoluzione dello schermo: una foto del cielo ingrandita le mostrava
 * larghe e sfocate. `rotation` porta le direzioni del mondo in quelle della mappa della Via Lattea.
 */
export function createStars(glow: THREE.Texture, rotation: THREE.Matrix3, brightness: number): THREE.Points {
    const random = seeded(20261225);
    const density = densityOf(glow);
    const positions = new Float32Array(COUNT * 3);
    const colors = new Float32Array(COUNT * 3);
    const traits = new Float32Array(COUNT * 3);
    const toWorld = rotation.clone().transpose();
    const direction = new THREE.Vector3();

    for (let i = 0; i < COUNT; i++) {
        let y = 0;
        let turn = 0;
        // Si tira a caso finché il punto cade dove la mappa lo accetta.
        for (let attempt = 0; attempt < 40; attempt++) {
            y = random() * 2 - 1;
            turn = random() * 2 - 1;
            if (random() < FLOOR_DENSITY + density(turn / 2 + 0.5, Math.asin(y) / Math.PI + 0.5)) break;
        }
        const around = Math.sqrt(1 - y * y);
        direction.set(Math.sin(turn * Math.PI) * around, y, -Math.cos(turn * Math.PI) * around).applyMatrix3(toWorld);
        direction.toArray(positions, i * 3);

        // Per ogni stella brillante ce ne sono centinaia appena visibili.
        const flux = Math.pow(Math.max(random(), 1e-5), -0.62);
        let pick = random();
        const {color} = COLORS.find(entry => (pick -= entry.weight) <= 0) ?? COLORS[1];
        colors.set(color, i * 3);
        traits.set([Math.min(0.17 * flux, 1), 1.15 + Math.min(0.11 * flux, 1.9), random() * Math.PI * 2], i * 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aTraits", new THREE.BufferAttribute(traits, 3));
    const size = new THREE.Vector2();
    const material = new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
            attribute vec3 aColor;
            attribute vec3 aTraits; /* luminosità, grandezza, fase */
            uniform float uScale;
            uniform float uTime;
            uniform float uBrightness;
            varying vec3 vColor;
            varying float vGlow;
            varying float vReach;
            void main() {
                /* Solo la direzione: le stelle sono infinitamente lontane, spostarsi non le muove. */
                gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
                float shimmer = 1.0 + 0.16 * sin(uTime * (0.5 + aTraits.z * 0.25) + aTraits.z * 9.0);
                float size = aTraits.y * uScale;
                vGlow = smoothstep(0.75, 1.0, aTraits.x);
                gl_PointSize = size * mix(4.0, 11.0, vGlow);
                vReach = gl_PointSize / size;
                vColor = aColor * aTraits.x * shimmer * uBrightness;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            varying float vGlow;
            varying float vReach;
            void main() {
                float r = length(gl_PointCoord * 2.0 - 1.0);
                float core = r * vReach;
                float light = exp(-core * core * 1.1) + vGlow * 0.16 * exp(-r * 5.0) * max(1.0 - r, 0.0);
                gl_FragColor = vec4(vColor * light, 1.0);
            }
        `,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {uScale: {value: 1}, uTime: {value: 0}, uBrightness: {value: brightness}},
    });
    const stars = new THREE.Points(geometry, material);
    stars.frustumCulled = false;
    stars.renderOrder = -9;
    stars.onBeforeRender = renderer => {
        material.uniforms.uScale.value = Math.max(renderer.getDrawingBufferSize(size).y / 1080, 0.8);
    };
    return stars;
}
