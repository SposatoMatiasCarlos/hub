import {spawn} from "node:child_process";
import {createHash, randomUUID} from "node:crypto";
import {createReadStream, createWriteStream, promises as fs} from "node:fs";
import type {IncomingMessage, Server, ServerResponse} from "node:http";
import path from "node:path";
import {pipeline} from "node:stream/promises";
import type {Connect, Plugin} from "vite";
import type {VaultNode, VaultState} from "../src/model/model.ts";
import {ConnectorError, fetchEcbRates, syncEtoro, syncIbkr, type EtoroSecrets, type FxRates, type IbkrSecrets} from "./connectors.ts";
import {downloadSiteIcon, type SiteIcon} from "./siteIcon.ts";
import {decodeHeartRate, readCloud, startQrLogin, waitForQrLogin, XiaomiClient, XiaomiError, type CloudRow, type HeartSeries, type QrChallenge, type XiaomiSession} from "./xiaomi.ts";

/*
 * Il "disco" dell'hub: file veri in hub/data/, serviti solo a questo computer.
 * Niente cloud e niente database: si può fare il backup copiando la cartella.
 */
const DATA_DIR = path.resolve(process.env.HUB_DATA ?? "data");
const STATE_FILE = path.join(DATA_DIR, "vault.json");
const BLOB_DIR = path.join(DATA_DIR, "blobs");
const NOTE_DIR = path.join(DATA_DIR, "notes");
const WALLPAPER_DIR = path.join(DATA_DIR, "wallpapers");
const ICON_DIR = path.join(DATA_DIR, "icons");
/** Dati delle dashboard: un file JSON per ciascuna. */
const APPS_DIR = path.join(DATA_DIR, "apps");
/** Copie dei file aperti con le app del PC: le modifiche salvate tornano nell'hub. */
const OPEN_DIR = path.join(DATA_DIR, "open");
const SECRETS_FILE = path.join(DATA_DIR, "secrets.json");
/** Un sito senza icona si riprova dopo una settimana, non a ogni apertura. */
const ICON_RETRY_MS = 7 * 24 * 60 * 60 * 1000;

const ID = /^[0-9a-f-]{36}$/;
const WALLPAPER_NAME = /^[\w. -]+\.(mp4|webm|png|jpe?g|webp)$/i;
const JSON_LIMIT = 20 * 1024 * 1024;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Tipi che il browser può mostrare; tutto il resto si scarica e non viene mai eseguito. */
const INLINE = /^(image\/(png|jpeg|gif|webp|avif|bmp|svg\+xml)|application\/pdf|video\/.*|audio\/.*|text\/plain)$/;
/** Mai lanciare un programma o uno script dall'hub, nemmeno se è un tuo file. */
const NEVER_OPEN = /\.(exe|com|bat|cmd|msi|msp|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|scr|pif|lnk|reg|hta|cpl|jar|msc|gadget|url|inf|sct|ws|appx|msix|sh)$/i;
const MIME_BY_EXTENSION: Record<string, string> = {
    pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac",
    txt: "text/plain", log: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", xml: "application/xml", zip: "application/zip",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation", rtf: "application/rtf",
};

let state: VaultState | null = null;
let queue: Promise<unknown> = Promise.resolve();

function defaultNodes(): VaultNode[] {
    const now = new Date().toISOString();
    return ["Visite", "Esami", "Ricette"].map(name => ({
        id: randomUUID(),
        kind: "folder",
        name,
        section: "Salute",
        parentId: null,
        createdAt: now,
        updatedAt: now,
    }));
}

/** Collegamenti iniziali: ogni gruppo si aggiunge una sola volta, poi si possono togliere. */
const STARTER_LINKS: Record<string, {name: string; url: string; section: string}[]> = {
    links: [
        {name: "Google Calendar", url: "https://calendar.google.com", section: "Agenda"},
        {name: "Gmail", url: "https://mail.google.com", section: "Agenda"},
    ],
    "links-salute": [
        {name: "Fascicolo Sanitario Elettronico", url: "https://www.fascicolosanitario.gov.it", section: "Salute"},
    ],
};

function addStarterLinks(current: VaultState): boolean {
    const missing = Object.keys(STARTER_LINKS).filter(group => !current.seeded?.includes(group));
    const now = new Date().toISOString();
    for (const group of missing) {
        for (const link of STARTER_LINKS[group]) {
            current.nodes.push({id: randomUUID(), kind: "link", ...link, parentId: null, createdAt: now, updatedAt: now});
        }
    }
    current.seeded = [...(current.seeded ?? []), ...missing];
    return missing.length > 0;
}

async function loadState(): Promise<VaultState> {
    if (state) return state;
    await Promise.all([BLOB_DIR, NOTE_DIR, WALLPAPER_DIR, ICON_DIR, APPS_DIR, OPEN_DIR].map(dir => fs.mkdir(dir, {recursive: true})));
    try {
        state = JSON.parse(await fs.readFile(STATE_FILE, "utf8")) as VaultState;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        state = {nodes: defaultNodes(), settings: null};
        await saveState();
    }
    if (addStarterLinks(state)) await saveState();
    return state;
}

/** Scrive su un file temporaneo e poi rinomina: un crash non lascia mai il file a metà. */
async function writeAtomic(file: string, text: string): Promise<void> {
    const temp = `${file}.${randomUUID()}.tmp`;
    await fs.writeFile(temp, text);
    await fs.rename(temp, file);
}

async function saveState(): Promise<void> {
    await writeAtomic(STATE_FILE, JSON.stringify(state, null, 2));
}

/** Le modifiche passano una alla volta, così due richieste non si sovrascrivono. */
function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task, task);
    queue = result.catch(() => undefined);
    return result;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > JSON_LIMIT) throw new HttpError(413, "Contenuto troppo grande");
        chunks.push(chunk as Buffer);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
}

class HttpError extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
    }
}

async function streamFile(req: IncomingMessage, res: ServerResponse, file: string, mime: string): Promise<void> {
    const {size} = await fs.stat(file);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Type", mime);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    let start = 0;
    let end = size - 1;
    if (range && (range[1] || range[2])) {
        start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
        end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start >= size || start > end) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${size}`);
            res.end();
            return;
        }
        res.statusCode = 206;
        res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    res.setHeader("Content-Length", size === 0 ? 0 : end - start + 1);
    if (size === 0) {
        res.end();
        return;
    }
    await pipeline(createReadStream(file, {start, end}), res);
}

/** Salva il corpo della richiesta e sposta il file a destinazione solo se è arrivato intero. */
async function receiveFile(req: IncomingMessage, destination: string): Promise<number> {
    const temp = `${destination}.${randomUUID()}.tmp`;
    try {
        await pipeline(req, createWriteStream(temp));
        await fs.rename(temp, destination);
    } catch (err) {
        await fs.rm(temp, {force: true});
        throw err;
    }
    return (await fs.stat(destination)).size;
}

function descendants(nodes: VaultNode[], id: string): VaultNode[] {
    const found: VaultNode[] = [];
    for (const node of nodes) {
        if (node.parentId === id || node.attachmentOf === id) {
            found.push(node, ...descendants(nodes, node.id));
        }
    }
    return found;
}

function getNode(current: VaultState, id: string): VaultNode {
    const node = ID.test(id) ? current.nodes.find(item => item.id === id) : undefined;
    if (!node) throw new HttpError(404, "Elemento non trovato");
    return node;
}

function cleanName(value: unknown): string {
    const name = typeof value === "string" ? value.trim().slice(0, 200) : "";
    if (!name) throw new HttpError(400, "Serve un nome");
    return name;
}

function cleanUrl(value: unknown): string {
    try {
        const url = new URL(typeof value === "string" ? value.trim() : "");
        // Solo pagine web: un link javascript: eseguirebbe codice dentro l'hub.
        if (url.protocol === "http:" || url.protocol === "https:") return url.href;
    } catch {
        // Gestito sotto, come ogni indirizzo non valido.
    }
    throw new HttpError(400, "Indirizzo non valido: deve iniziare con https://");
}

function checkParent(current: VaultState, parentId: string | null, section: string): void {
    if (parentId === null) return;
    const parent = getNode(current, parentId);
    if (parent.kind !== "folder" || parent.section !== section) throw new HttpError(400, "Cartella non valida");
}

function mimeFor(name: string, declared: string | undefined): string {
    if (declared && declared !== "application/octet-stream") return declared;
    return MIME_BY_EXTENSION[path.extname(name).slice(1).toLowerCase()] ?? "application/octet-stream";
}

function splitName(name: string, kind: VaultNode["kind"]): [string, string] {
    if (kind !== "file") return [name, ""];
    const extension = path.extname(name);
    return extension && extension.length < name.length ? [name.slice(0, -extension.length), extension] : [name, ""];
}

/** Come un sistema operativo: due elementi nella stessa cartella non hanno mai lo stesso nome. */
function uniqueName(current: VaultState, node: {name: string; kind: VaultNode["kind"]; id?: string}, section: string, parentId: string | null, suffix: (attempt: number) => string): string {
    const taken = new Set(current.nodes
        .filter(item => item.section === section && item.parentId === parentId && !item.trashedAt && !item.attachmentOf && item.id !== node.id)
        .map(item => item.name.toLocaleLowerCase("it")));
    if (!taken.has(node.name.toLocaleLowerCase("it"))) return node.name;
    const [base, extension] = splitName(node.name, node.kind);
    for (let attempt = 1; ; attempt++) {
        const candidate = `${base}${suffix(attempt)}${extension}`;
        if (!taken.has(candidate.toLocaleLowerCase("it"))) return candidate;
    }
}

const numbered = (attempt: number) => ` (${attempt + 1})`;
const copied = (attempt: number) => attempt === 1 ? " (copia)" : ` (copia ${attempt})`;

async function removeNodeFiles(item: VaultNode): Promise<void> {
    await Promise.all([
        fs.rm(path.join(BLOB_DIR, item.id), {force: true}),
        fs.rm(path.join(NOTE_DIR, `${item.id}.json`), {force: true}),
        fs.rm(path.join(ICON_DIR, item.id), {force: true}),
        fs.rm(path.join(ICON_DIR, `${item.id}.mime`), {force: true}),
        fs.rm(path.join(ICON_DIR, `${item.id}.none`), {force: true}),
        fs.rm(path.join(OPEN_DIR, item.id), {force: true, recursive: true}),
    ]);
}

/** Copia un elemento con tutto ciò che contiene; una nota si porta dietro anche le sue immagini. */
async function cloneTree(current: VaultState, source: VaultNode, section: string, parentId: string | null, created: VaultNode[]): Promise<VaultNode> {
    const now = new Date().toISOString();
    const clone: VaultNode = {...source, id: randomUUID(), section, parentId, createdAt: now, updatedAt: now};
    delete clone.trashedAt;
    created.push(clone);
    if (source.kind === "file") await fs.copyFile(path.join(BLOB_DIR, source.id), path.join(BLOB_DIR, clone.id));
    if (source.kind === "link") {
        for (const suffix of ["", ".mime"]) {
            await fs.copyFile(path.join(ICON_DIR, source.id + suffix), path.join(ICON_DIR, clone.id + suffix)).catch(() => undefined);
        }
    }
    const attachments = current.nodes.filter(item => item.attachmentOf === source.id);
    const renamedFiles = new Map<string, string>();
    for (const attachment of attachments) {
        const copy: VaultNode = {...attachment, id: randomUUID(), section, attachmentOf: clone.id, createdAt: now, updatedAt: now};
        await fs.copyFile(path.join(BLOB_DIR, attachment.id), path.join(BLOB_DIR, copy.id));
        renamedFiles.set(attachment.id, copy.id);
        created.push(copy);
    }
    if (source.kind === "note") {
        const note = await fs.readFile(path.join(NOTE_DIR, `${source.id}.json`), "utf8").catch(() => null);
        if (note !== null) {
            let text = note;
            renamedFiles.forEach((to, from) => { text = text.split(from).join(to); });
            await writeAtomic(path.join(NOTE_DIR, `${clone.id}.json`), text);
        }
    }
    const children = current.nodes.filter(item => item.parentId === source.id && !item.attachmentOf && !item.trashedAt);
    for (const child of children) await cloneTree(current, child, section, clone.id, created);
    return clone;
}

interface BatchRequest {
    op: "copy" | "move" | "trash" | "restore" | "delete";
    ids: unknown;
    parentId?: string | null;
    section?: unknown;
}

/** Copia, taglia, cestino: una sola operazione per tutta la selezione. */
async function runBatch(current: VaultState, request: BatchRequest): Promise<string[]> {
    if (!Array.isArray(request.ids) || request.ids.length === 0 || request.ids.length > 5000) throw new HttpError(400, "Selezione non valida");
    const targets = (request.ids as string[]).map(id => getNode(current, id));
    const now = new Date().toISOString();
    const result: string[] = [];

    if (request.op === "trash") {
        for (const node of targets) {
            node.trashedAt = now;
            result.push(node.id);
        }
    } else if (request.op === "restore") {
        for (const node of targets) {
            delete node.trashedAt;
            const parent = current.nodes.find(item => item.id === node.parentId);
            // Se la cartella di origine non c'è più, l'elemento torna alla radice della sezione.
            if (!parent || parent.trashedAt) node.parentId = null;
            node.name = uniqueName(current, node, node.section, node.parentId, numbered);
            node.updatedAt = now;
            result.push(node.id);
        }
    } else if (request.op === "delete") {
        const removed = targets.flatMap(node => [node, ...descendants(current.nodes, node.id)]);
        const ids = new Set(removed.map(item => item.id));
        current.nodes = current.nodes.filter(item => !ids.has(item.id));
        await Promise.all(removed.map(removeNodeFiles));
    } else if (request.op === "copy" || request.op === "move") {
        const parentId = request.parentId ?? null;
        const section = cleanName(request.section);
        checkParent(current, parentId, section);
        for (const node of targets) {
            const inside = descendants(current.nodes, node.id).map(item => item.id);
            if (parentId === node.id || (parentId && inside.includes(parentId))) {
                throw new HttpError(400, `“${node.name}” non può stare dentro se stessa.`);
            }
        }
        for (const node of targets) {
            if (request.op === "copy") {
                const created: VaultNode[] = [];
                const clone = await cloneTree(current, node, section, parentId, created);
                clone.name = uniqueName(current, {name: node.name, kind: node.kind}, section, parentId, copied);
                current.nodes.push(...created);
                result.push(clone.id);
            } else {
                if (node.parentId !== parentId || node.section !== section) {
                    node.name = uniqueName(current, node, section, parentId, numbered);
                    node.parentId = parentId;
                    for (const item of [node, ...descendants(current.nodes, node.id)]) item.section = section;
                    node.updatedAt = now;
                }
                result.push(node.id);
            }
        }
    } else {
        throw new HttpError(400, "Operazione sconosciuta");
    }
    await saveState();
    return result;
}

function safeFileName(name: string): string {
    const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f,;]/g, "_").replace(/[. ]+$/, "").slice(-120);
    return clean || "file";
}

/** Apre il file con l'applicazione predefinita del computer. */
function launchWithSystem(file: string): void {
    if (process.env.HUB_OPEN_COMMAND === "none") return;
    const [command, args] = process.platform === "win32" ? ["explorer.exe", [file]]
        : process.platform === "darwin" ? ["open", [file]]
            : ["xdg-open", [file]];
    spawn(command, args, {detached: true, stdio: "ignore", windowsHide: true}).on("error", err => console.error(err)).unref();
}

async function openWithSystem(node: VaultNode): Promise<void> {
    const name = safeFileName(node.name);
    if (NEVER_OPEN.test(name)) throw new HttpError(400, "Per sicurezza l'hub non lancia programmi e script. Scaricalo se ti serve davvero.");
    const directory = path.join(OPEN_DIR, node.id);
    await fs.mkdir(directory, {recursive: true});
    const blob = path.join(BLOB_DIR, node.id);
    const copy = path.join(directory, name);
    const [blobStat, copyStat] = await Promise.all([fs.stat(blob), fs.stat(copy).catch(() => null)]);
    // Una copia più recente contiene modifiche non ancora riportate: non va sovrascritta.
    if (!copyStat || copyStat.mtimeMs <= blobStat.mtimeMs + 1000) {
        await fs.copyFile(blob, copy);
        await fs.utimes(copy, blobStat.atime, blobStat.mtime);
    }
    await fs.writeFile(path.join(directory, ".name"), name);
    launchWithSystem(copy);
}

const pendingCopies = new Map<string, {size: number; mtime: number}>();

/** Se Word o Excel salvano la copia aperta, il contenuto torna nell'hub appena il file è stabile. */
async function syncOpenedFiles(): Promise<void> {
    const current = await loadState();
    for (const id of await fs.readdir(OPEN_DIR).catch(() => [] as string[])) {
        const directory = path.join(OPEN_DIR, id);
        const node = current.nodes.find(item => item.id === id);
        if (!node) {
            await fs.rm(directory, {force: true, recursive: true}).catch(() => undefined);
            continue;
        }
        const name = await fs.readFile(path.join(directory, ".name"), "utf8").catch(() => null);
        const blob = path.join(BLOB_DIR, id);
        const copy = name && await fs.stat(path.join(directory, name)).catch(() => null);
        const blobStat = await fs.stat(blob).catch(() => null);
        if (!name || !copy || !blobStat || copy.mtimeMs <= blobStat.mtimeMs + 1000) {
            pendingCopies.delete(id);
            continue;
        }
        const seen = pendingCopies.get(id);
        if (!seen || seen.size !== copy.size || seen.mtime !== copy.mtimeMs) {
            pendingCopies.set(id, {size: copy.size, mtime: copy.mtimeMs});
            continue;
        }
        const temp = `${blob}.${randomUUID()}.tmp`;
        try {
            await fs.copyFile(path.join(directory, name), temp);
            await fs.rename(temp, blob);
        } catch (err) {
            // Il programma può tenere il file bloccato mentre salva: si riprova al giro dopo.
            await fs.rm(temp, {force: true});
            if ((err as NodeJS.ErrnoException).code !== "EBUSY" && (err as NodeJS.ErrnoException).code !== "EPERM") console.error(err);
            continue;
        }
        pendingCopies.delete(id);
        await exclusive(async () => {
            node.size = copy.size;
            node.updatedAt = new Date().toISOString();
            await saveState();
        });
    }
}

function startOpenedFilesSync(server: Server | null | undefined): void {
    let running = false;
    const timer = setInterval(() => {
        if (running) return;
        running = true;
        syncOpenedFiles().catch(err => console.error(err)).finally(() => { running = false; });
    }, 4000);
    timer.unref();
    // Al riavvio del server questo modulo viene sostituito: il vecchio non deve più scrivere.
    server?.once("close", () => clearInterval(timer));
}

interface Secrets {
    ibkr?: IbkrSecrets;
    etoro?: EtoroSecrets;
    xiaomi?: XiaomiSession;
}

let xiaomiLogin: {state: "waiting" | "error"; message?: string; url?: string} | null = null;

async function saveXiaomiSession(session: XiaomiSession): Promise<void> {
    await exclusive(async () => {
        const secrets = await readSecrets();
        secrets.xiaomi = session;
        await writeAtomic(SECRETS_FILE, JSON.stringify(secrets, null, 2));
    });
}

/** Il QR vale qualche minuto: l'attesa si rinnova finché non lo approvi o scade. */
async function watchQrLogin(challenge: QrChallenge): Promise<void> {
    const deadline = Date.now() + 5 * 60 * 1000;
    while (Date.now() < deadline && xiaomiLogin?.state === "waiting") {
        try {
            const session = await waitForQrLogin(challenge);
            await saveXiaomiSession(session);
            xiaomiLogin = null;
            return;
        } catch (err) {
            if (err instanceof XiaomiError) {
                console.error("Accesso Xiaomi:", err.message);
                xiaomiLogin = {state: "error", message: err.message, url: err.confirmUrl};
                return;
            }
            // Tempo scaduto sull'attesa: si riprova finché il QR è valido.
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }
    if (xiaomiLogin?.state === "waiting") xiaomiLogin = {state: "error", message: "Il QR è scaduto: generane un altro."};
}

const HEART_FILE = "health-hr";
const HEART_RAW_DIR = path.join(DATA_DIR, "health-raw");
/** Quanti file di dettaglio leggere per volta: gli altri arrivano alle sincronizzazioni successive. */
const HEART_BATCH = 20;
/** Da aumentare quando il decodificatore migliora: le curve già scaricate si rileggono dai file grezzi. */
const HEART_DECODER = 2;
/** La band carica i dettagli con calma: una curva assente si richiede di nuovo, ma non all'infinito. */
const HEART_RETRY_MS = 6 * 3600 * 1000;
const HEART_RETRY_DAYS = 45;

type HeartEntry = (HeartSeries | {error: string; tried?: number}) & {decoder?: number};
type HeartStore = Record<string, HeartEntry>;

async function readHeartStore(): Promise<HeartStore> {
    const text = await fs.readFile(path.join(APPS_DIR, `${HEART_FILE}.json`), "utf8").catch(() => "{}");
    return JSON.parse(text) as HeartStore;
}

function heartEntry(series: HeartSeries | null, error = "formato"): HeartEntry {
    return series ? {...series, decoder: HEART_DECODER} : {error, decoder: HEART_DECODER, tried: Date.now()};
}

let heartsRefreshed: Promise<void> | null = null;

/** Rilegge i file grezzi già scaricati con il decodificatore attuale: nessuna richiesta a Xiaomi, una volta per avvio. */
function refreshHeartCurves(): Promise<void> {
    heartsRefreshed ??= exclusive(async () => {
        const store = await readHeartStore();
        const health = JSON.parse(await fs.readFile(path.join(APPS_DIR, "health.json"), "utf8").catch(() => "null")) as {workouts?: {start: number; minutes: number; avgHr?: number; maxHr?: number; minHr?: number}[]} | null;
        const workouts = new Map((health?.workouts ?? []).map(workout => [workout.start, workout]));
        let changed = false;
        for (const name of await fs.readdir(HEART_RAW_DIR).catch(() => [] as string[])) {
            const start = Number(/^(\d+)-\d+\.bin$/.exec(name)?.[1]);
            const workout = workouts.get(start);
            if (!workout || store[`mi-${start}`]?.decoder === HEART_DECODER) continue;
            const file = await fs.readFile(path.join(HEART_RAW_DIR, name));
            store[`mi-${start}`] = workout.avgHr
                ? heartEntry(decodeHeartRate(file, {duration: workout.minutes * 60, avg: workout.avgHr, max: workout.maxHr ?? 0, min: workout.minHr ?? 0}))
                : heartEntry(null, "senza battito");
            changed = true;
        }
        if (changed) await writeAtomic(path.join(APPS_DIR, `${HEART_FILE}.json`), JSON.stringify(store));
    }).catch(err => {
        heartsRefreshed = null;
        throw err;
    });
    return heartsRefreshed;
}

function needsCurve(entry: HeartEntry | undefined, start: number): boolean {
    if (!entry) return true;
    if (!("error" in entry)) return false;
    if ((entry.decoder ?? 1) < HEART_DECODER) return true;
    const recent = Date.now() / 1000 - start < HEART_RETRY_DAYS * 86400;
    return entry.error === "assente" && recent && Date.now() - (entry.tried ?? 0) > HEART_RETRY_MS;
}

/** Scarica le curve che mancano, dalle più recenti. Ogni file resta anche grezzo, per poterlo rileggere meglio in futuro. */
async function syncHeartCurves(client: XiaomiClient, rows: CloudRow[]): Promise<{read: number; failed: number; pending: number}> {
    await refreshHeartCurves().catch(err => console.error(err));
    const store = await readHeartStore();
    await fs.mkdir(HEART_RAW_DIR, {recursive: true});
    const missing = rows
        .map(row => ({row, value: JSON.parse(row.value) as Record<string, number>}))
        .filter(({value}) => value.start_time && needsCurve(store[`mi-${value.start_time}`], value.start_time))
        .sort((a, b) => b.value.start_time - a.value.start_time);
    let read = 0;
    let failed = 0;
    for (const {row, value} of missing.slice(0, HEART_BATCH)) {
        const id = `mi-${value.start_time}`;
        try {
            const file = await client.workoutFile(row.sid ?? "", value);
            if (!file) {
                store[id] = heartEntry(null, "assente");
                failed++;
                continue;
            }
            await fs.writeFile(path.join(HEART_RAW_DIR, `${value.start_time}-${value.proto_type}.bin`), file);
            const series = value.avg_hrm ? decodeHeartRate(file, {duration: value.duration, avg: value.avg_hrm, max: value.max_hrm, min: value.min_hrm}) : null;
            store[id] = heartEntry(series, value.avg_hrm ? "formato" : "senza battito");
            if (series) read++;
            else failed++;
        } catch (err) {
            if (err instanceof XiaomiError && err.code === 401) throw err;
            console.error(err);
            failed++;
        }
    }
    await exclusive(() => writeAtomic(path.join(APPS_DIR, `${HEART_FILE}.json`), JSON.stringify(store)));
    return {read, failed, pending: Math.max(missing.length - HEART_BATCH, 0)};
}

async function readSecrets(): Promise<Secrets> {
    try {
        return JSON.parse(await fs.readFile(SECRETS_FILE, "utf8")) as Secrets;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
        throw err;
    }
}

function cleanSecret(value: unknown, label: string): string {
    const secret = typeof value === "string" ? value.trim() : "";
    if (!secret || secret.length > 2048) throw new HttpError(400, `Manca ${label}`);
    return secret;
}

let fxCache: FxRates | null = null;

/** Cambi del giorno; se la BCE non risponde restano validi gli ultimi ottenuti. */
async function currentRates(): Promise<FxRates | null> {
    const today = new Date().toISOString().slice(0, 10);
    const file = path.join(APPS_DIR, "fx.json");
    if (!fxCache) fxCache = JSON.parse(await fs.readFile(file, "utf8").catch(() => "null")) as FxRates | null;
    const fetchedToday = (await fs.stat(file).catch(() => null))?.mtime.toISOString().slice(0, 10) === today;
    if (fxCache && fetchedToday) return fxCache;
    try {
        fxCache = await fetchEcbRates();
        await writeAtomic(file, JSON.stringify(fxCache));
    } catch (err) {
        console.error(err);
    }
    return fxCache;
}

const iconDownloads = new Map<string, Promise<SiteIcon | null>>();

/** Prima volta dal sito, poi sempre dal disco: l'hub non contatta il sito a ogni apertura. */
async function iconFor(key: string, link: string): Promise<SiteIcon | null> {
    const dataFile = path.join(ICON_DIR, key);
    const mimeFile = `${dataFile}.mime`;
    const missFile = `${dataFile}.none`;
    try {
        return {data: await fs.readFile(dataFile), mime: await fs.readFile(mimeFile, "utf8")};
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const miss = await fs.stat(missFile).catch(() => null);
    if (miss && Date.now() - miss.mtimeMs < ICON_RETRY_MS) return null;

    let download = iconDownloads.get(key);
    if (!download) {
        download = downloadSiteIcon(link).then(async icon => {
            if (icon) {
                await fs.writeFile(mimeFile, icon.mime);
                await fs.writeFile(dataFile, icon.data);
            } else {
                await fs.writeFile(missFile, "");
            }
            return icon;
        }).finally(() => iconDownloads.delete(key));
        iconDownloads.set(key, download);
    }
    return download;
}

function sendIcon(res: ServerResponse, icon: SiteIcon | null): void {
    if (!icon) throw new HttpError(404, "Questo sito non ha un'icona");
    res.setHeader("Content-Type", icon.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Un'icona viene da un sito esterno: non deve mai poter eseguire script.
    res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.end(icon.data);
}

async function route(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const method = req.method ?? "GET";
    const parts = url.pathname.split("/").filter(Boolean).slice(1);
    const [resource, id] = parts;
    const current = await loadState();

    if (resource === "state" && method === "GET") {
        sendJson(res, 200, current);
        return;
    }

    if (resource === "settings" && method === "PUT") {
        const settings = await readJson<VaultState["settings"]>(req);
        await exclusive(async () => {
            current.settings = settings;
            await saveState();
        });
        sendJson(res, 200, settings);
        return;
    }

    if (resource === "nodes" && id === "batch" && method === "POST") {
        const body = await readJson<BatchRequest>(req);
        const ids = await exclusive(() => runBatch(current, body));
        sendJson(res, 200, {ids, nodes: current.nodes});
        return;
    }

    if (resource === "nodes" && method === "POST" && !id) {
        const body = await readJson<{kind: unknown; name: unknown; section: unknown; parentId: string | null; url?: unknown}>(req);
        if (body.kind !== "folder" && body.kind !== "note" && body.kind !== "link") throw new HttpError(400, "Tipo non valido");
        const kind = body.kind;
        const link = kind === "link" ? cleanUrl(body.url) : undefined;
        const name = link && !body.name ? new URL(link).hostname : cleanName(body.name);
        const section = cleanName(body.section);
        const node = await exclusive(async () => {
            checkParent(current, body.parentId, section);
            const now = new Date().toISOString();
            const created: VaultNode = {
                id: randomUUID(),
                kind,
                name,
                section,
                parentId: body.parentId,
                createdAt: now,
                updatedAt: now,
                ...(link ? {url: link} : {}),
            };
            created.name = uniqueName(current, created, section, body.parentId, numbered);
            current.nodes.push(created);
            await saveState();
            return created;
        });
        sendJson(res, 201, node);
        return;
    }

    if (resource === "nodes" && id && method === "PATCH") {
        const body = await readJson<{name?: unknown; parentId?: string | null; trashed?: boolean}>(req);
        const node = await exclusive(async () => {
            const target = getNode(current, id);
            if (body.name !== undefined) {
                const name = cleanName(body.name);
                const clash = current.nodes.some(item => item.id !== target.id && item.section === target.section && item.parentId === target.parentId
                    && !item.trashedAt && !item.attachmentOf && item.name.toLocaleLowerCase("it") === name.toLocaleLowerCase("it"));
                if (clash) throw new HttpError(409, `Qui esiste già un elemento chiamato “${name}”.`);
                target.name = name;
            }
            if (body.parentId !== undefined) {
                checkParent(current, body.parentId, target.section);
                const moved = body.parentId;
                if (moved === target.id || descendants(current.nodes, target.id).some(item => item.id === moved)) {
                    throw new HttpError(400, "Una cartella non può stare dentro se stessa");
                }
                target.parentId = moved;
            }
            if (body.trashed === true) target.trashedAt = new Date().toISOString();
            if (body.trashed === false) delete target.trashedAt;
            target.updatedAt = new Date().toISOString();
            await saveState();
            return target;
        });
        sendJson(res, 200, node);
        return;
    }

    if (resource === "nodes" && id && method === "DELETE") {
        await exclusive(async () => {
            const target = getNode(current, id);
            const removed = [target, ...descendants(current.nodes, target.id)];
            const ids = new Set(removed.map(item => item.id));
            current.nodes = current.nodes.filter(item => !ids.has(item.id));
            await saveState();
            await Promise.all(removed.map(removeNodeFiles));
        });
        sendJson(res, 200, {ok: true});
        return;
    }

    if (resource === "files" && !id && method === "PUT") {
        const name = cleanName(url.searchParams.get("name"));
        const section = cleanName(url.searchParams.get("section"));
        const parentId = url.searchParams.get("parentId") || null;
        const attachmentOf = url.searchParams.get("attachmentOf") || undefined;
        checkParent(current, parentId, section);
        if (attachmentOf) getNode(current, attachmentOf);
        const fileId = randomUUID();
        const size = await receiveFile(req, path.join(BLOB_DIR, fileId));
        const node = await exclusive(async () => {
            const now = new Date().toISOString();
            const created: VaultNode = {
                id: fileId,
                kind: "file",
                name,
                section,
                parentId,
                mime: mimeFor(name, req.headers["content-type"]),
                size,
                createdAt: now,
                updatedAt: now,
                ...(attachmentOf ? {attachmentOf} : {}),
            };
            if (!attachmentOf) created.name = uniqueName(current, created, section, parentId, numbered);
            current.nodes.push(created);
            await saveState();
            return created;
        });
        sendJson(res, 201, node);
        return;
    }

    if (resource === "files" && id && parts[2] === "open" && method === "POST") {
        const node = getNode(current, id);
        if (node.kind !== "file") throw new HttpError(404, "Elemento non trovato");
        await openWithSystem(node);
        sendJson(res, 200, {ok: true});
        return;
    }

    if (resource === "files" && id && method === "GET") {
        const node = getNode(current, id);
        if (node.kind !== "file") throw new HttpError(404, "Elemento non trovato");
        const mime = node.mime ?? "application/octet-stream";
        const inline = INLINE.test(mime) && url.searchParams.get("download") === null;
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(node.name)}`);
        // Un file caricato non deve poter eseguire script con i permessi dell'hub.
        if (mime !== "application/pdf") res.setHeader("Content-Security-Policy", "sandbox");
        await streamFile(req, res, path.join(BLOB_DIR, node.id), inline ? mime : "application/octet-stream");
        return;
    }

    if (resource === "icons" && id && method === "GET") {
        const node = getNode(current, id);
        if (node.kind !== "link" || !node.url) throw new HttpError(404, "Elemento non trovato");
        sendIcon(res, await iconFor(node.id, node.url));
        return;
    }

    if (resource === "site-icon" && method === "GET") {
        const site = cleanUrl(url.searchParams.get("url"));
        const key = `site-${createHash("sha1").update(new URL(site).origin).digest("hex")}`;
        sendIcon(res, await iconFor(key, site));
        return;
    }

    if (resource === "data" && id) {
        if (!/^[a-z-]{1,32}$/.test(id)) throw new HttpError(400, "Nome non valido");
        const file = path.join(APPS_DIR, `${id}.json`);
        if (method === "GET") {
            if (id === HEART_FILE) await refreshHeartCurves().catch(err => console.error(err));
            const text = await fs.readFile(file, "utf8").catch(err => {
                if ((err as NodeJS.ErrnoException).code === "ENOENT") return "null";
                throw err;
            });
            res.setHeader("Content-Type", "application/json");
            res.end(text);
            return;
        }
        if (method === "PUT") {
            const document = await readJson<unknown>(req);
            await exclusive(() => writeAtomic(file, JSON.stringify(document)));
            sendJson(res, 200, {ok: true});
            return;
        }
    }

    if (resource === "fx" && method === "GET") {
        sendJson(res, 200, await currentRates());
        return;
    }

    if (resource === "connectors") {
        const name = id as keyof Secrets | undefined;
        if (!name && method === "GET") {
            const secrets = await readSecrets();
            sendJson(res, 200, {ibkr: Boolean(secrets.ibkr), etoro: Boolean(secrets.etoro)});
            return;
        }
        if (name !== "ibkr" && name !== "etoro") throw new HttpError(404, "Collegamento sconosciuto");
        if (method === "PUT") {
            const body = await readJson<Record<string, unknown>>(req);
            await exclusive(async () => {
                const secrets = await readSecrets();
                if (name === "ibkr") secrets.ibkr = {token: cleanSecret(body.token, "il token"), queryId: cleanSecret(body.queryId, "il Query ID")};
                else secrets.etoro = {apiKey: cleanSecret(body.apiKey, "la API key"), userKey: cleanSecret(body.userKey, "la User key")};
                await writeAtomic(SECRETS_FILE, JSON.stringify(secrets, null, 2));
            });
            sendJson(res, 200, {ok: true});
            return;
        }
        if (method === "DELETE") {
            await exclusive(async () => {
                const secrets = await readSecrets();
                delete secrets[name];
                await writeAtomic(SECRETS_FILE, JSON.stringify(secrets, null, 2));
            });
            sendJson(res, 200, {ok: true});
            return;
        }
        if (method === "POST" && parts[2] === "sync") {
            const secrets = await readSecrets();
            try {
                if (name === "ibkr") {
                    if (!secrets.ibkr) throw new HttpError(400, "Interactive Brokers non è collegato.");
                    sendJson(res, 200, await syncIbkr(secrets.ibkr));
                } else {
                    if (!secrets.etoro) throw new HttpError(400, "eToro non è collegato.");
                    sendJson(res, 200, await syncEtoro(secrets.etoro));
                }
            } catch (err) {
                if (err instanceof HttpError) throw err;
                console.error(err);
                throw new HttpError(502, err instanceof ConnectorError ? err.message : "Il servizio non risponde: riprova più tardi.");
            }
            return;
        }
    }

    if (resource === "xiaomi") {
        if (!id && method === "GET") {
            const secrets = await readSecrets();
            sendJson(res, 200, {connected: Boolean(secrets.xiaomi), login: xiaomiLogin});
            return;
        }
        if (id === "login" && method === "POST") {
            try {
                const challenge = await startQrLogin();
                xiaomiLogin = {state: "waiting"};
                void watchQrLogin(challenge);
                sendJson(res, 200, {loginUrl: challenge.loginUrl});
            } catch (err) {
                console.error(err);
                throw new HttpError(502, err instanceof XiaomiError ? err.message : "Xiaomi non risponde: riprova più tardi.");
            }
            return;
        }
        if (!id && method === "DELETE") {
            xiaomiLogin = null;
            await exclusive(async () => {
                const secrets = await readSecrets();
                delete secrets.xiaomi;
                await writeAtomic(SECRETS_FILE, JSON.stringify(secrets, null, 2));
            });
            sendJson(res, 200, {ok: true});
            return;
        }
        if (id === "sync" && method === "POST") {
            const body = await readJson<{since?: number | null}>(req);
            const {xiaomi} = await readSecrets();
            if (!xiaomi) throw new HttpError(400, "L'account Xiaomi non è collegato.");
            try {
                const client = new XiaomiClient(xiaomi, saveXiaomiSession);
                const data = await readCloud(client, typeof body.since === "number" ? body.since : null);
                const curves = await syncHeartCurves(client, data.sport);
                // L'identificativo del dispositivo serve solo qui: alla pagina non arriva.
                sendJson(res, 200, {...data, sport: data.sport.map(row => ({key: row.key, time: row.time, value: row.value})), curves});
            } catch (err) {
                console.error(err);
                throw new HttpError(err instanceof XiaomiError && err.code === 401 ? 401 : 502, err instanceof XiaomiError ? err.message : "Xiaomi non risponde: riprova più tardi.");
            }
            return;
        }
    }

    if (resource === "notes" && id && method === "GET") {
        const node = getNode(current, id);
        try {
            res.setHeader("Content-Type", "application/json");
            res.end(await fs.readFile(path.join(NOTE_DIR, `${node.id}.json`)));
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
            sendJson(res, 200, null);
        }
        return;
    }

    if (resource === "notes" && id && method === "PUT") {
        const document = await readJson<unknown>(req);
        await exclusive(async () => {
            const node = getNode(current, id);
            await writeAtomic(path.join(NOTE_DIR, `${node.id}.json`), JSON.stringify(document));
            node.updatedAt = new Date().toISOString();
            await saveState();
        });
        sendJson(res, 200, {ok: true});
        return;
    }

    if (resource === "wallpapers" && !id && method === "GET") {
        const names = (await fs.readdir(WALLPAPER_DIR)).filter(name => WALLPAPER_NAME.test(name)).sort();
        sendJson(res, 200, names);
        return;
    }

    if (resource === "wallpapers" && id) {
        const name = decodeURIComponent(id);
        if (!WALLPAPER_NAME.test(name) || path.basename(name) !== name) throw new HttpError(400, "Nome non valido");
        const file = path.join(WALLPAPER_DIR, name);
        if (method === "GET") {
            const extension = path.extname(name).slice(1).toLowerCase();
            // A 1440p il video costa meno della metà da decodificare; l'originale in 4K solo per gli schermi che lo mostrano.
            const lighter = path.join(WALLPAPER_DIR, "1440p", name);
            if (url.searchParams.get("hd") === null && await fs.stat(lighter).catch(() => null)) {
                await streamFile(req, res, lighter, "video/mp4");
                return;
            }
            const mimes: Record<string, string> = {mp4: "video/mp4", webm: "video/webm", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp"};
            await streamFile(req, res, file, mimes[extension]);
            return;
        }
        if (method === "PUT") {
            await receiveFile(req, file);
            sendJson(res, 201, {name});
            return;
        }
    }

    throw new HttpError(404, "Risorsa non trovata");
}

/** Blocca siti esterni e rebinding DNS: i dati devono uscire solo verso l'hub stesso. */
function isAllowed(req: IncomingMessage): boolean {
    const host = req.headers.host ?? "";
    if (!LOCAL_HOSTS.has(host.replace(/:\d+$/, ""))) return false;
    const origin = req.headers.origin;
    if (origin && origin !== `http://${host}`) return false;
    const site = req.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") return false;
    return req.method === "GET" || req.headers["x-hub"] === "1";
}

const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://hub.local");
    if (!url.pathname.startsWith("/api/")) {
        next();
        return;
    }
    if (!isAllowed(req)) {
        sendJson(res, 403, {error: "Richiesta non consentita"});
        return;
    }
    route(req, res, url).catch(err => {
        const status = err instanceof HttpError ? err.status : (err as NodeJS.ErrnoException).code === "ENOENT" ? 404 : 500;
        if (status === 500) console.error(err);
        if (res.headersSent) res.destroy();
        else {
            res.removeHeader("Content-Security-Policy");
            res.removeHeader("Content-Disposition");
            sendJson(res, status, {error: status === 500 ? "Errore del server" : (err as Error).message});
        }
    });
};

export function vaultPlugin(): Plugin {
    return {
        name: "hub-vault",
        configureServer(server) {
            server.middlewares.use(middleware);
            startOpenedFilesSync(server.httpServer as Server | null);
        },
        configurePreviewServer(server) {
            server.middlewares.use(middleware);
            startOpenedFilesSync(server.httpServer as Server | null);
        },
    };
}
