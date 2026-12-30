import * as THREE from "three";

/** Un pianeta pronto da mettere in scena, con ciò che gli serve per girare. */
export interface Planet {
    object: THREE.Object3D;
    update: (delta: number) => void;
}

const PLANET_VERTEX = /* glsl */ `
    varying vec2 vUv;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    void main() {
        vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

/*
 * I calcoli sono in luce lineare, con esposizione finale come una fotocamera: i continenti non si bruciano
 * e lungo il confine fra giorno e notte si accendono le città.
 */
const EARTH_FRAGMENT = /* glsl */ `
    uniform sampler2D uDay;
    uniform sampler2D uNight;
    uniform sampler2D uClouds;
    uniform vec3 uSun;
    uniform float uCloudShift;
    uniform float uGrain;
    varying vec2 vUv;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
    }
    float fbm(vec2 p) {
        return 0.55 * noise(p) + 0.3 * noise(p * 2.3 + 7.3) + 0.15 * noise(p * 5.1 + 1.7);
    }
    void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(cameraPosition - vWorld);
        float sun = dot(n, uSun);
        float direct = max(sun, 0.0);
        // Un rumore sfrangia il bordo delle nuvole: la mappa da sola, tanto ingrandita, sarebbe sfocata.
        float grain = uGrain > 0.0 ? mix(0.5, fbm(vUv * vec2(1300.0, 650.0)), uGrain) : 0.5;
        vec2 cloudUv = vUv + vec2(uCloudShift, 0.0) + (grain - 0.5) * 0.0016;
        float cover = smoothstep(0.16, 0.95, texture2D(uClouds, cloudUv).r * (0.72 + 0.56 * grain));
        float shade = smoothstep(0.2, 0.9, texture2D(uClouds, cloudUv + vec2(0.0016, 0.0008)).r);
        vec3 ground = pow(texture2D(uDay, vUv).rgb, vec3(2.2));
        float water = smoothstep(0.0, 0.05, ground.b - ground.r * 1.2);
        // Al tramonto la luce attraversa tanta aria e diventa calda.
        vec3 light = mix(vec3(1.5, 0.5, 0.18), vec3(1.0, 0.96, 0.9), smoothstep(0.0, 0.3, sun));
        vec3 color = ground * (light * direct * 2.1 * (1.0 - 0.5 * shade) + vec3(0.006, 0.012, 0.024));
        float glint = pow(max(dot(n, normalize(uSun + v)), 0.0), 70.0);
        color += light * glint * water * 0.55 * smoothstep(0.0, 0.2, sun);
        color = mix(color, light * (direct * 0.82 + 0.004) + vec3(0.003, 0.006, 0.012), cover * 0.92);
        vec3 cities = pow(texture2D(uNight, vUv).rgb, vec3(1.9)) * vec3(1.0, 0.66, 0.34);
        color += cities * 2.6 * smoothstep(0.1, -0.12, sun) * (1.0 - cover * 0.75);
        float edge = 1.0 - max(dot(n, v), 0.0);
        float air = smoothstep(-0.18, 0.4, sun);
        color += vec3(0.06, 0.2, 0.62) * (pow(edge, 3.0) * 1.25 + 0.035) * air;
        color = 1.0 - exp(-color * 1.55);
        gl_FragColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
    }
`;

const HALO_FRAGMENT = /* glsl */ `
    uniform vec3 uSun;
    uniform vec3 uTint;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(cameraPosition - vWorld);
        float edge = pow(max(-dot(n, v), 0.0), 2.2);
        float lit = smoothstep(-0.5, 0.5, dot(n, uSun));
        gl_FragColor = vec4(uTint * edge * lit, 1.0);
    }
`;

const SATURN_FRAGMENT = /* glsl */ `
    uniform sampler2D uMap;
    uniform sampler2D uRing;
    uniform vec3 uSun;
    uniform vec3 uAxis;
    uniform vec2 uRingSpan;
    varying vec2 vUv;
    varying vec3 vNormalW;
    varying vec3 vWorld;
    void main() {
        vec3 n = normalize(vNormalW);
        float sun = max(dot(n, uSun), 0.0);
        /* Da ogni punto si risale verso il Sole: se si attraversa il piano degli anelli, li' c'e' la loro ombra. */
        float travel = -dot(n, uAxis) / dot(uSun, uAxis);
        float reach = (length(n + travel * uSun) - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
        float shadow = travel > 0.0 && reach > 0.0 && reach < 1.0 ? texture2D(uRing, vec2(reach, 0.5)).a : 0.0;
        vec3 color = texture2D(uMap, vUv).rgb * (0.03 + 1.05 * pow(sun, 0.8) * (1.0 - 0.72 * shadow));
        /* Il bordo si scurisce, come in ogni pianeta gassoso visto da lontano. */
        color *= 0.62 + 0.38 * pow(max(dot(n, normalize(cameraPosition - vWorld)), 0.0), 0.6);
        gl_FragColor = vec4(color, 1.0);
    }
`;

const RING_VERTEX = /* glsl */ `
    varying float vRadius;
    varying vec3 vLocal;
    void main() {
        vLocal = position;
        vRadius = length(position.xy);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const RING_FRAGMENT = /* glsl */ `
    uniform sampler2D uMap;
    uniform vec3 uSunLocal;
    uniform float uInner;
    uniform float uOuter;
    varying float vRadius;
    varying vec3 vLocal;
    void main() {
        vec4 ring = texture2D(uMap, vec2((vRadius - uInner) / (uOuter - uInner), 0.5));
        /* L'ombra del pianeta: il punto dell'anello opposto al sole, entro il raggio del pianeta. */
        float along = dot(vLocal, uSunLocal);
        float side = length(vLocal - uSunLocal * along);
        float shadow = along < 0.0 ? smoothstep(0.9, 1.05, side) : 1.0;
        gl_FragColor = vec4(ring.rgb * ring.a * (0.12 + 0.95 * shadow), ring.a);
    }
`;

interface EarthPlace {
    center: THREE.Vector3;
    radius: number;
    /** Da che parte arriva il Sole. */
    sun: THREE.Vector3;
    /** Quale faccia mostra all'inizio. */
    turn: number;
    /** Lontano dal centro dello schermo la prospettiva stira una sfera in un uovo: true la riporta tonda. */
    round?: boolean;
    /** Vista da vicino il rumore dà dettaglio alle nuvole; da lontano farebbe solo sfarfallio. */
    grain: number;
}

/** Dove guarda la camera della sala, per correggere la prospettiva: vedi HubWorld. */
const VIEW_AXIS = new THREE.Vector3(0, 8.3, -28).normalize();

/** Schiaccia l'oggetto nella direzione che va dal centro dello schermo verso di lui, quanto la prospettiva lo allunga. */
function squash(object: THREE.Object3D): void {
    const sight = object.position.clone().normalize();
    const cos = sight.dot(VIEW_AXIS);
    const outward = sight.clone().sub(VIEW_AXIS.clone().multiplyScalar(cos)).normalize();
    // Tre assi perpendicolari fra loro, con il primo verso l'esterno.
    const x = outward.addScaledVector(sight, -outward.dot(sight)).normalize();
    const y = new THREE.Vector3().crossVectors(sight, x);
    const basis = new THREE.Matrix4().makeBasis(x, y, sight);
    const squeeze = basis.clone().multiply(new THREE.Matrix4().makeScale(cos, 1, 1)).multiply(basis.clone().invert());
    object.updateMatrix();
    object.matrix.multiply(squeeze);
    object.matrixAutoUpdate = false;
}

export function createEarth(textures: {day: THREE.Texture; night: THREE.Texture; clouds: THREE.Texture}, place: EarthPlace): Planet {
    const sun = place.sun.clone().normalize();
    const cloudShift = {value: 0};
    const geometry = new THREE.SphereGeometry(1, 96, 64);
    const earth = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        vertexShader: PLANET_VERTEX,
        fragmentShader: EARTH_FRAGMENT,
        uniforms: {
            uDay: {value: textures.day},
            uNight: {value: textures.night},
            uClouds: {value: textures.clouds},
            uSun: {value: sun},
            uCloudShift: cloudShift,
            uGrain: {value: place.grain},
        },
    }));
    earth.scale.setScalar(place.radius);
    earth.rotation.set(0.04, place.turn, 0);
    earth.renderOrder = -5;
    const halo = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        vertexShader: PLANET_VERTEX,
        fragmentShader: HALO_FRAGMENT,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {uSun: {value: sun}, uTint: {value: new THREE.Color(0.35, 0.62, 1)}},
    }));
    halo.scale.setScalar(place.radius * 1.035);
    const object = new THREE.Group();
    object.position.copy(place.center);
    object.add(earth, halo);
    if (place.round) squash(object);
    return {
        object,
        update: delta => {
            earth.rotation.y += 0.0015 * delta;
            cloudShift.value = (cloudShift.value - 0.0009 * delta) % 1;
        },
    };
}

export function createSaturn(map: THREE.Texture, ringMap: THREE.Texture): Planet {
    const sun = new THREE.Vector3(-0.7, 0.3, 0.65).normalize();
    const planet = new THREE.Group();
    planet.position.set(250, 215, -760);
    planet.scale.setScalar(210);
    planet.rotation.set(0.46, 0.5, -0.32);
    const inner = 1.24;
    const outer = 2.27;
    // Gli anelli si vedono quasi di taglio: senza versioni ridotte della texture i solchi diventano puntini.
    ringMap.generateMipmaps = true;
    ringMap.minFilter = THREE.LinearMipmapLinearFilter;
    ringMap.anisotropy = 16;
    ringMap.needsUpdate = true;
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({
        vertexShader: PLANET_VERTEX,
        fragmentShader: SATURN_FRAGMENT,
        uniforms: {
            uMap: {value: map},
            uRing: {value: ringMap},
            uSun: {value: sun},
            uAxis: {value: new THREE.Vector3(0, 1, 0).applyQuaternion(planet.quaternion)},
            uRingSpan: {value: new THREE.Vector2(inner, outer)},
        },
    }));
    planet.updateMatrixWorld(true);
    // L'anello sta sul piano XY della geometria: si porta sull'equatore del pianeta (asse Y), e il Sole con lui.
    const sunLocal = sun.clone()
        .applyMatrix4(new THREE.Matrix4().extractRotation(planet.matrixWorld).invert())
        .normalize()
        .applyAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const rings = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 160, 1), new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX,
        fragmentShader: RING_FRAGMENT,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: {uMap: {value: ringMap}, uSunLocal: {value: sunLocal}, uInner: {value: inner}, uOuter: {value: outer}},
    }));
    rings.rotation.x = -Math.PI / 2;
    planet.add(body, rings);
    return {object: planet, update: delta => { body.rotation.y += 0.01 * delta; }};
}
