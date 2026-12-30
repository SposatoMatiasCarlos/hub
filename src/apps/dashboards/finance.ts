import type {AssetClass, ConnectorName, FxRates, Holding} from "../../api/vault.ts";
import type {DatePoint} from "../../components/charts/Charts.tsx";

/** Quote percentuali per classe di asset: la somma fa 100. */
export type Content = Partial<Record<AssetClass, number>>;

export interface Account {
    id: string;
    name: string;
    /** Sito da cui prendere il logo. */
    site: string | null;
    currency: string;
    connector: ConnectorName | null;
    snapshots: DatePoint[];
    /** Cosa contiene il conto, indicato a mano. Le posizioni lette dal broker hanno la precedenza. */
    content?: Content;
    /** Le posizioni: lette dal broker all'ultima sincronizzazione oppure, con manual, scritte a mano. */
    holdings?: {date: string; items: Holding[]; manual?: boolean};
}

/**
 * Ordine e colori fissi: il colore segue la classe, non la sua posizione nella barra.
 * L'ordine tiene vicine solo tinte che si distinguono bene anche per chi non vede i colori.
 */
export const ASSET_CLASSES: {id: AssetClass; label: string; color: string}[] = [
    {id: "azioni", label: "Azioni singole", color: "#2a78d6"},
    {id: "etf", label: "ETF", color: "#008300"},
    {id: "azioni-etf", label: "Azioni ed ETF", color: "#6250d6"},
    {id: "obbligazioni", label: "Obbligazioni", color: "#e87ba4"},
    {id: "crypto", label: "Crypto", color: "#eda100"},
    {id: "materie", label: "Materie prime", color: "#e34948"},
    {id: "fondi", label: "Fondi", color: "#4f5868"},
    {id: "liquidita", label: "Liquidità", color: "#1baf7a"},
    {id: "derivati", label: "Derivati", color: "#eb6834"},
    {id: "altro", label: "Da classificare", color: "#bcc5d1"},
];

/** Quello che so dei tre conti iniziali, finché non lo cambi o non colleghi il broker. */
const SEED_CONTENT: Record<string, Content> = {
    etoro: {crypto: 100},
    ibkr: {"azioni-etf": 100},
    isybank: {liquidita: 100},
};

export const assetClass = (id: AssetClass) => ASSET_CLASSES.find(item => item.id === id)!;

export type ContentSource = "broker" | "posizioni" | "manuale" | "nessuna";

/** Le quote del conto per classe: dalle posizioni se ci sono, altrimenti da quanto indicato a mano. */
export function sharesOf(account: Account): {shares: Content; source: ContentSource} {
    const items = account.holdings?.items ?? [];
    const total = items.reduce((sum, item) => sum + item.value, 0);
    if (items.length > 0 && total > 0) {
        const shares: Content = {};
        for (const item of items) shares[item.assetClass] = (shares[item.assetClass] ?? 0) + item.value / total * 100;
        return {shares, source: account.holdings!.manual ? "posizioni" : "broker"};
    }
    const manual = account.content ?? SEED_CONTENT[account.id];
    const sum = manual ? Object.values(manual).reduce((a, b) => a + (b ?? 0), 0) : 0;
    if (manual && sum > 0) {
        const shares: Content = {};
        for (const [id, value] of Object.entries(manual)) if (value) shares[id as AssetClass] = value / sum * 100;
        return {shares, source: "manuale"};
    }
    return {shares: {altro: 100}, source: "nessuna"};
}

export interface ClassSlice {
    id: AssetClass;
    label: string;
    color: string;
    value: number;
}

/** Il patrimonio in euro diviso per classe di asset, nell'ordine fisso delle classi. */
export function allocationByClass(items: {account: Account; value: number}[]): ClassSlice[] {
    const totals = new Map<AssetClass, number>();
    for (const {account, value} of items) {
        for (const [id, share] of Object.entries(sharesOf(account).shares)) {
            totals.set(id as AssetClass, (totals.get(id as AssetClass) ?? 0) + value * (share ?? 0) / 100);
        }
    }
    return ASSET_CLASSES.filter(item => Math.abs(totals.get(item.id) ?? 0) > 0.005).map(item => ({...item, value: totals.get(item.id)!}));
}

export interface PositionRow {
    key: string;
    account: Account;
    name: string;
    symbol?: string;
    assetClass: AssetClass;
    /** Nella valuta del conto. */
    value: number;
    euro: number;
    date: string;
    /** Il conto intero, quando non si sa cosa c'è dentro. */
    whole: boolean;
}

/** Tutto ciò che possiedi, dal più grande: le posizioni di ogni conto, o il conto intero se non sono indicate. */
export function positionsOf(accounts: Account[], rates: FxRates | null): PositionRow[] {
    return accounts.flatMap((account): PositionRow[] => {
        const last = latestOf(account);
        const rate = toEur(1, account.currency, rates);
        if (!last || rate === null) return [];
        const items = account.holdings?.items ?? [];
        if (items.length > 0) {
            return items.map((item, i) => ({
                key: `${account.id}-${i}`, account, name: item.name, symbol: item.symbol, assetClass: item.assetClass,
                value: item.value, euro: item.value * rate, date: account.holdings!.date, whole: false,
            }));
        }
        const classes = Object.keys(sharesOf(account).shares) as AssetClass[];
        return [{
            key: account.id, account, name: account.name, assetClass: classes.length === 1 ? classes[0] : "altro",
            value: last.value, euro: last.value * rate, date: last.date, whole: true,
        }];
    }).sort((a, b) => b.euro - a.euro);
}

export interface FinanceData {
    accounts: Account[];
    /** Nasconde patrimonio totale e andamento, per chi guarda lo schermo da dietro. */
    hideTotal?: boolean;
}

/** Solo i conti, senza nessun importo: i saldi li metti tu o arrivano dai broker. */
export const FINANCE_SEED: FinanceData = {
    accounts: [
        {id: "etoro", name: "eToro", site: "https://www.etoro.com", currency: "USD", connector: "etoro", snapshots: []},
        {id: "ibkr", name: "Interactive Brokers", site: "https://www.interactivebrokers.com", currency: "EUR", connector: "ibkr", snapshots: []},
        {id: "isybank", name: "isybank", site: "https://www.isybank.com", currency: "EUR", connector: null, snapshots: []},
    ],
};

export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN"];

export function todayIso(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function daysSince(date: string, today = todayIso()): number {
    return Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${date}T12:00:00`).getTime()) / 86400000);
}

/** Accetta come si scrive davvero un importo: 1.234,56 oppure 1234.56 oppure € 1 234. */
export function parseAmount(text: string): number | null {
    let clean = text.replace(/[^\d,.-]/g, "");
    if (!/\d/.test(clean)) return null;
    const comma = clean.lastIndexOf(",");
    const dot = clean.lastIndexOf(".");
    if (comma >= 0 && dot >= 0) {
        // Il separatore che viene per ultimo è quello dei decimali.
        const decimal = comma > dot ? "," : ".";
        const thousands = decimal === "," ? "." : ",";
        clean = clean.split(thousands).join("").replace(decimal, ".");
    } else if (comma >= 0) {
        clean = clean.split(".").join("");
        const parts = clean.split(",");
        clean = parts.length > 2 ? parts.join("") : clean.replace(",", ".");
    } else if (dot >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(clean)) {
        clean = clean.split(".").join("");
    }
    const value = Number(clean);
    return Number.isFinite(value) ? value : null;
}

export function toEur(value: number, currency: string, rates: FxRates | null): number | null {
    if (currency === "EUR") return value;
    const rate = rates?.rates[currency];
    return rate ? value / rate : null;
}

export const latestOf = (account: Account): DatePoint | null => account.snapshots[account.snapshots.length - 1] ?? null;

/** Un saldo per giorno: il più recente vince e l'elenco resta in ordine di data. */
export function mergeSnapshots(current: DatePoint[], incoming: DatePoint[]): DatePoint[] {
    const byDate = new Map(current.map(point => [point.date, point.value]));
    for (const point of incoming) byDate.set(point.date, point.value);
    return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({date, value}));
}

/**
 * Il totale in euro giorno per giorno. Fra un saldo e il successivo un conto vale l'ultimo noto,
 * e un conto entra nel totale solo dal suo primo saldo.
 */
export function totalSeries(accounts: Account[], rates: FxRates | null): DatePoint[] {
    const usable = accounts.filter(account => account.snapshots.length > 0 && toEur(1, account.currency, rates) !== null);
    const dates = [...new Set(usable.flatMap(account => account.snapshots.map(point => point.date)))].sort();
    return dates.map(date => ({
        date,
        value: usable.reduce((sum, account) => {
            let known: number | null = null;
            for (const point of account.snapshots) {
                if (point.date > date) break;
                known = point.value;
            }
            return known === null ? sum : sum + toEur(known, account.currency, rates)!;
        }, 0),
    }));
}

export type Range = "1m" | "3m" | "6m" | "1y" | "all";

export const RANGES: {value: Range; label: string}[] = [
    {value: "1m", label: "1M"},
    {value: "3m", label: "3M"},
    {value: "6m", label: "6M"},
    {value: "1y", label: "1A"},
    {value: "all", label: "Tutto"},
];

export function inRange(points: DatePoint[], range: Range, today = todayIso()): DatePoint[] {
    if (range === "all") return points;
    const start = new Date(`${today}T12:00:00`);
    if (range === "1m") start.setMonth(start.getMonth() - 1);
    if (range === "3m") start.setMonth(start.getMonth() - 3);
    if (range === "6m") start.setMonth(start.getMonth() - 6);
    if (range === "1y") start.setFullYear(start.getFullYear() - 1);
    const from = start.toISOString().slice(0, 10);
    return points.filter(point => point.date >= from);
}

/** L'italiano di default scrive 1234 senza punto: qui le migliaia si separano sempre, come su un estratto conto. */
const ALWAYS_GROUP = {useGrouping: "always"} as unknown as Intl.NumberFormatOptions;

export function money(value: number, currency = "EUR", digits = 2): string {
    return value.toLocaleString("it-IT", {...ALWAYS_GROUP, style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits});
}

export function count(value: number, digits = 0): string {
    return value.toLocaleString("it-IT", {...ALWAYS_GROUP, maximumFractionDigits: digits});
}

export function moneyAxis(value: number): string {
    if (Math.abs(value) >= 1e6) return `${count(value / 1e6, 1)} Mln €`;
    if (Math.abs(value) >= 1e4) return `${count(value / 1e3)}k €`;
    return `${count(value)} €`;
}
