export interface Deadline {
    id: string;
    date: string;
    title: string;
    detail: string;
    /** official: nel calendario dell'Agenzia delle Entrate. expected: atteso con le regole attuali, da verificare. */
    status: "official" | "expected" | "custom";
    source?: string;
}

export interface TaxData {
    done: string[];
    hidden: string[];
    custom: Deadline[];
    edits: Record<string, Pick<Deadline, "date" | "title" | "detail">>;
}

export const TAX_SEED: TaxData = {done: [], hidden: [], custom: [], edits: {}};

const CALENDAR = "https://www1.agenziaentrate.gov.it/servizi/scadenzario/main.php";
const NOVEMBER_2026 = `${CALENDAR}?mesesel=11-2026`;

export const DEADLINES: Deadline[] = [
    {
        id: "2026-redditi",
        date: "2026-11-02",
        title: "Modello Redditi Persone Fisiche 2026",
        detail: "Invio telematico della dichiarazione dei redditi, per chi non ha fatto il 730.",
        status: "official",
        source: NOVEMBER_2026,
    },
    {
        id: "2026-acconto-nov",
        date: "2026-11-30",
        title: "Secondo o unico acconto IRPEF, cedolare, IVIE e IVAFE",
        detail: "Versamento con F24. Se il 730 ha un sostituto d'imposta, di solito lo trattiene lui in busta paga.",
        status: "official",
        source: NOVEMBER_2026,
    },
    {
        id: "2026-imu-saldo",
        date: "2026-12-16",
        title: "Saldo IMU 2026",
        detail: "Solo se hai immobili soggetti a IMU: l'abitazione principale di solito è esclusa.",
        status: "expected",
        source: CALENDAR,
    },
    {
        id: "2027-cu",
        date: "2027-03-16",
        title: "Certificazione Unica 2027",
        detail: "Il datore di lavoro consegna la CU con i redditi del 2026: controlla di averla.",
        status: "expected",
        source: CALENDAR,
    },
    {
        id: "2027-precompilata",
        date: "2027-04-30",
        title: "730/2027 precompilato consultabile",
        detail: "Da qui puoi aprire e controllare la dichiarazione precompilata.",
        status: "expected",
        source: "https://dichiarazioneprecompilata.agenziaentrate.gov.it/",
    },
    {
        id: "2027-imu-acconto",
        date: "2027-06-16",
        title: "Acconto IMU 2027",
        detail: "Solo se hai immobili soggetti a IMU.",
        status: "expected",
        source: CALENDAR,
    },
    {
        id: "2027-saldo-giu",
        date: "2027-06-30",
        title: "Saldo 2026 e primo acconto 2027",
        detail: "IRPEF, cedolare, IVIE e IVAFE con F24, per chi versa in proprio.",
        status: "expected",
        source: CALENDAR,
    },
    {
        id: "2027-730",
        date: "2027-09-30",
        title: "Invio del 730/2027",
        detail: "Ultimo giorno per inviare il 730, da solo o tramite CAF.",
        status: "expected",
        source: "https://www.agenziaentrate.gov.it/portale/730",
    },
    {
        id: "2027-redditi",
        date: "2027-11-02",
        title: "Modello Redditi Persone Fisiche 2027",
        detail: "Invio telematico, per chi non fa il 730 o ha redditi che non può indicarci.",
        status: "expected",
        source: CALENDAR,
    },
    {
        id: "2027-acconto-nov",
        date: "2027-11-30",
        title: "Secondo o unico acconto 2027",
        detail: "IRPEF, cedolare, IVIE e IVAFE con F24, per chi versa in proprio.",
        status: "expected",
        source: CALENDAR,
    },
];

export const GUIDES: {title: string; detail: string; url: string}[] = [
    {title: "Dichiarazione precompilata", detail: "Accedi, controlla e invia il tuo 730", url: "https://dichiarazioneprecompilata.agenziaentrate.gov.it/"},
    {title: "Guida alla precompilata", detail: "Come funziona, passo per passo", url: "https://infoprecompilata.agenziaentrate.gov.it/portale/"},
    {title: "Modello 730", detail: "Modelli e istruzioni ufficiali", url: "https://www.agenziaentrate.gov.it/portale/730"},
    {title: "Modello Redditi e altre dichiarazioni", detail: "Tutti i modelli per i cittadini", url: "https://www.agenziaentrate.gov.it/portale/cittadini/dichiarazioni"},
    {title: "Pagare con F24", detail: "Come compilarlo e dove versare", url: "https://www.agenziaentrate.gov.it/portale/schede/pagamenti/f24"},
    {title: "Area riservata", detail: "Cassetto fiscale, rimborsi e comunicazioni", url: "https://www.agenziaentrate.gov.it/portale/area-riservata"},
    {title: "Scadenzario ufficiale", detail: "Il calendario completo dell'Agenzia", url: CALENDAR},
];

export function allDeadlines(data: TaxData): Deadline[] {
    return [...DEADLINES.filter(item => !data.hidden.includes(item.id)).map(item => ({...item, ...data.edits[item.id]})), ...data.custom]
        .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export function daysUntil(date: string, today: string): number {
    return Math.round((new Date(`${date}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400000);
}

export function countdown(days: number): string {
    if (days === 0) return "Oggi";
    if (days === 1) return "Domani";
    if (days < 0) return days === -1 ? "Ieri" : `${-days} giorni fa`;
    return `Tra ${days} giorni`;
}
