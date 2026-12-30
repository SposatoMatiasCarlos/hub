/*
 * Libretto universitario: esami, CFU e medie.
 * Le medie si calcolano solo sugli esami con voto; idoneità e attività in sovrannumero non entrano.
 */

export type ExamState = "passed" | "attended" | "planned";

export interface Exam {
    id: string;
    code: string;
    name: string;
    cfu: number;
    /** Anno di corso, se noto. */
    year: number | null;
    state: ExamState;
    grade: number | null;
    honors: boolean;
    /** Idoneità o giudizio senza voto. */
    judgment: string | null;
    date: string | null;
    /** In sovrannumero: non conta per la laurea. */
    extra: boolean;
}

export interface OfficialAverages {
    weighted: number | null;
    arithmetic: number | null;
    at: string;
}

/** Un corso di laurea: chi è iscritto a due ne ha due, ognuno con i suoi CFU e le sue medie. */
export interface Career {
    id: string;
    course: string;
    matricola: string | null;
    exams: Exam[];
    totalCfu: number | null;
    official: OfficialAverages | null;
    updatedAt: string | null;
}

export interface StudyData {
    careers: Career[];
}

export const STUDY_SEED: StudyData = {careers: []};

export function newCareer(course: string, matricola: string | null = null): Career {
    return {id: crypto.randomUUID(), course, matricola, exams: [], totalCfu: null, official: null, updatedAt: null};
}

/** I dati salvati quando il corso era uno solo diventano il primo corso. */
export function normalizeStudy(raw: unknown): StudyData {
    const data = raw as Partial<StudyData> & {exams?: Exam[]; course?: string | null; totalCfu?: number | null; official?: OfficialAverages | null; updatedAt?: string | null};
    if (Array.isArray(data.careers)) return {careers: data.careers.map(career => ({...career, exams: career.exams.map(exam => ({...exam, name: cleanText(exam.name)}))}))};
    if (!data.exams?.length) return STUDY_SEED;
    return {careers: [{...newCareer(data.course ?? "Il mio corso"), exams: data.exams, totalCfu: data.totalCfu ?? null, official: data.official ?? null, updatedAt: data.updatedAt ?? null}]};
}

export const STATE_LABELS: Record<ExamState, string> = {passed: "Superato", attended: "Frequentato", planned: "Da fare"};

const newId = () => crypto.randomUUID();

/** Il sito lascia spazi invisibili in coda ai nomi. */
const cleanText = (text: string) => text.replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
const normal = (text: string) => cleanText(text).toLocaleLowerCase("it-IT");
/** Il codice decide, se ci sono entrambi: due attività diverse possono chiamarsi allo stesso modo. */
const sameExam = (a: Exam, b: Exam) => a.code !== "" && b.code !== "" ? normal(a.code) === normal(b.code) : normal(a.name) === normal(b.name);

/** Un esame superato non torna "da fare" perché lo si legge da una pagina che non riporta il voto, come il piano di studi. */
const stepsBack = (known: Exam, incoming: Exam) => known.state === "passed" && incoming.state !== "passed";

/** Gli esami importati aggiornano quelli già presenti con lo stesso codice o nome; gli altri restano. */
export function mergeExams(current: Exam[], incoming: Exam[]): Exam[] {
    const merged = [...current];
    for (const exam of incoming) {
        const at = merged.findIndex(item => sameExam(item, exam));
        if (at < 0) merged.push(exam);
        else if (!stepsBack(merged[at], exam)) merged[at] = {...exam, id: merged[at].id, code: exam.code || merged[at].code};
    }
    return merged;
}

/** Che cosa cambierebbe davvero: è questo che si vuole vedere quando si aggiorna. */
export function diffExams(current: Exam[], incoming: Exam[]): {added: Exam[]; changed: Exam[]} {
    const added: Exam[] = [];
    const changed: Exam[] = [];
    for (const exam of incoming) {
        const known = current.find(item => sameExam(item, exam));
        if (!known) added.push(exam);
        else if (!stepsBack(known, exam) && (known.state !== exam.state || known.grade !== exam.grade || known.honors !== exam.honors || known.date !== exam.date || known.cfu !== exam.cfu)) changed.push(exam);
    }
    return {added, changed};
}

export interface StudySummary {
    cfuPassed: number;
    cfuPending: number;
    passedCount: number;
    pendingCount: number;
    gradedCount: number;
    gradedCfu: number;
    gradeSum: number;
    arithmetic: number | null;
    weighted: number | null;
    /** Media ponderata riportata su 110, senza punti aggiuntivi. */
    base110: number | null;
}

export function summarize(exams: Exam[]): StudySummary {
    const counted = exams.filter(exam => !exam.extra);
    const passed = counted.filter(exam => exam.state === "passed");
    const graded = passed.filter(exam => exam.grade !== null);
    const gradedCfu = graded.reduce((sum, exam) => sum + exam.cfu, 0);
    const gradeSum = graded.reduce((sum, exam) => sum + exam.grade! * exam.cfu, 0);
    const weighted = gradedCfu > 0 ? gradeSum / gradedCfu : null;
    return {
        cfuPassed: passed.reduce((sum, exam) => sum + exam.cfu, 0),
        cfuPending: counted.filter(exam => exam.state !== "passed").reduce((sum, exam) => sum + exam.cfu, 0),
        passedCount: passed.length,
        pendingCount: counted.length - passed.length,
        gradedCount: graded.length,
        gradedCfu,
        gradeSum,
        arithmetic: graded.length > 0 ? graded.reduce((sum, exam) => sum + exam.grade!, 0) / graded.length : null,
        weighted,
        base110: weighted !== null ? weighted * 110 / 30 : null,
    };
}

/** Che media serve nei CFU che mancano per arrivare a quella voluta. */
export function averageNeeded(summary: StudySummary, target: number, remainingCfu: number): number | null {
    if (remainingCfu <= 0) return null;
    return (target * (summary.gradedCfu + remainingCfu) - summary.gradeSum) / remainingCfu;
}

export interface GradeBucket {
    key: string;
    label: string;
    detail: string;
    value: number;
}

/** Quante volte per ogni voto, compresi quelli mai presi: la forma della distribuzione si legge meglio. */
export function gradeBuckets(exams: Exam[]): GradeBucket[] {
    const graded = exams.filter(exam => exam.state === "passed" && exam.grade !== null);
    const buckets: GradeBucket[] = [];
    for (let grade = 18; grade <= 30; grade++) {
        buckets.push({key: String(grade), label: String(grade), detail: `Voto ${grade}`, value: graded.filter(exam => exam.grade === grade && !exam.honors).length});
    }
    buckets.push({key: "30L", label: "30L", detail: "30 e lode", value: graded.filter(exam => exam.honors).length});
    return buckets;
}

export function gradeLabel(exam: Exam): string {
    if (exam.state !== "passed") return "—";
    if (exam.grade !== null) return exam.honors ? "30 e lode" : String(exam.grade);
    return exam.judgment ?? "Superato";
}

// --- Importazione.

export class StudyImportError extends Error {}

const isoFromItalian = (text: string): string | null => {
    const match = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(text);
    if (!match) return null;
    const [, day, month, year] = match;
    const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    return Number.isNaN(new Date(`${iso}T12:00:00Z`).getTime()) ? null : iso;
};

interface Esse3Row {
    adCod?: string;
    adDes?: string;
    annoCorso?: number;
    stato?: string;
    peso?: number;
    sovranFlg?: number;
    superataFlg?: number;
    esito?: {
        modValCod?: string;
        supEsaFlg?: number;
        voto?: number | null;
        lodeFlg?: number;
        tipoGiudDes?: string | null;
        tipoGiudCod?: string | null;
        dataEsa?: string | null;
    } | null;
}

/** Dalle righe del servizio ESSE3 `libretti/{matId}/righe/`, con i suoi nomi di campo. */
export function fromEsse3Rows(rows: unknown[]): Exam[] {
    return rows.flatMap(row => {
        const item = row as Esse3Row;
        if (!item.adDes || typeof item.peso !== "number") return [];
        const esito = item.esito ?? null;
        const passed = item.stato === "S" || item.superataFlg === 1 || esito?.supEsaFlg === 1;
        const grade = passed && typeof esito?.voto === "number" && esito.voto > 0 ? esito.voto : null;
        const exam: Exam = {
            id: newId(),
            code: item.adCod ?? "",
            name: item.adDes,
            cfu: item.peso,
            year: item.annoCorso ?? null,
            state: passed ? "passed" : item.stato === "F" ? "attended" : "planned",
            grade,
            honors: grade !== null && esito?.lodeFlg === 1,
            judgment: passed && grade === null ? esito?.tipoGiudDes ?? esito?.tipoGiudCod ?? "Idoneo" : null,
            date: passed && esito?.dataEsa ? isoFromItalian(esito.dataEsa) : null,
            extra: item.sovranFlg === 1,
        };
        return [exam];
    });
}

const JUDGMENT = /\b(idoneo|idonea|idoneit[aà]|approvato|approvata|superato|superata|assolto|ido|app|sup)\b/i;
const HONORS = /\b30\s*(?:e\s*)?l(?:ode)?\b/i;
const CODE = /^([A-Z][A-Z0-9_]*\d[A-Z0-9_]*)\s*(?:[-–—:]\s*)?/;

interface Columns {
    name: number;
    cfu: number;
    grade: number;
    date: number;
    year: number;
    state: number;
}

/** L'intestazione di una tabella di esami dice dove sta ogni dato: molto più sicuro che indovinarlo. */
function readColumns(cells: string[]): Columns | null {
    const find = (pattern: RegExp) => cells.findIndex(cell => pattern.test(cell));
    const name = find(/attivit|insegnament|^esame\b/i);
    const cfu = find(/\bcfu\b|credit|\bpeso\b/i);
    if (name < 0 || cfu < 0) return null;
    return {name, cfu, grade: find(/voto|esito|giudizio/i), date: find(/\bdata\b/i), year: find(/anno di corso|anno corso|^anno$/i), state: find(/^stato/i)};
}

function parseRow(cells: string[], columns: Columns): Exam | null {
    const cell = (at: number) => cleanText(at >= 0 ? cells[at] ?? "" : "");
    const nameCell = cell(columns.name);
    const codeMatch = CODE.exec(nameCell);
    const name = (codeMatch ? nameCell.slice(codeMatch[0].length) : nameCell).trim();
    const cfuText = cell(columns.cfu);
    if (!/[a-zà-ú]{3}/i.test(name) || !NUMBER.test(cfuText)) return null;
    const cfu = toNumber(cfuText);
    if (!cfu || cfu > 60) return null;

    const result = cell(columns.grade);
    const date = isoFromItalian(cell(columns.date)) ?? isoFromItalian(result);
    const bare = result.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b/g, " ");
    const honors = HONORS.test(bare);
    const gradeMatch = /\b(1[89]|2\d|30)\b/.exec(bare);
    const grade = honors ? 30 : gradeMatch ? Number(gradeMatch[1]) : null;
    const judgment = grade === null ? JUDGMENT.exec(bare)?.[1] ?? null : null;
    const state = cell(columns.state);
    const passed = grade !== null || judgment !== null || date !== null || /superat/i.test(state);
    const yearMatch = /\b([1-6])\b/.exec(cell(columns.year));
    return {
        id: newId(),
        code: codeMatch?.[1] ?? "",
        name,
        cfu,
        year: yearMatch ? Number(yearMatch[1]) : null,
        state: passed ? "passed" : /frequent/i.test(state) ? "attended" : "planned",
        grade,
        honors: honors && grade === 30,
        judgment: passed && grade === null ? judgment ?? "Superato" : null,
        date,
        extra: /sovrannumer/i.test(cells.join(" ")),
    };
}

const NUMBER = /^\d{1,2}([.,]\d)?$/;
/** Intestazioni, piè di pagina e totali di un libretto: hanno numeri, ma non sono esami. */
const NOT_AN_EXAM = /^(pagina|page|totale|totali|media|medie|cfu|crediti|anno|matricola|stampato|data)\b/i;
const toNumber = (text: string) => Number(text.replace(",", "."));

/**
 * Una riga del libretto, copiata dal sito o da un PDF: anno di corso, codice e nome, CFU, poi voto e data.
 * I numeri si leggono dalla fine della riga, perché anche un nome può finire con un numero ("Geometria 2").
 */
function parseLine(raw: string): Exam | null {
    let line = raw.replace(/\u00a0/g, " ");
    // L'anno accademico e la data confonderebbero i numeri.
    const date = isoFromItalian(line);
    line = line.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{4}\b/g, " ").replace(/\b\d{4}\s*[/-]\s*\d{2,4}\b/g, " ");
    const honors = HONORS.test(line);
    line = line.replace(HONORS, " 30 ").replace(/\b(\d{2})\s*\/\s*30\b/g, " $1 ");
    const judgment = JUDGMENT.exec(line.split(/\s+/).slice(-4).join(" "))?.[1] ?? null;
    if (judgment) line = line.replace(new RegExp(`\\b${judgment}\\b(?!.*\\b${judgment}\\b)`), " ");
    const tokens = line.split(/\s+/).filter(token => token && !/^[-–—|:]+$/.test(token));

    let year: number | null = null;
    if (/^[1-6]$/.test(tokens[0] ?? "") && tokens.length > 2) year = Number(tokens.shift());

    // La coda di soli numeri: CFU, ed eventualmente il voto.
    let start = tokens.length;
    while (start > 0 && NUMBER.test(tokens[start - 1])) start--;
    const tail = tokens.slice(start).map(toNumber);
    if (tail.length === 0) return null;
    const last = tail[tail.length - 1];
    const hasGrade = tail.length >= 2 && Number.isInteger(last) && last >= 18 && last <= 30;
    const grade = hasGrade ? last : null;
    const cfu = hasGrade ? tail[tail.length - 2] : last;
    if (!cfu || cfu > 60) return null;
    // Ciò che avanza nella coda apparteneva al nome.
    const nameTokens = [...tokens.slice(0, start), ...tokens.slice(start, tokens.length - (hasGrade ? 2 : 1))];
    const rest = nameTokens.join(" ");
    const codeMatch = CODE.exec(rest);
    const code = codeMatch?.[1] ?? "";
    const name = (codeMatch ? rest.slice(codeMatch[0].length) : rest).trim();
    if (!/[a-zà-ú]{3}/i.test(name) || NOT_AN_EXAM.test(name)) return null;
    const passed = grade !== null || judgment !== null || date !== null;
    return {
        id: newId(),
        code,
        name,
        cfu,
        year,
        state: passed ? "passed" : "planned",
        grade,
        honors: honors && grade === 30,
        judgment: passed && grade === null ? judgment ?? "Superato" : null,
        date,
        extra: /sovrannumer/i.test(raw),
    };
}

export interface StudyImport {
    exams: Exam[];
    skipped: number;
    /** Le righe non capite, da mostrare: nessun esame deve sparire in silenzio. */
    skippedRows?: string[];
    source: "esse3" | "testo";
    /** Dalla risposta delle statistiche di ESSE3. */
    totalCfu?: number | null;
    official?: OfficialAverages | null;
}

interface Esse3Stats {
    umPesoMax?: number;
    umPesoMin?: number;
    medie?: {tipoMediaCod?: string; base?: number; media?: number}[];
}

function statsImport(stats: Esse3Stats): StudyImport {
    const average = (type: string) => stats.medie?.find(item => item.base === 30 && item.tipoMediaCod === type)?.media ?? null;
    return {
        exams: [],
        skipped: 0,
        source: "esse3",
        totalCfu: stats.umPesoMax ?? stats.umPesoMin ?? null,
        official: {weighted: average("P"), arithmetic: average("A"), at: new Date().toISOString().slice(0, 10)},
    };
}

/** Riconosce le risposte JSON di ESSE3 e il testo copiato dal libretto. Non inventa: ciò che non capisce lo salta e lo conta. */
export function parseStudyText(text: string, onlyTables = false): StudyImport {
    const trimmed = text.trim();
    if (!trimmed) throw new StudyImportError("Non c'è niente da leggere.");
    // Il comando curl contiene la password appena codificata: meglio fermarlo subito.
    if (/^curl\b|Authorization:|Basic\s+[A-Za-z0-9+/=]{8,}/i.test(trimmed)) throw new StudyImportError("Questo è il riquadro curl e contiene la tua password codificata: cancellalo. Serve il riquadro “Response body”.");
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(trimmed);
        } catch {
            throw new StudyImportError("Sembra JSON, ma è incompleto: ricopialo tutto.");
        }
        if (!Array.isArray(parsed) && parsed && typeof parsed === "object" && ("umPesoMax" in parsed || "medie" in parsed)) return statsImport(parsed as Esse3Stats);
        const careers = Array.isArray(parsed) ? parsed.filter(item => typeof (item as {matId?: unknown}).matId === "number" && "cdsDes" in (item as object)) as {matId: number; staMatCod?: string}[] : [];
        if (careers.length > 0) {
            const career = careers.find(item => item.staMatCod === "A") ?? careers[careers.length - 1];
            throw new StudyImportError(`Questa è la lista delle carriere, non il libretto. Il tuo matId è ${career.matId}: inseriscilo in GET /libretti/{matId}/righe/ e incolla quella risposta.`);
        }
        const rows = Array.isArray(parsed) ? parsed : (parsed as {righe?: unknown[]}).righe ?? [];
        const exams = fromEsse3Rows(rows);
        if (exams.length === 0) throw new StudyImportError("In questo JSON non ci sono righe di libretto.");
        return {exams, skipped: rows.length - exams.length, source: "esse3"};
    }

    const exams: Exam[] = [];
    let skipped = 0;
    // Senza togliere le tabulazioni: una cella vuota in testa non deve spostare le colonne.
    const rawLines = text.split(/\r?\n/).filter(line => line.trim());
    const lines = rawLines.map(line => line.trim());
    let columns: Columns | null = null;
    const skippedRows: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const cells = rawLines[i].split("\t");
        if (cells.length >= 2) {
            const header = readColumns(cells);
            if (header) {
                columns = header;
                continue;
            }
            if (columns) {
                // Una tabella più stretta, dopo quella degli esami, non è una riga venuta male.
                if (cells.length <= columns.cfu) continue;
                const row = parseRow(cells, columns);
                if (row) exams.push(row);
                else if (/\d/.test(lines[i])) {
                    skipped++;
                    skippedRows.push(cleanText(lines[i].replace(/\t+/g, " · ")));
                }
                continue;
            }
        }
        // Da una pagina del sito si legge solo ciò che sta sotto un'intestazione d'esami: un importo delle tasse non è un esame.
        if (onlyTables) continue;
        let exam = parseLine(lines[i]);
        // Alcuni siti spezzano ogni cella su una riga: un codice senza CFU si unisce alle celle che seguono, finché sono solo valori.
        if (!exam && CODE.test(lines[i].replace(/^[1-6]\s+/, ""))) {
            let end = i + 1;
            while (end < lines.length && end - i <= 6 && (!/[a-zà-ú]{3}/i.test(lines[end]) || HONORS.test(lines[end]) || JUDGMENT.test(lines[end]))) end++;
            exam = parseLine(lines.slice(i, end).join(" "));
            if (exam) i = end - 1;
        }
        if (exam) exams.push(exam);
        else if (/\d/.test(lines[i])) skipped++;
    }
    if (exams.length === 0) throw new StudyImportError("Non ho riconosciuto nessun esame. Serve almeno nome e CFU su ogni riga.");
    return {exams, skipped, skippedRows, source: "testo"};
}

export function newExam(change: Omit<Exam, "id">): Exam {
    return {...change, id: newId()};
}
