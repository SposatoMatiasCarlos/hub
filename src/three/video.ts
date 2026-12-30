import * as THREE from "three";

const CROSSFADE_SECONDS = 1.2;

/** Al massimo 30 aggiornamenti al secondo: anche con un video a 60 fotogrammi, attraverso il vetro non cambia niente. */
class CappedVideoTexture extends THREE.VideoTexture {
    private lastUpload = 0;
    held = false;

    override set needsUpdate(value: boolean) {
        if (!value || this.held) return;
        const now = performance.now();
        if (now - this.lastUpload < 30) return;
        this.lastUpload = now;
        super.needsUpdate = value;
    }
}

/** Due lettori per chiudere il ciclo in dissolvenza; decodificano insieme solo durante la dissolvenza. */
export class VideoLoop {
    readonly players: HTMLVideoElement[] = [];
    readonly textures: CappedVideoTexture[] = [];
    private active = 0;
    private fade = -1;

    constructor(url: string, onFirstFrame: (frame: HTMLVideoElement) => void, onError: () => void) {
        for (let i = 0; i < 2; i++) {
            const video = document.createElement("video");
            video.src = url;
            video.muted = true;
            video.playsInline = true;
            video.preload = i === 0 ? "auto" : "metadata";
            video.addEventListener("error", onError);
            const texture = new CappedVideoTexture(video);
            texture.colorSpace = THREE.NoColorSpace;
            texture.generateMipmaps = false;
            texture.minFilter = THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter;
            this.players.push(video);
            this.textures.push(texture);
        }
        const first = this.players[0];
        first.addEventListener("playing", () => onFirstFrame(first), {once: true});
        void first.play().catch(() => undefined);
    }

    setPaused(paused: boolean): void {
        this.players.forEach((video, i) => {
            if (paused) video.pause();
            else if (i === this.active || this.fade >= 0) void video.play().catch(() => undefined);
        });
    }

    /** Restituisce quanto del lettore successivo si vede. */
    update(delta: number): {current: THREE.Texture; next: THREE.Texture; mix: number} {
        const current = this.players[this.active];
        const next = this.players[1 - this.active];
        const remaining = current.duration - current.currentTime;
        if (this.fade < 0 && Number.isFinite(remaining) && remaining < CROSSFADE_SECONDS && !current.paused) {
            this.fade = 0;
            next.currentTime = 0;
            void next.play().catch(() => undefined);
        }
        if (this.fade >= 0) {
            this.fade += delta / CROSSFADE_SECONDS;
            if (this.fade >= 1) {
                this.fade = -1;
                current.pause();
                current.currentTime = 0;
                this.active = 1 - this.active;
                return {current: this.textures[this.active], next: this.textures[1 - this.active], mix: 0};
            }
        }
        return {current: this.textures[this.active], next: this.textures[1 - this.active], mix: Math.max(this.fade, 0)};
    }

    dispose(): void {
        this.players.forEach(video => {
            video.pause();
            video.removeAttribute("src");
            video.load();
        });
        this.textures.forEach(texture => texture.dispose());
    }
}
