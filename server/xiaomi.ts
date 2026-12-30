import {createDecipheriv, createHash, randomBytes} from "node:crypto";

/*
 * Lettura dei propri dati dal cloud di Mi Fitness: accesso con QR dall'app Xiaomi, poi richieste firmate.
 * Xiaomi non offre un'API pubblica: è lo stesso protocollo dell'app, ricostruito da progetti open source
 * (mifit e Mi-Fitness-Sync, licenza MIT) e può smettere di funzionare se Xiaomi lo cambia. Solo letture.
 */

const ACCOUNT = process.env.HUB_XIAOMI_ACCOUNT ?? "https://account.xiaomi.com";
const HEALTH = process.env.HUB_XIAOMI_HEALTH ?? "https://hlth.io.mi.com";
const SID = "miothealth";
const SAFE_PREFIX = "&&&START&&&";
const TIMEOUT_MS = 30000;
const LONG_POLL_MS = 120000;
const PACE_MS = Number(process.env.HUB_XIAOMI_PACE_MS ?? 500);
const REGIONS = ["de", "sg", "us", "ru", "cn"];
const FDS_IV = Buffer.from("1234567887654321");
const MAX_FILE_BYTES = 16 * 1024 * 1024;

export class XiaomiError extends Error {
    readonly code?: number;
    readonly confirmUrl?: string;

    constructor(message: string, code?: number, confirmUrl?: string) {
        super(message);
        this.code = code;
        this.confirmUrl = confirmUrl;
    }
}

export interface XiaomiSession {
    userId: string;
    cUserId: string;
    serviceToken: string;
    ssecurity: string;
    passToken: string;
    deviceId: string;
    region: string;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// --- Firma e cifratura delle richieste.

function rc4(key: Buffer): (data: Buffer) => Buffer {
    const state = Array.from({length: 256}, (_, i) => i);
    let j = 0;
    for (let i = 0; i < 256; i++) {
        j = (j + state[i] + key[i % key.length]) & 255;
        [state[i], state[j]] = [state[j], state[i]];
    }
    let a = 0;
    let b = 0;
    const apply = (data: Buffer): Buffer => {
        const out = Buffer.alloc(data.length);
        for (let n = 0; n < data.length; n++) {
            a = (a + 1) & 255;
            b = (b + state[a]) & 255;
            [state[a], state[b]] = [state[b], state[a]];
            out[n] = data[n] ^ state[(state[a] + state[b]) & 255];
        }
        return out;
    };
    apply(Buffer.alloc(1024));
    return apply;
}

export function generateNonce(now = Date.now()): string {
    const minutes = Buffer.alloc(4);
    minutes.writeInt32BE(Math.floor(now / 60000));
    return Buffer.concat([randomBytes(8), minutes]).toString("base64");
}

export function signedNonce(ssecurity: string, nonce: string): string {
    return createHash("sha256").update(Buffer.from(ssecurity, "base64")).update(Buffer.from(nonce, "base64")).digest("base64");
}

export function buildSignature(method: string, path: string, params: Record<string, string>, signed: string): string {
    const parts = [method.toUpperCase(), path, ...Object.keys(params).sort().map(key => `${key}=${params[key]}`), signed];
    return createHash("sha1").update(parts.join("&")).digest("base64");
}

export function encryptParams(method: string, path: string, params: Record<string, string>, nonce: string, ssecurity: string, signaturePath = path): Record<string, string> {
    const signed = signedNonce(ssecurity, nonce);
    const plain: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) if (key && value) plain[key] = value;
    plain.rc4_hash__ = buildSignature(method, signaturePath, plain, signed);
    const cipher = rc4(Buffer.from(signed, "base64"));
    const encrypted: Record<string, string> = {};
    for (const key of Object.keys(plain).sort()) encrypted[key] = cipher(Buffer.from(plain[key], "utf8")).toString("base64");
    encrypted.signature = buildSignature(method, signaturePath, encrypted, signed);
    encrypted._nonce = nonce;
    return encrypted;
}

export function decryptPayload(body: string, nonce: string, ssecurity: string): Record<string, unknown> {
    const cipher = rc4(Buffer.from(signedNonce(ssecurity, nonce), "base64"));
    return JSON.parse(cipher(Buffer.from(body, "base64")).toString("utf8")) as Record<string, unknown>;
}

// --- Accesso con QR.

export interface QrChallenge {
    loginUrl: string;
    longPoll: string;
    deviceId: string;
}

function parseCookies(response: Response): Record<string, string> {
    const cookies: Record<string, string> = {};
    for (const header of response.headers.getSetCookie()) {
        const [pair] = header.split(";");
        const split = pair.indexOf("=");
        if (split > 0) cookies[pair.slice(0, split).trim()] = pair.slice(split + 1).trim();
    }
    return cookies;
}

/** Il nonce è un intero troppo lungo per un numero JavaScript: arrotondato, la firma verrebbe sbagliata. Resta testo. */
function parseAccountJson(text: string): Record<string, unknown> {
    return JSON.parse(text.replace(/"nonce"\s*:\s*(-?\d+)/g, '"nonce":"$1"')) as Record<string, unknown>;
}

async function accountJson(response: Response, what: string): Promise<Record<string, unknown>> {
    if (!response.ok) throw new XiaomiError(`${what}: errore ${response.status}.`);
    const text = (await response.text()).trim();
    try {
        return parseAccountJson(text.startsWith(SAFE_PREFIX) ? text.slice(SAFE_PREFIX.length) : text);
    } catch {
        throw new XiaomiError(`${what}: risposta non riconosciuta.`);
    }
}

const textOf = (value: unknown): string => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";

export async function startQrLogin(): Promise<QrChallenge> {
    const deviceId = randomBytes(8).toString("hex").toUpperCase();
    // Senza _json=true: quel parametro seguirebbe il collegamento e il telefono riceverebbe dati invece della pagina di accesso.
    const response = await fetch(`${ACCOUNT}/longPolling/loginUrl?sid=${SID}`, {headers: {Cookie: `deviceId=${deviceId}`}, signal: AbortSignal.timeout(TIMEOUT_MS)});
    const body = await accountJson(response, "Richiesta dell'accesso");
    if (body.code !== 0 && body.code !== "0") throw new XiaomiError("Xiaomi ha rifiutato la richiesta di accesso.", Number(body.code));
    const loginUrl = textOf(body.loginUrl);
    const longPoll = textOf(body.lp);
    if (!loginUrl || !longPoll) throw new XiaomiError("Xiaomi non ha mandato il collegamento di accesso.");
    // Il QR porta qui: se non fosse davvero Xiaomi, meglio non mostrarlo.
    const link = new URL(loginUrl);
    if (!process.env.HUB_XIAOMI_ACCOUNT && (link.protocol !== "https:" || !link.hostname.endsWith(".xiaomi.com"))) throw new XiaomiError("Collegamento di accesso non riconosciuto.");
    return {loginUrl, longPoll, deviceId};
}

interface LoginResult {
    userId: string;
    cUserId: string;
    passToken: string;
    ssecurity: string;
    nonce: string;
    location: string;
}

function parseLogin(payload: Record<string, unknown>, response: Response, known: Partial<LoginResult> = {}): LoginResult {
    if (payload.code !== 0 && payload.code !== "0") throw new XiaomiError(`Xiaomi ha rifiutato l'accesso (codice ${textOf(payload.code)}).`, Number(payload.code));
    if (Number(payload.securityStatus ?? 0) !== 0) {
        const link = textOf(payload.notificationUrl);
        throw new XiaomiError("Xiaomi chiede una conferma di sicurezza: aprila, conferma e riprova.", undefined, link.startsWith("http") ? link : `${ACCOUNT}${link}`);
    }
    const cookies = parseCookies(response);
    const pick = (name: "userId" | "cUserId" | "passToken") => textOf(payload[name]) || cookies[name] || known[name] || "";
    let pragma: Record<string, unknown> = {};
    try {
        pragma = parseAccountJson(response.headers.get("extension-pragma") ?? "{}");
    } catch {
        // Gestito sotto: se mancano i campi l'accesso non è valido.
    }
    const result: LoginResult = {
        userId: pick("userId"),
        cUserId: pick("cUserId"),
        passToken: pick("passToken"),
        ssecurity: textOf(payload.ssecurity) || textOf(pragma.ssecurity),
        nonce: textOf(payload.nonce) || textOf(pragma.nonce),
        location: textOf(payload.location),
    };
    if (!result.userId || !result.cUserId || !result.ssecurity || !result.nonce || !result.location) throw new XiaomiError("La risposta di Xiaomi all'accesso è incompleta.");
    return result;
}

/** Quanti rinvii seguire per arrivare al token: oltre, qualcosa non va. */
const MAX_HOPS = 6;

function isXiaomiHost(url: URL): boolean {
    if (process.env.HUB_XIAOMI_ACCOUNT) return true;
    return url.protocol === "https:" && (/(^|\.)xiaomi\.com$/.test(url.hostname) || /(^|\.)mi\.com$/.test(url.hostname));
}

const cookieHeader = (cookies: Record<string, string>) => Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ");

/**
 * Il token arriva di solito dalla prima risposta; se c'è un rinvio lo si segue, tenendo i cookie.
 * Del percorso restano solo indirizzi, nomi dei cookie e risposte brevi, mai i valori: servono a capire cosa è andato storto.
 */
async function followForToken(start: string, known: Record<string, string>): Promise<{token: string | null; trail: string}> {
    const cookies = {...known};
    const trail: string[] = [];
    let url = start;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
        const target = new URL(url);
        if (!isXiaomiHost(target)) throw new XiaomiError("Xiaomi ha rinviato a un indirizzo non riconosciuto: accesso interrotto.");
        const header = cookieHeader(cookies);
        const response = await fetch(url, {redirect: "manual", headers: header ? {Cookie: header} : {}, signal: AbortSignal.timeout(TIMEOUT_MS)});
        const received = parseCookies(response);
        Object.assign(cookies, received);
        const body = (await response.text()).trim();
        const hint = body.length > 0 && body.length <= 40 && /^[\w .:{}",-]+$/.test(body) ? ` "${body}"` : "";
        trail.push(`${response.status} ${target.hostname}${target.pathname} [${Object.keys(received).join(",")}]${hint}`);
        const token = Object.entries(received).find(([name]) => name === "serviceToken" || name.endsWith("_serviceToken"))?.[1];
        if (token) return {token, trail: trail.join(" > ")};
        const next = response.headers.get("location");
        if (response.status < 300 || response.status >= 400 || !next) break;
        url = new URL(next, target).href;
    }
    return {token: null, trail: trail.join(" > ")};
}

async function exchangeToken(result: LoginResult, deviceId: string, region: string, extra: Record<string, string> = {}): Promise<XiaomiSession> {
    const given = new URL(result.location);
    if (given.protocol !== "https:" && !process.env.HUB_XIAOMI_ACCOUNT) throw new XiaomiError("Indirizzo di accesso non sicuro: rifiutato.");
    // Il collegamento è firmato da Xiaomi: si aggiunge in coda, senza toccare la codifica di ciò che c'è già.
    const glue = result.location.includes("?") ? "&" : "?";
    const sign = createHash("sha1").update(`nonce=${result.nonce}&${result.ssecurity}`).digest("base64");
    const signed = given.searchParams.has("clientSign") ? result.location : `${result.location}${glue}clientSign=${encodeURIComponent(sign)}&_userIdNeedEncrypt=true`;
    const known: Record<string, string> = {...extra, deviceId, userId: result.userId, cUserId: result.cUserId};
    if (result.passToken) known.passToken = result.passToken;

    // L'app ufficiale non manda cookie a questo indirizzo: prima si prova così, poi come un browser.
    const attempts: [string, Record<string, string>][] = [[signed, {}], [signed, known], [result.location, known]];
    const trails: string[] = [];
    for (const [url, cookies] of attempts) {
        const attempt = await followForToken(url, cookies);
        trails.push(attempt.trail);
        if (attempt.token) {
            return {
                userId: result.userId,
                cUserId: result.cUserId,
                serviceToken: attempt.token,
                ssecurity: result.ssecurity,
                passToken: result.passToken,
                deviceId,
                region,
            };
        }
    }
    const report = `${trails.join(" || ")} (nonce di ${result.nonce.length} cifre)`;
    console.error("Accesso Xiaomi, percorso senza token:", report);
    throw new XiaomiError(`Xiaomi non ha restituito il token di accesso. Percorso: ${report}`);
}

/** Attende che tu completi l'accesso. Il QR vale pochi minuti. */
export async function waitForQrLogin(challenge: QrChallenge): Promise<XiaomiSession> {
    const response = await fetch(challenge.longPoll, {headers: {Cookie: `deviceId=${challenge.deviceId}`}, signal: AbortSignal.timeout(LONG_POLL_MS)});
    const payload = await accountJson(response, "Attesa dell'accesso");
    const result = parseLogin(payload, response);
    try {
        return await exchangeToken(result, challenge.deviceId, REGIONS[0], parseCookies(response));
    } catch (err) {
        // L'accesso dal browser può dare un collegamento che non vale per il servizio: con il passToken se ne chiede uno giusto.
        if (!(err instanceof XiaomiError) || !result.passToken) throw err;
        console.error("Accesso Xiaomi: secondo tentativo con il passToken.");
        return renewSession({userId: result.userId, cUserId: result.cUserId, serviceToken: "", ssecurity: result.ssecurity, passToken: result.passToken, deviceId: challenge.deviceId, region: REGIONS[0]});
    }
}

async function renewSession(session: XiaomiSession): Promise<XiaomiSession> {
    if (!session.passToken) throw new XiaomiError("Accesso scaduto: collega di nuovo l'account con il QR.", 401);
    const response = await fetch(`${ACCOUNT}/pass/serviceLogin?sid=${SID}&_json=true`, {
        redirect: "manual",
        headers: {Cookie: `userId=${session.userId}; passToken=${session.passToken}; deviceId=${session.deviceId}`},
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const payload = await accountJson(response, "Rinnovo dell'accesso");
    const result = parseLogin(payload, response, session);
    return exchangeToken(result, session.deviceId, session.region);
}

// --- Richieste al servizio.

export class XiaomiClient {
    session: XiaomiSession;
    private readonly onRenew: (session: XiaomiSession) => Promise<void>;
    private renewed = false;
    private lastRequest = 0;

    constructor(session: XiaomiSession, onRenew: (session: XiaomiSession) => Promise<void>) {
        this.session = session;
        this.onRenew = onRenew;
    }

    private url(path: string): string {
        if (process.env.HUB_XIAOMI_HEALTH) return `${HEALTH}/${path}`;
        return `${this.session.region === "cn" ? HEALTH : HEALTH.replace("://", `://${this.session.region}.`)}/${path}`;
    }

    private async send(endpoint: string, data: unknown, base = "app/v1/", signPath?: string): Promise<{status: number; body: string; nonce: string}> {
        const pause = this.lastRequest + PACE_MS - Date.now();
        if (pause > 0) await wait(pause);
        this.lastRequest = Date.now();
        const nonce = generateNonce();
        const fullPath = `/${base}${endpoint}`;
        const params = encryptParams("GET", fullPath, {data: JSON.stringify(data)}, nonce, this.session.ssecurity, signPath ?? fullPath);
        const response = await fetch(`${this.url(`${base}${endpoint}`)}?${new URLSearchParams(params)}`, {
            headers: {
                Cookie: `serviceToken=${this.session.serviceToken}; cUserId=${this.session.cUserId}; userId=${this.session.userId}`,
                region_tag: this.session.region,
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        return {status: response.status, body: await response.text(), nonce};
    }

    async request(endpoint: string, data: unknown, base?: string, signPath?: string): Promise<Record<string, unknown>> {
        let reply = await this.send(endpoint, data, base, signPath);
        if (reply.status === 401 && !this.renewed) {
            this.renewed = true;
            this.session = await renewSession(this.session);
            await this.onRenew(this.session);
            reply = await this.send(endpoint, data, base, signPath);
        }
        if (reply.status === 401) throw new XiaomiError("Accesso scaduto: collega di nuovo l'account con il QR.", 401);
        if (reply.status < 200 || reply.status >= 300) throw new XiaomiError(`Il servizio ha risposto con l'errore ${reply.status}.`, reply.status);
        let payload: Record<string, unknown>;
        try {
            payload = decryptPayload(reply.body, reply.nonce, this.session.ssecurity);
        } catch {
            throw new XiaomiError("Risposta del servizio non leggibile.");
        }
        if (payload.code !== 0) throw new XiaomiError(`Il servizio ha rifiutato la richiesta (codice ${textOf(payload.code)}).`, Number(payload.code));
        return payload;
    }

    /** Segue le pagine del servizio, con un limite per non insistere. */
    async paged(endpoint: string, data: Record<string, unknown>, listKey: string, maxPages = 40): Promise<Record<string, unknown>[]> {
        const items: Record<string, unknown>[] = [];
        let request = data;
        for (let page = 0; page < maxPages; page++) {
            const payload = await this.request(endpoint, request);
            const body = (payload.result && typeof payload.result === "object" ? payload.result : payload) as Record<string, unknown>;
            items.push(...((body[listKey] as Record<string, unknown>[] | undefined) ?? []));
            const next = body.next_key;
            if (!body.has_more || !next || next === request.next_key) break;
            request = {...data, next_key: next};
        }
        return items;
    }

    /** Il servizio cambia a seconda della regione dell'account: si cerca quella che ha i tuoi dati. */
    async findRegion(): Promise<void> {
        const window = {start_time: 1500000000, end_time: Math.floor(Date.now() / 1000), reverse: true, limit: 1};
        let usable: string | null = null;
        for (const region of REGIONS) {
            this.session = {...this.session, region};
            try {
                const rows = await this.paged("data/get_sport_records_by_time", window, "sport_records", 1);
                usable ??= region;
                if (rows.length > 0) {
                    usable = region;
                    break;
                }
            } catch (err) {
                if (err instanceof XiaomiError && err.code === 401) throw err;
            }
        }
        this.session = {...this.session, region: usable ?? REGIONS[0]};
        await this.onRenew(this.session);
    }

    /** Il file di dettaglio di un allenamento, decifrato. Null se il servizio non ce l'ha. */
    async workoutFile(sid: string, value: Record<string, unknown>): Promise<Uint8Array | null> {
        const time = Number(value.time);
        const timezone = Number(value.timezone);
        const proto = Number(value.proto_type);
        if (!sid || !Number.isFinite(time) || !Number.isFinite(timezone) || !Number.isFinite(proto) || proto < 0 || proto > 31) return null;
        const suffix = fileSuffix(sid, time, timezone, proto);
        const payload = await this.request("service/gen_download_url", {did: sid, items: [{timestamp: time, suffix}]}, "healthapp/", "/service/gen_download_url");
        const entry = (payload.result as Record<string, {url?: string; obj_key?: string}> | undefined)?.[`${suffix}_${time}`];
        if (!entry?.url || !entry.obj_key) return null;
        const link = new URL(entry.url);
        // Il collegamento vale come una password: solo verso i server di Xiaomi, senza mai seguire reindirizzamenti.
        if (!process.env.HUB_XIAOMI_HEALTH && (link.protocol !== "https:" || !link.hostname.endsWith(".fds.api.xiaomi.com"))) return null;
        const response = await fetch(link, {redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS)});
        if (!response.ok) return null;
        const body = Buffer.from(await response.arrayBuffer());
        if (body.length > MAX_FILE_BYTES) return null;
        return decryptWorkoutFile(body, entry.obj_key);
    }
}

/** Il nome del file di dettaglio: istante, fuso e formato, più un'impronta del dispositivo. */
export function fileSuffix(sid: string, time: number, timezone: number, proto: number): string {
    const key = Buffer.alloc(6);
    key.writeUInt32LE(time, 0);
    key.writeInt8(timezone, 4);
    key.writeUInt8((128 + (proto << 2)) & 255, 5);
    return `${key.toString("base64url")}_${createHash("sha1").update(sid).digest("base64url")}`;
}

export function decryptWorkoutFile(body: Buffer, keyBase64: string): Uint8Array | null {
    try {
        let text = body.toString("ascii").trim();
        if (text.startsWith('"')) text = JSON.parse(text) as string;
        const key = Buffer.from(keyBase64, "base64url");
        const decipher = createDecipheriv(`aes-${key.length * 8}-cbc`, key, FDS_IV);
        return Buffer.concat([decipher.update(Buffer.from(text, "base64url")), decipher.final()]);
    } catch {
        return null;
    }
}

export interface HeartSeries {
    /** Secondi fra due campioni. */
    step: number;
    /** Un valore per campione dall'inizio dell'allenamento; 0 dove la band non ha letto il battito o era in pausa. */
    bpm: number[];
}

export interface HeartSummary {
    duration: number;
    avg: number;
    max: number;
    min: number;
}

/*
 * Il file di dettaglio di un allenamento, ricavato dai file veri della band e verificato fino all'ultimo byte:
 *   intestazione  istante di inizio (4 byte), fuso, versione, formato, 0, poi una maschera di bit
 *   segmenti      quanti campioni (4 byte), istante (4 byte), un byte fisso, eventuali byte in più, i campioni
 * Ogni ripresa dopo una pausa apre un segmento nuovo. Da un formato all'altro cambiano solo tre misure.
 */
interface Layout {
    mask: number;
    extra: number;
    size: number;
    offset: number;
}

const HEADER_BYTES = 8;
const LAYOUTS: Record<number, Layout> = {
    3: {mask: 4, extra: 4, size: 12, offset: 1},
    8: {mask: 2, extra: 0, size: 4, offset: 0},
    14: {mask: 3, extra: 4, size: 6, offset: 0},
    16: {mask: 1, extra: 0, size: 2, offset: 0},
};
const MAX_SESSION_SECONDS = 12 * 3600;

interface Segment {
    /** Secondi dall'inizio dell'allenamento. */
    at: number;
    count: number;
    data: number;
}

/** I segmenti del file, oppure null se con queste misure non torna: devono arrivare esattamente alla fine. */
function readSegments(file: Uint8Array, {mask, extra, size}: Omit<Layout, "offset">): Segment[] | null {
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const start = view.getUint32(0, true);
    const segments: Segment[] = [];
    let at = HEADER_BYTES + mask;
    let previous = 0;
    while (at < file.length) {
        const data = at + 9 + extra;
        if (data > file.length) return null;
        const count = view.getUint32(at, true);
        const offset = view.getUint32(at + 4, true) - start;
        if (count > MAX_SESSION_SECONDS || offset < previous || offset > MAX_SESSION_SECONDS) return null;
        if (data + count * size > file.length) return null;
        segments.push({at: offset, count, data});
        previous = offset;
        at = data + count * size;
    }
    return segments;
}

/** Vero se la curva ha il massimo, il minimo e la media che la band dichiara nel riepilogo. */
function matchesSummary(values: number[], {avg, max, min}: HeartSummary): boolean {
    let sum = 0;
    let read = 0;
    let top = 0;
    let bottom = Infinity;
    for (const value of values) {
        if (value === 0) continue;
        sum += value;
        read++;
        top = Math.max(top, value);
        bottom = Math.min(bottom, value);
    }
    return read >= 20 && Math.abs(top - max) <= 1 && Math.abs(sum / read - avg) <= 4 && (!min || Math.abs(bottom - min) <= 3);
}

function buildSeries(file: Uint8Array, segments: Segment[], {size, offset}: Layout, summary: HeartSummary): HeartSeries | null {
    const samples = segments.reduce((sum, segment) => sum + segment.count, 0);
    if (samples === 0) return null;
    const step = Math.max(Math.round(summary.duration / samples), 1);
    const bpm: number[] = [];
    for (const segment of segments) {
        const from = Math.round(segment.at / step);
        while (bpm.length < from) bpm.push(0);
        for (let i = 0; i < segment.count; i++) bpm[from + i] = file[segment.data + i * size + offset];
    }
    return matchesSummary(bpm, summary) ? {step, bpm} : null;
}

/**
 * La curva del battito di un allenamento. Per i formati noti si legge e basta; per uno mai visto si cercano le misure
 * con cui il file si chiude all'ultimo byte e la curva torna con il riepilogo della band. Se niente torna, niente curva.
 */
export function decodeHeartRate(file: Uint8Array, summary: HeartSummary): HeartSeries | null {
    if (file.length < 32 || !summary.duration || !summary.avg || !summary.max) return null;
    const known = LAYOUTS[file[6]];
    if (known) {
        const segments = readSegments(file, known);
        const series = segments && buildSeries(file, segments, known, summary);
        if (series) return series;
    }
    for (let mask = 0; mask <= 8; mask++) {
        for (let extra = 0; extra <= 12; extra++) {
            for (let size = 1; size <= 40; size++) {
                const segments = readSegments(file, {mask, extra, size});
                if (!segments) continue;
                for (let offset = 0; offset < size; offset++) {
                    const series = buildSeries(file, segments, {mask, extra, size, offset}, summary);
                    if (series) return series;
                }
            }
        }
    }
    return null;
}

// --- Sincronizzazione.

export interface CloudRow {
    key: string;
    time: number;
    value: string;
    tag?: string;
    sid?: string;
}

export interface CloudData {
    sport: CloudRow[];
    daily: CloudRow[];
    fitness: CloudRow[];
    skipped: number;
    region: string;
}

const DAILY_KEYS = ["steps", "heart_rate", "calories", "intensity", "valid_stand", "sleep", "spo2", "stress"];
const FITNESS_KEYS = ["training_load", "vitality", "vo2_max", "weight"];

function toRows(items: Record<string, unknown>[], key?: string): CloudRow[] {
    const rows: CloudRow[] = [];
    for (const item of items) {
        if (item.deleted || typeof item.value !== "string") continue;
        rows.push({
            key: key ?? textOf(item.key),
            time: Number(item.time),
            value: item.value,
            ...(typeof item.tag === "string" ? {tag: item.tag} : {}),
            ...(typeof item.sid === "string" ? {sid: item.sid} : {}),
        });
    }
    return rows;
}

/** Legge ciò che è cambiato da `since`. L'elenco degli allenamenti si rilegge intero: pesa poco e recupera i buchi. */
export async function readCloud(client: XiaomiClient, since: number | null): Promise<CloudData> {
    if (!client.session.region || since === null) await client.findRegion();
    const now = Math.floor(Date.now() / 1000);
    const from = since === null ? now - 3 * 365 * 86400 : since - 3 * 86400;
    const sport = toRows(await client.paged("data/get_sport_records_by_time", {start_time: 1500000000, end_time: now, reverse: true, limit: 50}, "sport_records"));
    let skipped = 0;
    const daily: CloudRow[] = [];
    for (const key of DAILY_KEYS) {
        try {
            const items = await client.paged("data/get_aggregated_fitness_data_by_time", {tag: "daily_report", key, reverse: true, limit: 50, start_time: from, end_time: now + 86400}, "data_list");
            daily.push(...toRows(items, key).map(row => ({...row, tag: "daily_report"})));
        } catch (err) {
            if (err instanceof XiaomiError && err.code === 401) throw err;
            skipped++;
        }
    }
    const fitness: CloudRow[] = [];
    for (const key of FITNESS_KEYS) {
        try {
            fitness.push(...toRows(await client.paged("data/get_fitness_data_by_time", {key, start_time: from, end_time: now, reverse: true, limit: 200}, "data_list"), key));
        } catch (err) {
            if (err instanceof XiaomiError && err.code === 401) throw err;
            skipped++;
        }
    }
    return {sport, daily, fitness, skipped, region: client.session.region};
}
