import {randomUUID} from "node:crypto";

/*
 * Lettura dei saldi dai broker. Le chiamate partono solo quando chiedi l'aggiornamento,
 * le credenziali restano in hub/data/secrets.json e non tornano mai alla pagina.
 */
const IBKR_BASE = process.env.HUB_IBKR_BASE ?? "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService";
const ETORO_BASE = process.env.HUB_ETORO_BASE ?? "https://public-api.etoro.com";
const ECB_RATES = process.env.HUB_ECB_URL ?? "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
const TIMEOUT_MS = 20000;
/** Interactive Brokers prepara il report con calma: si riprova rispettando il suo limite di richieste. */
const IBKR_ATTEMPTS = 6;
const IBKR_WAIT_MS = Number(process.env.HUB_IBKR_WAIT_MS ?? 7000);

/** Le classi in cui si divide il patrimonio: le stesse di src/apps/dashboards/finance.ts. */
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
    /** Cosa c'è dentro il conto, se il broker lo dice: serve alla ripartizione per classe di asset. */
    holdings?: Holding[];
}

export interface IbkrSecrets {
    token: string;
    queryId: string;
}

export interface EtoroSecrets {
    apiKey: string;
    userKey: string;
}

export class ConnectorError extends Error {}

function wait(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function xmlTag(xml: string, name: string): string | null {
    return new RegExp(`<${name}>([^<]*)</${name}>`, "i").exec(xml)?.[1] ?? null;
}

function xmlAttribute(tag: string, name: string): string | null {
    return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

function isoDate(value: string): string {
    const digits = value.replace(/\D/g, "");
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

async function fetchText(url: string): Promise<string> {
    const res = await fetch(url, {headers: {"User-Agent": "Hub/1.0", Accept: "application/xml,text/xml,*/*"}, signal: AbortSignal.timeout(TIMEOUT_MS)});
    if (!res.ok) throw new ConnectorError(`Interactive Brokers ha risposto con l'errore ${res.status}`);
    return res.text();
}

function xmlText(value: string): string {
    return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function ibkrClass(category: string, subCategory: string): AssetClass {
    switch (category) {
        case "STK": return subCategory === "ETF" ? "etf" : "azioni";
        case "FUND": return "fondi";
        case "BOND":
        case "BILL": return "obbligazioni";
        case "CRYPTO": return "crypto";
        case "CMDTY": return "materie";
        case "CASH": return "liquidita";
        case "OPT":
        case "FOP":
        case "FUT":
        case "WAR":
        case "IOPT":
        case "CFD":
        case "FXCFD": return "derivati";
        default: return "altro";
    }
}

/** Voci del riepilogo NAV, per quando nella query mancano le posizioni aperte: azioni ed ETF restano insieme. */
const NAV_PARTS: [string, AssetClass, string][] = [
    ["cash", "liquidita", "Liquidità"],
    ["stock", "azioni-etf", "Azioni ed ETF"],
    ["funds", "fondi", "Fondi"],
    ["bonds", "obbligazioni", "Obbligazioni"],
    ["notes", "obbligazioni", "Note strutturate"],
    ["options", "derivati", "Opzioni"],
    ["commodities", "materie", "Materie prime"],
    ["crypto", "crypto", "Crypto"],
];

/**
 * Con la sezione "Open Positions" ogni titolo ha la sua classe e gli ETF si distinguono dalle azioni;
 * senza, restano le voci del NAV. Quello che avanza (ratei, voci non riconosciute) va in "altro".
 */
function ibkrHoldings(xml: string, lastNav: string | null, total: number): Holding[] | undefined {
    const amount = (row: string, name: string) => {
        const value = Number(xmlAttribute(row, name));
        return Number.isFinite(value) ? value : 0;
    };
    const holdings: Holding[] = [];

    const positions = (xml.match(/<OpenPosition\b[^>]*>/g) ?? []).filter(row => (xmlAttribute(row, "levelOfDetail") ?? "SUMMARY") === "SUMMARY");
    const lastDate = positions.map(row => xmlAttribute(row, "reportDate") ?? "").sort().pop() ?? "";
    for (const row of positions) {
        if ((xmlAttribute(row, "reportDate") ?? "") !== lastDate) continue;
        const fx = Number(xmlAttribute(row, "fxRateToBase") ?? "1");
        const value = amount(row, "positionValue") * (Number.isFinite(fx) && fx > 0 ? fx : 1);
        if (value === 0) continue;
        const symbol = xmlText(xmlAttribute(row, "symbol") ?? "");
        holdings.push({
            name: xmlText(xmlAttribute(row, "description") ?? "") || symbol || "Posizione",
            symbol: symbol || undefined,
            assetClass: ibkrClass(xmlAttribute(row, "assetCategory") ?? "", xmlAttribute(row, "subCategory") ?? ""),
            value,
        });
    }

    if (holdings.length > 0) {
        if (lastNav && amount(lastNav, "cash") !== 0) holdings.push({name: "Liquidità", assetClass: "liquidita", value: amount(lastNav, "cash")});
    } else if (lastNav) {
        for (const [attribute, assetClass, name] of NAV_PARTS) {
            const value = amount(lastNav, attribute);
            if (value !== 0) holdings.push({name, assetClass, value});
        }
    }
    if (holdings.length === 0) return undefined;

    const rest = total - holdings.reduce((sum, item) => sum + item.value, 0);
    if (Math.abs(rest) > Math.max(Math.abs(total) * 0.005, 1)) holdings.push({name: "Altro (ratei e voci non classificate)", assetClass: "altro", value: rest});
    return holdings;
}

function parseFlexStatement(xml: string): SyncResult {
    const rows = xml.match(/<EquitySummaryByReportDateInBase\b[^>]*>/g) ?? [];
    const byDate = new Map<string, number>();
    let currency = "";
    for (const row of rows) {
        const date = xmlAttribute(row, "reportDate");
        // Un attributo che manca non è uno zero: sarebbe un saldo inventato.
        const total = Number(xmlAttribute(row, "total") || NaN);
        if (!date || !Number.isFinite(total)) continue;
        const key = isoDate(date);
        byDate.set(key, (byDate.get(key) ?? 0) + total);
        currency = xmlAttribute(row, "currency") ?? currency;
    }
    if (byDate.size > 0) {
        const history = [...byDate].map(([date, value]) => ({date, value})).sort((a, b) => a.date.localeCompare(b.date));
        const last = history[history.length - 1];
        const lastRows = rows.filter(row => isoDate(xmlAttribute(row, "reportDate") ?? "") === last.date);
        // Con più conti nello stesso report le voci del NAV non si sommano qui: in quel caso valgono solo le posizioni.
        const holdings = ibkrHoldings(xml, lastRows.length === 1 ? lastRows[0] : null, last.value);
        return {value: last.value, currency: currency || "EUR", date: last.date, history, holdings};
    }

    // Se la query ha solo "Change in NAV" c'è il valore finale, senza storico.
    const change = /<ChangeInNAV\b[^>]*>/.exec(xml)?.[0];
    const ending = change ? Number(xmlAttribute(change, "endingValue") || NaN) : NaN;
    if (change && Number.isFinite(ending)) {
        const date = isoDate(xmlAttribute(change, "toDate") ?? new Date().toISOString());
        return {value: ending, currency: xmlAttribute(change, "currency") ?? "EUR", date, history: [{date, value: ending}], holdings: ibkrHoldings(xml, null, ending)};
    }
    throw new ConnectorError("Il report non contiene il valore del conto: nella Flex Query aggiungi la sezione \"Net Asset Value (NAV) in Base\" e scegli il formato XML.");
}

export async function syncIbkr({token, queryId}: IbkrSecrets): Promise<SyncResult> {
    const credentials = `t=${encodeURIComponent(token)}`;
    const started = await fetchText(`${IBKR_BASE}/SendRequest?${credentials}&q=${encodeURIComponent(queryId)}&v=3`);
    if (xmlTag(started, "Status") !== "Success") {
        throw new ConnectorError(`Interactive Brokers: ${xmlTag(started, "ErrorMessage") ?? "richiesta rifiutata"}`);
    }
    const reference = xmlTag(started, "ReferenceCode");
    if (!reference) throw new ConnectorError("Interactive Brokers non ha restituito il codice del report.");

    for (let attempt = 0; attempt < IBKR_ATTEMPTS; attempt++) {
        await wait(IBKR_WAIT_MS);
        const report = await fetchText(`${IBKR_BASE}/GetStatement?${credentials}&q=${encodeURIComponent(reference)}&v=3`);
        if (!report.includes("<FlexStatementResponse")) return parseFlexStatement(report);
        const code = xmlTag(report, "ErrorCode");
        // 1001, 1004, 1009, 1018, 1019: report ancora in preparazione o troppe richieste ravvicinate.
        if (!code || !["1001", "1004", "1009", "1018", "1019", "1021"].includes(code)) {
            throw new ConnectorError(`Interactive Brokers: ${xmlTag(report, "ErrorMessage") ?? "report non disponibile"}`);
        }
    }
    throw new ConnectorError("Interactive Brokers sta ancora preparando il report: riprova tra qualche minuto.");
}

export async function syncEtoro({apiKey, userKey}: EtoroSecrets): Promise<SyncResult> {
    const res = await fetch(`${ETORO_BASE}/api/v1/trading/info/aggregate-portfolio`, {
        headers: {"x-request-id": randomUUID(), "x-api-key": apiKey, "x-user-key": userKey, Accept: "application/json"},
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) throw new ConnectorError("eToro ha rifiutato le chiavi: controlla che siano giuste e abbiano il permesso di lettura.");
    if (res.status === 429) throw new ConnectorError("Troppe richieste a eToro: riprova tra poco.");
    if (!res.ok) throw new ConnectorError(`eToro ha risposto con l'errore ${res.status}`);
    const body = await res.json() as EtoroPortfolio;
    const value = body.accountTotals?.accountTotalValue;
    if (typeof value !== "number") throw new ConnectorError("eToro non ha restituito il valore del conto.");
    const date = (body.timestamp ?? new Date().toISOString()).slice(0, 10);
    // La ripartizione è un di più: se eToro non la dà, il saldo si salva lo stesso.
    const holdings = await etoroHoldings(body, value, {apiKey, userKey}).catch(err => {
        console.error(err);
        return undefined;
    });
    return {value, currency: body.accountCurrency ?? "USD", date, history: [{date, value}], holdings};
}

interface EtoroAggregate {
    instrumentId?: number;
    liquidationValueAccountCurrency?: number;
}

interface EtoroPortfolio {
    accountCurrency?: string;
    timestamp?: string;
    accountTotals?: {accountTotalValue?: number; accountAvailableCash?: number; accountFrozenCash?: number};
    instrumentAggregates?: EtoroAggregate[];
    mirrors?: {mirrorAvailableCash?: number; instrumentAggregates?: EtoroAggregate[]}[];
}

function etoroClass(description: string): AssetClass {
    const text = description.toLowerCase();
    if (text.includes("crypto")) return "crypto";
    if (text.includes("etf")) return "etf";
    if (text.includes("stock") || text.includes("equit")) return "azioni";
    if (text.includes("commodit")) return "materie";
    if (text.includes("bond")) return "obbligazioni";
    if (/currenc|forex|indic|index|future|option/.test(text)) return "derivati";
    return "altro";
}

async function etoroJson<T>(pathAndQuery: string, {apiKey, userKey}: EtoroSecrets): Promise<T> {
    const res = await fetch(`${ETORO_BASE}${pathAndQuery}`, {
        headers: {"x-request-id": randomUUID(), "x-api-key": apiKey, "x-user-key": userKey, Accept: "application/json"},
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ConnectorError(`eToro ha risposto con l'errore ${res.status}`);
    return res.json() as Promise<T>;
}

/** Il portafoglio dice solo il numero di ogni strumento: nome e tipo si chiedono all'anagrafica di eToro. */
async function etoroHoldings(body: EtoroPortfolio, total: number, secrets: EtoroSecrets): Promise<Holding[] | undefined> {
    const byInstrument = new Map<number, number>();
    const add = (items: EtoroAggregate[] | undefined) => {
        for (const item of items ?? []) {
            if (typeof item.instrumentId !== "number" || typeof item.liquidationValueAccountCurrency !== "number") continue;
            byInstrument.set(item.instrumentId, (byInstrument.get(item.instrumentId) ?? 0) + item.liquidationValueAccountCurrency);
        }
    };
    add(body.instrumentAggregates);
    let cash = (body.accountTotals?.accountAvailableCash ?? 0) + (body.accountTotals?.accountFrozenCash ?? 0);
    for (const mirror of body.mirrors ?? []) {
        add(mirror.instrumentAggregates);
        cash += mirror.mirrorAvailableCash ?? 0;
    }

    const holdings: Holding[] = [];
    if (byInstrument.size > 0) {
        const ids = [...byInstrument.keys()];
        const details = new Map<number, {name: string; symbol?: string; type: number}>();
        for (let start = 0; start < ids.length; start += 50) {
            const page = await etoroJson<{instrumentDisplayDatas?: {instrumentID?: number; instrumentDisplayName?: string; symbolFull?: string; instrumentTypeID?: number}[]}>(
                `/api/v1/market-data/instruments?instrumentIds=${ids.slice(start, start + 50).join(",")}`, secrets);
            for (const item of page.instrumentDisplayDatas ?? []) {
                if (typeof item.instrumentID !== "number") continue;
                details.set(item.instrumentID, {name: item.instrumentDisplayName ?? item.symbolFull ?? `Strumento ${item.instrumentID}`, symbol: item.symbolFull, type: item.instrumentTypeID ?? -1});
            }
        }
        const types = await etoroJson<{instrumentTypes?: {instrumentTypeID?: number; instrumentTypeDescription?: string}[]}>("/api/v1/market-data/instrument-types", secrets);
        const typeNames = new Map((types.instrumentTypes ?? []).map(item => [item.instrumentTypeID ?? -1, item.instrumentTypeDescription ?? ""]));
        for (const [id, value] of byInstrument) {
            if (value === 0) continue;
            const detail = details.get(id);
            holdings.push({
                name: detail?.name ?? `Strumento ${id}`,
                symbol: detail?.symbol,
                assetClass: detail ? etoroClass(typeNames.get(detail.type) ?? "") : "altro",
                value,
            });
        }
    }
    if (cash !== 0) holdings.push({name: "Liquidità", assetClass: "liquidita", value: cash});
    if (holdings.length === 0) return undefined;
    const rest = total - holdings.reduce((sum, item) => sum + item.value, 0);
    if (Math.abs(rest) > Math.max(Math.abs(total) * 0.005, 1)) holdings.push({name: "Altro", assetClass: "altro", value: rest});
    return holdings;
}

export interface FxRates {
    date: string;
    rates: Record<string, number>;
}

/** Cambi di riferimento della Banca Centrale Europea: quanti X vale un euro. */
export async function fetchEcbRates(): Promise<FxRates> {
    const res = await fetch(ECB_RATES, {signal: AbortSignal.timeout(TIMEOUT_MS)});
    if (!res.ok) throw new Error(`BCE: errore ${res.status}`);
    const xml = await res.text();
    const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
    const rates: Record<string, number> = {EUR: 1};
    for (const match of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
        rates[match[1]] = Number(match[2]);
    }
    if (!date || Object.keys(rates).length < 2) throw new Error("BCE: risposta non riconosciuta");
    return {date, rates};
}
