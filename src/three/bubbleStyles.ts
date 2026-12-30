import type {BubbleStyle} from "../model/model.ts";

/*
 * Gli stili delle bolle, scelti nelle impostazioni. Ognuno è fatto di due parti: il corpo, che calcola lo shader, e la
 * faccia (icona e nome), dipinta una volta sola su una tela. Tutte le misure sono in raggi della bolla.
 */

/** Fin dove arriva la faccia: un po' oltre il bordo, perché il nome sotto un'icona senza bolla sporge. */
export const FACE_REACH = 1.2;
/** Fin dove arriva il quadrato su cui si disegna: deve contenere anche l'ombra morbida. */
export const QUAD_REACH = 1.5;

interface Shadow {
    color: string;
    blur: number;
    drop: number;
}

export interface FaceLook {
    /** `y` va verso il basso, dal centro della bolla. */
    icon: {size: number; y: number; shadow: Shadow};
    name: {
        size: number;
        y: number;
        maxWidth: number;
        color: string;
        /** Una targhetta bianca dietro il nome. */
        pill?: boolean;
        /** Aloni che staccano il nome da ciò che gli sta dietro, dal più largo al più stretto. */
        halo?: Shadow[];
    };
}

const INK = "#151a23";
const SOFT_SHADOW: Shadow = {color: "rgba(20, 30, 60, 0.3)", blur: 0.13, drop: 0.075};

const onDisc = (color: string, shadow = SOFT_SHADOW, halo?: Shadow[]): FaceLook => ({
    icon: {size: 1.12, y: -0.16, shadow},
    name: {size: 0.18, y: 0.59, maxWidth: 1.26, color, halo},
});

/** Un nome senza niente sotto può finire su una nuvola come sul cielo nero: l'alone fa da fondo ovunque. */
const around = (color: string, drop: number): Shadow[] => [0.26, 0.16, 0.16, 0.07, 0.04].map(blur => ({color, blur, drop}));

/** Tutto ciò che gli shader hanno in comune. I colori sono già moltiplicati per la loro opacità: gli strati si sovrappongono senza aloni. */
const COMMON = /* glsl */ `
    uniform sampler2D uIcon;
    uniform float uHasIcon;
    uniform float uFade;
    uniform float uHover;
    uniform float uTime;
    uniform float uPhase;
    uniform float uRoll;
    uniform vec2 uSway;
    uniform vec3 uAccent;
    uniform float uDeep;
    varying vec2 vP;

    vec4 over(vec4 top, vec4 under) {
        return top + under * (1.0 - top.a);
    }

    vec4 layer(vec3 color, float amount) {
        return vec4(color * amount, amount);
    }

    /* Il tremolio di quando si modificano le bolle. */
    vec2 turn(vec2 p) {
        float c = cos(uRoll);
        float s = sin(uRoll);
        return mat2(c, s, -s, c) * p;
    }

    vec4 face(vec2 p) {
        vec2 uv = p / ${(FACE_REACH * 2).toFixed(2)} + 0.5;
        vec2 inside = step(abs(uv - 0.5), vec2(0.5));
        /* Un filo più nitido del normale: il nome resta leggibile anche nelle bolle piccole. */
        return texture2D(uIcon, uv, -0.6) * uHasIcon * inside.x * inside.y;
    }

    /* Quanto un punto è dentro una forma, data la distanza dal suo bordo. */
    float cover(float gap) {
        return 1.0 - smoothstep(-0.7, 0.7, gap / fwidth(gap));
    }

    /* L'ombra portata: la stessa forma, spostata in basso e sfumata. */
    vec4 dropShadow(float gap) {
        return layer(vec3(0.012, 0.031, 0.1), smoothstep(0.34, -0.34, gap) * (0.38 + uHover * 0.08));
    }
    const vec2 DROP = vec2(0.0, 0.15);
    const float DISC = 0.96;
`;

const ARIA = /* glsl */ `
    vec4 paint() {
        float r = length(vP);
        float edge = fwidth(r) * 1.4;
        float mask = 1.0 - smoothstep(1.0 - edge, 1.0, r);
        if (mask <= 0.0) discard;
        vec3 n = vec3(vP, sqrt(1.0 - min(dot(vP, vP), 1.0)));
        float facing = n.z;
        float fresnel = pow(1.0 - facing, 2.6);

        /* Il corpo: un velo chiaro attraverso cui si vede ciò che sta dietro, più denso al centro per leggere l'icona. */
        vec3 milk = mix(vec3(0.95, 0.975, 1.0), uAccent, 0.08);
        /* Davanti a una scena buia si accende: perla al centro, azzurro verso il bordo. */
        float body = mix(0.34, 0.72, smoothstep(0.1, 0.95, facing));
        vec3 pearl = mix(vec3(0.6, 0.76, 1.0), milk, smoothstep(0.12, 0.8, facing));
        vec4 color = vec4(mix(milk * 1.12, pearl * 1.36, uDeep) * body, body * mix(0.82, 0.9, uDeep));
        color = over(layer(vec3(1.0), smoothstep(0.05, -0.85, n.y) * smoothstep(0.1, 0.8, facing) * 0.34), color);
        /* L'icona ondeggia appena, come sospesa nell'acqua. */
        color = over(face(turn(vP) + uSway * (0.4 + 0.6 * facing)), color);

        /* La pelle lucida: bordo chiaro, un'ombra di iridescenza, mezzaluna alta. */
        color = over(layer(mix(uAccent, vec3(1.0), 0.6), smoothstep(0.02, 0.85, fresnel) * 0.86), color);
        float film = facing * 3.2 + sin(n.x * 5.0 + uTime * 0.35 + uPhase) * 0.12 + uPhase;
        vec3 thinFilm = 0.6 + 0.4 * cos(6.28318 * (film * vec3(1.0, 1.08, 1.2) + vec3(0.0, 0.33, 0.62)));
        color = over(layer(thinFilm, smoothstep(0.7, 0.2, facing) * smoothstep(0.02, 0.3, facing) * (0.1 + uHover * 0.12)), color);
        vec2 top = (n.xy - vec2(0.0, 0.66)) * vec2(1.15, 3.2);
        color = over(layer(vec3(1.0), smoothstep(0.76, 0.62, length(top)) * mix(0.1, 0.62, smoothstep(0.42, 0.93, n.y))), color);
        color = over(layer(mix(vec3(1.0), uAccent, 0.2), smoothstep(0.72, 0.97, length(n.xy)) * smoothstep(-0.1, -0.8, n.y) * 0.6), color);
        return color * mask;
    }
`;

const ICONA = /* glsl */ `
    vec4 paint() {
        return face(turn(vP));
    }
`;

const TESSERA = /* glsl */ `
    float tile(vec2 p) {
        vec2 q = abs(p) - 0.81 + 0.405;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.405;
    }
    vec4 paint() {
        vec2 p = turn(vP);
        vec3 paper = mix(vec3(0.925, 0.937, 0.96), vec3(1.0), smoothstep(-0.81, 0.81, p.y));
        vec4 color = over(layer(paper, cover(tile(p))), dropShadow(tile(p + DROP)));
        return over(face(p), color);
    }
`;

const DISCO = /* glsl */ `
    vec4 paint() {
        vec4 color = over(layer(vec3(0.984, 0.988, 0.996), cover(length(vP) - DISC)), dropShadow(length(vP + DROP) - DISC));
        return over(face(turn(vP)), color);
    }
`;

const GRAFITE = /* glsl */ `
    vec4 paint() {
        float r = length(vP);
        float far = clamp(length(vP - vec2(-0.24, 0.5)) / 1.5, 0.0, 1.0);
        vec3 stone = mix(vec3(0.29, 0.325, 0.408), vec3(0.165, 0.192, 0.259), smoothstep(0.0, 0.55, far));
        stone = mix(stone, vec3(0.086, 0.106, 0.157), smoothstep(0.45, 1.0, far));
        /* Un filo di luce sul bordo: davanti allo spazio nero il disco non deve sparire. */
        float line = 1.0 - smoothstep(0.5, 1.6, abs(r - DISC + 1.5 * fwidth(r)) / fwidth(r));
        stone += line * mix(0.07, 0.2, smoothstep(-0.9, 0.9, vP.y));
        vec4 color = over(layer(stone, cover(r - DISC)), dropShadow(length(vP + DROP) - DISC));
        return over(face(turn(vP)), color);
    }
`;

const VETRO = /* glsl */ `
    uniform sampler2D uScene;
    uniform vec2 uScreen;

    /* Lo sfondo già disegnato, riletto sfocato: pochi punti a spirale presi da una copia già rimpicciolita. */
    vec3 frosted() {
        float spread = min(0.46 / fwidth(vP.x), uScreen.y * 0.1);
        float level = log2(max(spread * 0.34, 1.0));
        vec3 sum = vec3(0.0);
        float total = 0.0;
        for (int i = 0; i < 18; i++) {
            float reach = sqrt((float(i) + 0.5) / 18.0);
            float angle = float(i) * 2.39996;
            float weight = exp(-2.0 * reach * reach);
            sum += textureLod(uScene, (gl_FragCoord.xy + vec2(cos(angle), sin(angle)) * reach * spread) / uScreen, level).rgb * weight;
            total += weight;
        }
        vec3 color = sum / total;
        return max(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.35), 0.0);
    }

    vec4 paint() {
        float r = length(vP);
        vec3 glass = mix(frosted(), mix(vec3(1.0), vec3(0.87, 0.91, 1.0), uDeep), mix(0.5, 0.34, uDeep) + uHover * 0.06);
        float line = 1.0 - smoothstep(0.6, 1.8, abs(r - DISC + 1.4 * fwidth(r)) / fwidth(r));
        glass = mix(glass, vec3(1.0), line * 0.6);
        vec4 color = over(layer(glass, cover(r - DISC)), dropShadow(length(vP + DROP) - DISC));
        return over(face(turn(vP)), color);
    }
`;

const shader = (paint: string) => `${COMMON}${paint}
    void main() {
        gl_FragColor = paint() * uFade;
    }
`;

interface StyleLook {
    fragment: string;
    /** I nomi scritti direttamente sulla scena cambiano colore quando è buia. */
    face: (dark: boolean) => FaceLook;
}

export const BUBBLE_LOOKS: Record<BubbleStyle, StyleLook> = {
    aria: {
        fragment: shader(ARIA),
        face: () => ({
            icon: {size: 1.12, y: -0.17, shadow: {color: "rgba(5, 25, 55, 0.34)", blur: 0.063, drop: 0.031}},
            name: {size: 0.18, y: 0.6, maxWidth: 1.44, color: INK, pill: true},
        }),
    },
    icona: {
        fragment: shader(ICONA),
        face: dark => ({
            icon: {size: 1.5, y: -0.16, shadow: {color: "rgba(2, 8, 28, 0.45)", blur: 0.18, drop: 0.1}},
            name: {
                size: 0.23,
                y: 0.82,
                maxWidth: 2.2,
                color: dark ? "#ffffff" : "#16223c",
                halo: dark ? around("rgba(0, 4, 20, 0.85)", 0.01) : around("rgba(255, 255, 255, 0.8)", 0),
            },
        }),
    },
    tessera: {
        fragment: shader(TESSERA),
        face: () => ({
            icon: {size: 1, y: -0.15, shadow: SOFT_SHADOW},
            name: {size: 0.19, y: 0.57, maxWidth: 1.4, color: INK},
        }),
    },
    disco: {fragment: shader(DISCO), face: () => onDisc(INK)},
    grafite: {fragment: shader(GRAFITE), face: () => onDisc("#f3f6fb", {...SOFT_SHADOW, color: "rgba(0, 0, 0, 0.5)"})},
    vetro: {
        fragment: shader(VETRO),
        face: dark => dark ? onDisc("#ffffff", SOFT_SHADOW, [{color: "rgba(0, 6, 24, 0.55)", blur: 0.095, drop: 0.011}]) : onDisc(INK),
    },
};
