import * as THREE from "three";

/** La copia dello sfondo da cui le bolle di vetro opaco leggono ciò che hanno dietro. */
export const sceneCopy = {
    texture: {value: null as THREE.FramebufferTexture | null},
    screen: {value: new THREE.Vector2(1, 1)},
};

const size = new THREE.Vector2();

/** Copia sulla scheda video ciò che è stato disegnato finora, con le sue versioni rimpicciolite: sfocare diventa quasi gratis. */
export function copyScene(renderer: THREE.WebGLRenderer): void {
    renderer.getDrawingBufferSize(size);
    let texture = sceneCopy.texture.value;
    if (!texture || texture.image.width !== size.x || texture.image.height !== size.y) {
        texture?.dispose();
        texture = new THREE.FramebufferTexture(size.x, size.y);
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        sceneCopy.texture.value = texture;
        sceneCopy.screen.value.copy(size);
    }
    renderer.copyFramebufferToTexture(texture);
    // three crea le versioni rimpicciolite solo quando alloca la texture: qui il contenuto cambia a ogni fotogramma.
    const gl = renderer.getContext();
    const {__webglTexture: handle} = renderer.properties.get(texture) as {__webglTexture: WebGLTexture};
    renderer.state.bindTexture(gl.TEXTURE_2D, handle);
    gl.generateMipmap(gl.TEXTURE_2D);
    renderer.state.unbindTexture();
}

export function disposeSceneCopy(): void {
    sceneCopy.texture.value?.dispose();
    sceneCopy.texture.value = null;
}
