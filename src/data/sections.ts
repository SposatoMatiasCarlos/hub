import {SETTINGS_SECTION, type BubbleStyle, type Section, type Settings, type VaultNode} from "../model/model.ts";

const DEFAULT_ICONS: Record<string, string> = {
    Agenda: "hub-calendario",
    Progetti: "hub-progetti",
    Studio: "hub-studio",
    Finanza: "hub-finanza",
    Salute: "hub-bracciale",
    [SETTINGS_SECTION]: "hub-impostazioni",
    Casa: "hub-casa",
    Documenti: "hub-documenti",
    Tasse: "hub-tasse",
};

/** Le icone di partenza fino alla versione 4: solo chi ha ancora queste passa alle nuove, una scelta fatta a mano resta. */
const OLD_DEFAULTS: Record<string, string> = {
    Agenda: "tear-off-calendar",
    Progetti: "rocket",
    Studio: "graduation-cap",
    Finanza: "money-bag",
    Salute: "red-heart",
    [SETTINGS_SECTION]: "gear",
    Casa: "house-with-garden",
    Documenti: "file-folder",
    Tasse: "balance-scale",
};

/** La prima è la bolla centrale; le altre seguono in giro partendo dal basso. */
const DEFAULT_SECTIONS: Section[] = ["Agenda", "Progetti", "Studio", "Finanza", "Salute", SETTINGS_SECTION, "Casa", "Documenti", "Tasse"]
    .map(id => ({id, label: id, icon: DEFAULT_ICONS[id]}));

export const SETTINGS_VERSION = 7;
export const CUSTOM_DEFAULT_ICON = "hub-stella";
export const MAX_BUBBLES = 14;

/** Gli stili fra cui scegliere nelle impostazioni; le anteprime sono foto della home, in public/scenes. */
export const BUBBLE_STYLES: {style: BubbleStyle; label: string}[] = [
    {style: "aria", label: "Bolle d'aria"},
    {style: "icona", label: "Solo icone"},
    {style: "tessera", label: "Tessere bianche"},
    {style: "disco", label: "Dischi bianchi"},
    {style: "grafite", label: "Grafite"},
    {style: "vetro", label: "Vetro opaco"},
];

export const DEFAULT_SETTINGS: Settings = {
    version: SETTINGS_VERSION,
    wallpaper: null,
    accent: "#45bdf0",
    iconStyle: "color",
    bubbleStyle: "icona",
    rotation: 0.2,
    audio: {enabled: true, volume: 0.6},
    sections: DEFAULT_SECTIONS,
    removedSections: [],
};

/** Icone dell'hub rifatte con un altro soggetto: la vecchia immagine non esiste più. */
const REPLACED_ICONS: Record<string, string> = {"hub-cuore": "hub-bracciale"};

/** Le versioni precedenti avevano le bolle nascoste e il solo colore delle icone. */
type SavedSection = Section & {hidden?: boolean};
type SavedSettings = Omit<Settings, "sections"> & {sections: SavedSection[]; iconColor?: string};

/** Aggiorna le impostazioni salvate senza mai riportare in vita una bolla eliminata. */
export function mergeSettings(saved: SavedSettings | null, nodes: VaultNode[]): Settings {
    if (!saved) return DEFAULT_SETTINGS;
    const version = saved.version ?? 0;
    const iconOf = (id: string, icon: string): string => {
        if (version < 4) return DEFAULT_ICONS[id] ?? CUSTOM_DEFAULT_ICON;
        if (version < 5 && icon === OLD_DEFAULTS[id]) return DEFAULT_ICONS[id];
        return REPLACED_ICONS[icon] ?? icon;
    };
    const hasContent = (id: string) => nodes.some(node => node.section === id && !node.trashedAt && !node.attachmentOf);

    const sections = saved.sections
        // Una bolla nascosta senza contenuto era già stata tolta; con dei file resta, per non perderli di vista.
        .filter(section => !section.hidden || hasContent(section.id))
        .map(({id, label, icon, custom}) => ({
            id,
            label,
            icon: iconOf(id, icon),
            ...(custom ? {custom} : {}),
        }));

    return {
        ...DEFAULT_SETTINGS,
        // Dalla versione 7 il cursore del volume segue l'orecchio: quello salvato prima si converte, a parità di suono.
        audio: saved.audio ? {...saved.audio, volume: version < 7 ? Math.sqrt(saved.audio.volume) : saved.audio.volume} : DEFAULT_SETTINGS.audio,
        accent: saved.accent ?? saved.iconColor ?? DEFAULT_SETTINGS.accent,
        iconStyle: saved.iconStyle ?? DEFAULT_SETTINGS.iconStyle,
        bubbleStyle: saved.bubbleStyle ?? DEFAULT_SETTINGS.bubbleStyle,
        rotation: saved.rotation ?? DEFAULT_SETTINGS.rotation,
        // Dalla versione 3 i video sono veri 4K: chi aveva quelli vecchi passa al nuovo, una volta sola.
        wallpaper: version >= 3 ? saved.wallpaper : DEFAULT_SETTINGS.wallpaper,
        sections,
        removedSections: (saved.removedSections ?? []).map(section => ({...section, icon: iconOf(section.id, section.icon)})),
    };
}
