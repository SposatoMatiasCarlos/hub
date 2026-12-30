import {getAppData, putAppData, wallpaperUrl} from "../api/vault.ts";

/*
 * Le anteprime degli sfondi sono piccole immagini salvate, non i video veri:
 * caricare e posizionare otto video insieme era ciò che faceva scattare le Impostazioni.
 */
const KEY = "wallpaper-thumbs";
const WIDTH = 320;
const HEIGHT = 200;
const SEEK_SECONDS = 4;
const TIMEOUT_MS = 20000;

export type WallpaperThumbs = Record<string, string>;

const drawn = (source: CanvasImageSource, width: number, height: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const scale = Math.max(WIDTH / width, HEIGHT / height);
    canvas.getContext("2d")!.drawImage(source, (WIDTH - width * scale) / 2, (HEIGHT - height * scale) / 2, width * scale, height * scale);
    return canvas.toDataURL("image/jpeg", 0.74);
};

function videoThumb(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const video = document.createElement("video");
        const finish = (result: string | null) => {
            window.clearTimeout(timer);
            video.removeAttribute("src");
            video.load();
            if (result) resolve(result);
            else reject(new Error(`Anteprima non riuscita: ${url}`));
        };
        const timer = window.setTimeout(() => finish(null), TIMEOUT_MS);
        video.muted = true;
        video.preload = "auto";
        video.addEventListener("loadedmetadata", () => { video.currentTime = Math.min(SEEK_SECONDS, video.duration / 2); }, {once: true});
        video.addEventListener("seeked", () => finish(drawn(video, video.videoWidth, video.videoHeight)), {once: true});
        video.addEventListener("error", () => finish(null), {once: true});
        video.src = url;
    });
}

function imageThumb(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(drawn(image, image.naturalWidth, image.naturalHeight));
        image.onerror = () => reject(new Error(`Anteprima non riuscita: ${url}`));
        image.src = url;
    });
}

/** Legge le anteprime salvate e crea, una alla volta, quelle che mancano. `shouldStop` interrompe se la finestra si chiude. */
export async function loadWallpaperThumbs(names: string[], onChange: (thumbs: WallpaperThumbs) => void, shouldStop: () => boolean, delayMs: number): Promise<void> {
    const thumbs: WallpaperThumbs = (await getAppData<WallpaperThumbs>(KEY)) ?? {};
    if (shouldStop()) return;
    onChange({...thumbs});
    const missing = names.filter(name => !thumbs[name]);
    if (missing.length === 0) return;
    // Mai durante l'apertura della finestra.
    await new Promise(resolve => window.setTimeout(resolve, delayMs));
    for (const name of missing) {
        if (shouldStop()) return;
        const url = wallpaperUrl(name);
        try {
            thumbs[name] = await (/\.(mp4|webm)$/i.test(name) ? videoThumb(url) : imageThumb(url));
        } catch (err) {
            console.error(err);
            continue;
        }
        if (shouldStop()) return;
        onChange({...thumbs});
        await putAppData(KEY, thumbs);
    }
}
