import {wallpaperUrl} from "../api/vault.ts";
import type {BackdropSpec} from "../three/backdrop.ts";
import type {Mood} from "../three/look.ts";

type World = "earth" | "moon" | "saturn" | "mars";

/** Il cielo è lo sfondo di chi non ne ha scelto uno: nelle impostazioni è `null`. */
export const SCENES: {id: `scene:${World}` | null; label: string; thumb: string}[] = [
    {id: null, label: "Cielo aperto", thumb: "/scenes/thumb-sky.jpg"},
    {id: "scene:earth", label: "Orbita terrestre", thumb: "/scenes/thumb-earth.jpg"},
    {id: "scene:moon", label: "Valle lunare", thumb: "/scenes/thumb-moon.jpg"},
    {id: "scene:saturn", label: "Anelli di Saturno", thumb: "/scenes/thumb-saturn.jpg"},
    {id: "scene:mars", label: "Marte", thumb: "/scenes/thumb-mars.jpg"},
];

/** Gli sfondi forniti con l'hub. Un video aggiunto da te prende una luce neutra: i riflessi d'acqua sono solo per l'acqua. */
const MOODS: Record<string, Mood> = {
    "anemoni": "water",
    "banco-di-pesci": "water",
    "reef-tropicale": "water",
    "foresta-autunno": "golden",
    "bosco-al-mattino": "day",
    "alpi": "day",
    "tokyo-di-notte": "night",
    "dune-al-tramonto": "golden",
    "aurora-boreale": "night",
    "aurora-alle-lofoten": "night",
    "alba-sopra-le-nuvole": "golden",
    "vetta-tra-le-nuvole": "day",
    "tre-cime-di-lavaredo": "day",
    "lago-alpino": "day",
    "dolomiti": "day",
    "tartaruga-marina": "water",
    "metropoli-di-notte": "night",
};

const moodOf = (name: string): Mood => MOODS[name.replace(/\.[a-z0-9]+$/i, "")] ?? "day";

/** Il nome nelle Impostazioni, quando quello del file perderebbe le maiuscole dei nomi propri. */
export const WALLPAPER_LABELS: Record<string, string> = {
    "aurora-alle-lofoten": "Aurora alle Lofoten",
    "tre-cime-di-lavaredo": "Tre Cime di Lavaredo",
    "tokyo-di-notte": "Tokyo di notte",
};

/** Su uno schermo oltre il 1440p si chiede l'originale in 4K, altrimenti la versione più leggera. */
function videoUrl(name: string): string {
    const pixels = Math.max(window.screen.width, window.screen.height) * window.devicePixelRatio;
    return pixels > 2800 ? `${wallpaperUrl(name)}?hd` : wallpaperUrl(name);
}

export function backdropOf(wallpaper: string | null): BackdropSpec {
    if (!wallpaper) return {type: "sky"};
    if (SCENES.some(scene => scene.id === wallpaper)) return {type: wallpaper.slice("scene:".length) as World};
    if (/\.(mp4|webm)$/i.test(wallpaper)) return {type: "video", url: videoUrl(wallpaper), mood: moodOf(wallpaper)};
    return {type: "image", url: wallpaperUrl(wallpaper), mood: moodOf(wallpaper)};
}
