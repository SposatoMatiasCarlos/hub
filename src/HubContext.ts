import {createContext, useContext} from "react";
import type {Settings, VaultNode} from "./model/model.ts";
import type {HubWorld} from "./three/HubWorld.ts";

/** Copia e taglia valgono in tutto l'hub: si può incollare in un'altra bolla. */
export interface FileClipboard {
    mode: "copy" | "cut";
    ids: string[];
}

export interface Hub {
    world: HubWorld | null;
    settings: Settings;
    updateSettings: (change: (current: Settings) => Settings) => void;
    nodes: VaultNode[];
    setNodes: (change: (current: VaultNode[]) => VaultNode[]) => void;
    clipboard: FileClipboard | null;
    setClipboard: (clipboard: FileClipboard | null) => void;
}

export const HubContext = createContext<Hub | null>(null);

export function useHub(): Hub {
    return useContext(HubContext)!;
}
