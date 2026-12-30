import type {SoundTheme} from "../audio/themes.ts";

/** "Home", "File" oppure l'id di una sezione. Le sezioni si possono aggiungere, quindi non è un elenco chiuso. */
export type Page = string;

export const HOME_PAGE = "Home";
export const FILES_PAGE = "File";
export const SETTINGS_SECTION = "Impostazioni";
/** Le cartelle di questa bolla si mostrano come card con l'immagine. */
export const CARDS_SECTION = "Progetti";

export interface Section {
    /** Non cambia mai: i file restano legati alla bolla anche se la rinomini. */
    id: string;
    label: string;
    /** Chiave di un'icona del set in data/iconSet.ts. */
    icon: string;
    custom?: boolean;
}

export type IconStyle = "color" | "theme";

export type BubbleStyle = "aria" | "icona" | "tessera" | "disco" | "grafite" | "vetro";

export interface Settings {
    /** Aumenta quando un valore predefinito deve aggiornare anche chi ha già delle impostazioni. */
    version: number;
    wallpaper: string | null;
    /** Colore del tema, come il colore di evidenziazione di macOS. */
    accent: string;
    iconStyle: IconStyle;
    bubbleStyle: BubbleStyle;
    /** Velocità di rotazione automatica delle bolle, da 0 (ferme) a 1. */
    rotation: number;
    audio: {enabled: boolean; volume: number; theme?: SoundTheme; startup?: boolean};
    /** La prima è la bolla centrale. */
    sections: Section[];
    /** Bolle eliminate: servono solo a farle tornare se ripristini un loro file dal Cestino. */
    removedSections: Section[];
}

export type NodeKind = "folder" | "note" | "file" | "link";

export interface VaultNode {
    id: string;
    kind: NodeKind;
    name: string;
    section: string;
    parentId: string | null;
    mime?: string;
    size?: number;
    url?: string;
    createdAt: string;
    updatedAt: string;
    trashedAt?: string;
    /** Immagine incollata in una nota: appartiene alla nota e non compare tra i file. */
    attachmentOf?: string;
}

export interface VaultState {
    nodes: VaultNode[];
    settings: Settings | null;
    seeded?: string[];
}
