import * as THREE from "three";

// La scena lavora direttamente nei colori dello schermo: niente conversioni, né nei colori né negli shader.
THREE.ColorManagement.enabled = false;

/** Colore del tema: lo stesso oggetto è condiviso da bolle, pavimento e icone. */
export const themeColor = new THREE.Color(0x45bdf0);

/** Quanto è buia la sala, da 0 a 1: la imposta la scena, la leggono pavimento e bolle. */
export const darkness = {value: 0};
