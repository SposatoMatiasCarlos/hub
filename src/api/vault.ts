import type {Settings, VaultNode, VaultState} from "../model/model.ts";

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url, {...init, headers: {"X-Hub": "1", ...init.headers}});
    if (!res.ok) {
        const body = await res.json().catch(() => null) as {error?: string} | null;
        throw new Error(body?.error ?? `Errore ${res.status}`);
    }
    return res.json() as Promise<T>;
}

/** Con `keepalive` la richiesta arriva anche se la pagina si sta chiudendo: il browser lo permette fino a 64 KB. */
function sendJson<T>(url: string, method: string, body: unknown, keepalive = false): Promise<T> {
    const text = JSON.stringify(body);
    return request<T>(url, {method, body: text, headers: {"Content-Type": "application/json"}, keepalive: keepalive && new Blob([text]).size < 60000});
}

export const fileUrl = (id: string) => `/api/files/${id}`;
export const downloadUrl = (id: string) => `/api/files/${id}?download`;
export const wallpaperUrl = (name: string) => `/api/wallpapers/${encodeURIComponent(name)}`;
export const siteIconUrl = (site: string) => `/api/site-icon?url=${encodeURIComponent(site)}`;

export const getState = () => request<VaultState>("/api/state");
export const putSettings = (settings: Settings) => sendJson<Settings>("/api/settings", "PUT", settings);

interface NewNode {
    kind: "folder" | "note" | "link";
    name: string;
    section: string;
    parentId: string | null;
    url?: string;
}

export const createNode = (node: NewNode) => sendJson<VaultNode>("/api/nodes", "POST", node);

export const patchNode = (id: string, patch: {name?: string}) =>
    sendJson<VaultNode>(`/api/nodes/${id}`, "PATCH", patch);

export interface BatchResult {
    ids: string[];
    nodes: VaultNode[];
}

export type BatchRequest =
    | {op: "copy" | "move"; ids: string[]; parentId: string | null; section: string}
    | {op: "trash" | "restore" | "delete"; ids: string[]};

export const runBatch = (batch: BatchRequest) => sendJson<BatchResult>("/api/nodes/batch", "POST", batch);

export const openWithSystem = (id: string) => request<{ok: boolean}>(`/api/files/${id}/open`, {method: "POST"});

export function uploadFile(file: File, section: string, parentId: string | null, attachmentOf?: string): Promise<VaultNode> {
    const query = new URLSearchParams({name: file.name || "immagine.png", section});
    if (parentId) query.set("parentId", parentId);
    if (attachmentOf) query.set("attachmentOf", attachmentOf);
    return request<VaultNode>(`/api/files?${query}`, {
        method: "PUT",
        body: file,
        headers: {"Content-Type": file.type || "application/octet-stream"},
    });
}

export const getNote = <T>(id: string) => request<T | null>(`/api/notes/${id}`);
export const putNote = (id: string, document: unknown, keepalive = false) =>
    sendJson<{ok: boolean}>(`/api/notes/${id}`, "PUT", document, keepalive);

export const getWallpapers = () => request<string[]>("/api/wallpapers");
export const uploadWallpaper = (file: File) =>
    request<{name: string}>(wallpaperUrl(file.name.replace(/[^\w. -]/g, "_")), {method: "PUT", body: file});

export const getAppData = <T>(key: string) => request<T | null>(`/api/data/${key}`);
export const putAppData = (key: string, document: unknown, closing = false) => sendJson<{ok: boolean}>(`/api/data/${key}`, "PUT", document, closing);

export interface FxRates {
    date: string;
    rates: Record<string, number>;
}

export const getFxRates = () => request<FxRates | null>("/api/fx");

export type AssetClass = "liquidita" | "azioni" | "etf" | "azioni-etf" | "obbligazioni" | "crypto" | "materie" | "fondi" | "derivati" | "altro";

export interface Holding {
    name: string;
    symbol?: string;
    assetClass: AssetClass;
    /** Nella valuta del conto. */
    value: number;
}

export interface SyncResult {
    value: number;
    currency: string;
    date: string;
    history: {date: string; value: number}[];
    holdings?: Holding[];
}

export interface CloudRow {
    key: string;
    time: number;
    value: string;
    tag?: string;
}

export interface CloudData {
    sport: CloudRow[];
    daily: CloudRow[];
    fitness: CloudRow[];
    skipped: number;
    region: string;
    curves: {read: number; failed: number; pending: number};
}

export const getXiaomiStatus = () => request<{connected: boolean; login: {state: "waiting" | "error"; message?: string; url?: string} | null}>("/api/xiaomi");
export const startXiaomiLogin = () => request<{loginUrl: string}>("/api/xiaomi/login", {method: "POST"});
export const disconnectXiaomi = () => request<{ok: boolean}>("/api/xiaomi", {method: "DELETE"});
export const syncXiaomi = (since: number | null) => sendJson<CloudData>("/api/xiaomi/sync", "POST", {since});

export type ConnectorName = "ibkr" | "etoro";

export const getConnectors = () => request<Record<ConnectorName, boolean>>("/api/connectors");
export const saveConnector = (name: ConnectorName, secrets: Record<string, string>) => sendJson<{ok: boolean}>(`/api/connectors/${name}`, "PUT", secrets);
export const removeConnector = (name: ConnectorName) => request<{ok: boolean}>(`/api/connectors/${name}`, {method: "DELETE"});
export const syncConnector = (name: ConnectorName) => request<SyncResult>(`/api/connectors/${name}/sync`, {method: "POST"});
