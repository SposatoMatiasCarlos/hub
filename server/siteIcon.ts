import {lookup} from "node:dns/promises";
import {isIP} from "node:net";

const MAX_HTML = 512 * 1024;
const MAX_ICON = 1024 * 1024;
const TIMEOUT_MS = 6000;
const MAX_REDIRECTS = 4;
const HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"};

export interface SiteIcon {
    data: Buffer;
    mime: string;
}

function isPrivateAddress(address: string): boolean {
    if (isIP(address) === 6) {
        const lower = address.toLowerCase();
        if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
        return lower === "::1" || lower === "::" || /^(fc|fd|fe8|fe9|fea|feb)/.test(lower);
    }
    if (isIP(address) !== 4) return true;
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
}

/** Un collegamento non deve poter far leggere al server il router o altri servizi di questo computer. */
async function assertPublic(url: URL): Promise<void> {
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Protocollo non ammesso");
    const results = await lookup(url.hostname.replace(/^\[|\]$/g, ""), {all: true});
    if (results.length === 0 || results.some(result => isPrivateAddress(result.address))) throw new Error("Indirizzo non pubblico");
}

async function fetchLimited(start: URL, limit: number): Promise<{body: Buffer; url: URL}> {
    let url = start;
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        await assertPublic(url);
        const res = await fetch(url, {redirect: "manual", headers: HEADERS, signal});
        const location = res.headers.get("location");
        if (res.status >= 300 && res.status < 400 && location) {
            await res.body?.cancel();
            url = new URL(location, url);
            continue;
        }
        if (!res.ok || !res.body) throw new Error(`Risposta ${res.status}`);
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of res.body) {
            const piece = Buffer.from(chunk as Uint8Array);
            size += piece.length;
            chunks.push(piece);
            if (size >= limit) break;
        }
        return {body: Buffer.concat(chunks).subarray(0, limit), url};
    }
    throw new Error("Troppi reindirizzamenti");
}

/** Il tipo si ricava dai byte del file: l'intestazione del sito non è affidabile. */
function detectImage(data: Buffer): string | null {
    if (data.length < 12) return null;
    if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
    if (data[0] === 0xff && data[1] === 0xd8) return "image/jpeg";
    if (data.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
    if (data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
    if (data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0) return "image/x-icon";
    const text = data.subarray(0, 1024).toString("utf8").trimStart().toLowerCase();
    if (text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"))) return "image/svg+xml";
    return null;
}

function attribute(tag: string, name: string): string | null {
    const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const value = match ? match[1] ?? match[2] ?? match[3] : null;
    return value ? value.replace(/&amp;/g, "&") : null;
}

/** Icone dichiarate dalla pagina, dalla più definita. */
function iconCandidates(html: string, base: URL): URL[] {
    const found: {url: URL; score: number}[] = [];
    for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
        const rel = attribute(tag, "rel")?.toLowerCase() ?? "";
        const href = attribute(tag, "href");
        if (!rel.split(/\s+/).includes("icon") && !rel.includes("apple-touch-icon")) continue;
        if (!href || href.startsWith("data:")) continue;
        const sizes = attribute(tag, "sizes")?.toLowerCase() ?? "";
        const declared = Math.max(0, ...[...sizes.matchAll(/(\d+)x\d+/g)].map(match => Number(match[1])));
        const score = declared || (rel.includes("apple-touch-icon") ? 180 : sizes === "any" || href.includes(".svg") ? 128 : 32);
        try {
            found.push({url: new URL(href, base), score});
        } catch {
            // Un indirizzo non valido nella pagina si salta: restano gli altri.
        }
    }
    return found.sort((a, b) => b.score - a.score).map(item => item.url);
}

/** Si interroga solo la pagina principale del sito: il percorso del link può contenere dati privati. */
export async function downloadSiteIcon(link: string): Promise<SiteIcon | null> {
    const origin = new URL(new URL(link).origin);
    const candidates: URL[] = [];
    let base = origin;
    try {
        const page = await fetchLimited(origin, MAX_HTML);
        base = page.url;
        candidates.push(...iconCandidates(page.body.toString("utf8"), base));
    } catch {
        // Alcuni siti rifiutano la pagina ma espongono comunque /favicon.ico.
    }
    candidates.push(new URL("/favicon.ico", base));

    for (const candidate of candidates.slice(0, 6)) {
        try {
            const {body} = await fetchLimited(candidate, MAX_ICON);
            // Al limite di dimensione l'immagine è tagliata a metà: meglio la prossima.
            const mime = body.length < MAX_ICON ? detectImage(body) : null;
            if (mime) return {data: body, mime};
        } catch {
            // Si prova l'icona successiva.
        }
    }
    return null;
}
