import {unzip} from "fflate";
import type {CloudData} from "../../api/vault.ts";
import type {DayStats, HeartZones, Workout} from "./health.ts";
import {sportKey as sportKeyOf} from "./sports.ts";

/*
 * Legge i dati di Mi Fitness: i CSV dell'export, anche enormi, letti a pezzi su questo computer,
 * oppure le stesse righe arrivate dal cloud. Xiaomi non documenta il formato: le righe che
 * non si capiscono si contano e si saltano, senza inventare niente.
 */

export interface ImportResult {
    workouts: Workout[];
    days: DayStats[];
    rows: number;
    skipped: number;
    files: number;
    birthYear?: number;
}

export class ImportError extends Error {}

export function parseCsvLine(line: string): string[] {
    const fields: string[] = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (quoted) {
            if (char === '"') {
                if (line[i + 1] === '"') {
                    current += '"';
                    i++;
                } else {
                    quoted = false;
                }
            } else {
                current += char;
            }
        } else if (char === '"') {
            quoted = true;
        } else if (char === ",") {
            fields.push(current);
            current = "";
        } else {
            current += char;
        }
    }
    fields.push(current);
    return fields;
}

/** Nel file delle misure l'intera riga è avvolta tra virgolette, con dentro un campo JSON. */
export function splitRecord(raw: string): string[] {
    let line = raw.replace(/^﻿/, "").trim();
    if (/^"[^"]*,/.test(line) && line.endsWith('"')) line = line.slice(1, -1);
    return parseCsvLine(line);
}

function parseValue(text: string | undefined): Record<string, unknown> | null {
    if (!text) return null;
    for (const candidate of [text, text.replace(/""/g, '"')]) {
        try {
            const value: unknown = JSON.parse(candidate);
            return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
        } catch {
            // Si prova la forma successiva; altrimenti è una riga da saltare.
        }
    }
    return null;
}

const numberOf = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const positive = (value: unknown): number | undefined => {
    const number = numberOf(value);
    return number !== null && number > 0 ? number : undefined;
};

/** Il giorno sul calendario di chi ha registrato il dato: il fuso è in quarti d'ora rispetto a UTC. */
export function localDay(seconds: number, timezone: unknown): string {
    const quarter = numberOf(timezone);
    if (quarter !== null) return new Date((seconds + quarter * 900) * 1000).toISOString().slice(0, 10);
    const date = new Date(seconds * 1000);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Xiaomi non dice se una durata è in minuti o secondi: lo capisce confrontandola con orari di inizio e fine. */
function sleepMinutes(duration: number, span: number | null): number {
    if (span && span > 0) return Math.abs(duration * 60 - span) < Math.abs(duration - span) ? duration : duration / 60;
    return duration > 1440 ? duration / 60 : duration;
}

function zonesOf(value: Record<string, unknown>, suffix: "hrm" | "hr"): HeartZones | undefined {
    const read = (name: string) => numberOf(value[suffix === "hrm" ? `hrm_${name}_duration` : `${name}_hr_zone_duration`]);
    const zones = {warmUp: read("warm_up"), fatBurn: read("fat_burning"), aerobic: read("aerobic"), anaerobic: read("anaerobic"), extreme: read("extreme")};
    if (Object.values(zones).every(zone => zone === null)) return undefined;
    return {warmUp: zones.warmUp ?? 0, fatBurn: zones.fatBurn ?? 0, aerobic: zones.aerobic ?? 0, anaerobic: zones.anaerobic ?? 0, extreme: zones.extreme ?? 0};
}

class Collector {
    readonly workouts = new Map<string, Workout>();
    readonly minuteSteps = new Map<string, Map<number, number>>();
    readonly days = new Map<string, DayStats>();
    readonly sleep = new Map<string, {minutes: number; score: number | null; detailed: boolean}>();
    readonly resting = new Map<string, {time: number; bpm: number}>();
    birthYear: number | undefined;
    rows = 0;
    skipped = 0;

    private day(date: string): DayStats {
        let day = this.days.get(date);
        if (!day) {
            day = {date};
            this.days.set(date, day);
        }
        return day;
    }

    private addSleep(day: string, minutes: number, score: number | null, detailed: boolean): void {
        if (minutes <= 0 || minutes > 1440) return;
        const known = this.sleep.get(day);
        // Il riepilogo completo della notte vince su una registrazione parziale.
        if (known && known.detailed && !detailed) return;
        if (known && known.detailed === detailed && known.minutes >= minutes) return;
        this.sleep.set(day, {minutes, score: score ?? known?.score ?? null, detailed});
    }

    /** Il riepilogo di un giorno: è l'unica fonte per zone, battito a riposo e calorie. */
    addDaily(key: string, rowTime: number, value: Record<string, unknown>): void {
        const time = numberOf(value.time) ?? numberOf(value.date_time) ?? rowTime;
        const date = localDay(time, value.timezone);
        const day = this.day(date);
        switch (key) {
            case "steps":
                if (positive(value.steps)) day.steps = Math.max(day.steps ?? 0, positive(value.steps)!);
                if (positive(value.distance)) day.km = Math.round(positive(value.distance)! / 10) / 100;
                break;
            case "heart_rate":
                day.restingHr = positive(value.avg_rhr) ?? day.restingHr;
                day.avgHr = positive(value.avg_hr) ?? day.avgHr;
                day.minHr = positive(value.min_hr) ?? day.minHr;
                day.maxHr = positive(value.max_hr) ?? day.maxHr;
                day.zones = zonesOf(value, "hr") ?? day.zones;
                break;
            case "calories":
                day.calories = positive(value.calories) ?? day.calories;
                break;
            case "intensity":
                day.intensityMinutes = positive(value.duration) ?? day.intensityMinutes;
                break;
            case "valid_stand":
                day.standHours = positive(value.count) ?? day.standHours;
                break;
            case "spo2":
                day.spo2 = positive(value.avg_spo2) ?? positive(value.avg) ?? day.spo2;
                break;
            case "stress":
                day.stress = positive(value.avg_stress) ?? positive(value.avg) ?? day.stress;
                break;
            case "sleep": {
                const duration = numberOf(value.total_duration);
                if (duration !== null) this.addSleep(date, sleepMinutes(duration, null), numberOf(value.sleep_score), true);
                break;
            }
            default:
        }
    }

    addFitness(key: string, rowTime: number, value: Record<string, unknown>): void {
        const time = numberOf(value.time) ?? numberOf(value.date_time) ?? rowTime;
        switch (key) {
            case "steps": {
                const steps = numberOf(value.steps);
                if (steps === null || steps < 0) throw new ImportError();
                const date = localDay(time, value.timezone);
                let minutes = this.minuteSteps.get(date);
                if (!minutes) {
                    minutes = new Map();
                    this.minuteSteps.set(date, minutes);
                }
                // Più dispositivi possono registrare lo stesso minuto: conta una volta sola.
                minutes.set(time, Math.max(minutes.get(time) ?? 0, steps));
                return;
            }
            case "resting_heart_rate": {
                const bpm = numberOf(value.bpm);
                if (bpm === null || bpm <= 0) throw new ImportError();
                const date = localDay(time, value.timezone);
                const known = this.resting.get(date);
                if (!known || known.time <= time) this.resting.set(date, {time, bpm});
                return;
            }
            case "sleep": {
                const segments = Array.isArray(value.segment_details) ? value.segment_details as Record<string, unknown>[] : [];
                let span = 0;
                let wake: {time: number; timezone: unknown} | null = null;
                for (const segment of segments) {
                    const bed = numberOf(segment.bedtime);
                    const up = numberOf(segment.wake_up_time);
                    if (bed === null || up === null) continue;
                    span += up - bed;
                    if (!wake || up > wake.time) wake = {time: up, timezone: segment.timezone ?? value.timezone};
                }
                const duration = numberOf(value.total_duration);
                const minutes = duration !== null ? sleepMinutes(duration, span || null) : span / 60;
                const date = wake ? localDay(wake.time, wake.timezone) : localDay(time, value.timezone);
                this.addSleep(date, minutes, numberOf(value.sleep_score), true);
                return;
            }
            case "watch_night_sleep": {
                const bed = numberOf(value.bedtime);
                const up = numberOf(value.wake_up_time);
                if (bed === null || up === null) throw new ImportError();
                const duration = numberOf(value.duration);
                const span = up - bed;
                this.addSleep(localDay(up, value.timezone), duration !== null ? sleepMinutes(duration, span) : span / 60, numberOf(value.sleep_score), false);
                return;
            }
            case "training_load":
                this.day(localDay(time, value.timezone)).load = positive(value.wtl_sum);
                return;
            case "vitality":
                this.day(localDay(time, value.timezone)).vitality = positive(value.latest_accumulated_vitality);
                return;
            case "vo2_max":
                this.day(localDay(time, value.timezone)).vo2Max = positive(value.vo2_max) ?? positive(value.vo2max) ?? positive(value.value);
                return;
            case "weight":
                this.day(localDay(time, value.timezone)).weight = positive(value.weight);
                return;
            default:
        }
    }

    addSport(sportKey: string, rowTime: number, value: Record<string, unknown>): void {
        const start = numberOf(value.start_time) ?? rowTime;
        const end = numberOf(value.end_time);
        const seconds = numberOf(value.duration) ?? (end !== null ? end - start : null);
        if (!start || seconds === null || seconds <= 0) throw new ImportError();
        const type = numberOf(value.sport_type);
        // Nell'export l'attività è già un nome; nel cloud è un numero.
        const sport = sportKey && sportKey !== "sport_record" ? sportKey : sportKeyOf(type);
        const distance = positive(value.distance);
        const id = `mi-${start}`;
        const round = (number: number | undefined) => number === undefined ? undefined : Math.round(number * 10) / 10;
        const workout: Workout = {
            id,
            sport,
            date: localDay(start, value.timezone),
            start,
            minutes: Math.round(seconds / 60 * 10) / 10,
            ...(distance ? {km: Math.round(distance / 10) / 100} : {}),
            kcal: positive(value.total_cal) ?? positive(value.calories),
            avgHr: positive(value.avg_hrm),
            maxHr: positive(value.max_hrm),
            minHr: positive(value.min_hrm),
            zones: zonesOf(value, "hrm"),
            load: positive(value.train_load),
            loadLevel: numberOf(value.train_load_level) ?? undefined,
            effect: round(positive(value.train_effect)),
            anaerobicEffect: round(positive(value.anaerobic_train_effect)),
            recoveryHours: positive(value.recover_time),
            vitality: positive(value.vitality),
            steps: positive(value.steps),
            source: "mi-fitness",
        };
        // Il salvataggio in JSON toglie comunque i campi vuoti; così restano fuori subito.
        for (const key of Object.keys(workout) as (keyof Workout)[]) if (workout[key] === undefined) delete workout[key];
        this.workouts.set(id, workout);
    }

    finish(files: number): ImportResult {
        for (const [date, minutes] of this.minuteSteps) {
            let total = 0;
            minutes.forEach(steps => { total += steps; });
            const day = this.day(date);
            if (total > (day.steps ?? 0)) day.steps = total;
        }
        for (const [date, sleep] of this.sleep) {
            const day = this.day(date);
            day.sleepMinutes = Math.round(sleep.minutes);
            if (sleep.score) day.sleepScore = sleep.score;
        }
        for (const [date, resting] of this.resting) this.day(date).restingHr = resting.bpm;
        const days = [...this.days.values()]
            .filter(day => Object.keys(day).length > 1)
            .map(day => JSON.parse(JSON.stringify(day)) as DayStats)
            .sort((a, b) => a.date.localeCompare(b.date));
        return {
            workouts: [...this.workouts.values()].sort((a, b) => a.start - b.start),
            days,
            rows: this.rows,
            skipped: this.skipped,
            files,
            ...(this.birthYear ? {birthYear: this.birthYear} : {}),
        };
    }
}

async function forEachLine(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
    const reader = stream.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
    let rest = "";
    for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        const parts = (rest + value).split(/\r?\n/);
        rest = parts.pop() ?? "";
        for (const part of parts) onLine(part);
    }
    if (rest) onLine(rest);
}

/** Ogni tabella ha colonne sue: si riconosce dall'intestazione, non dal nome del file. */
async function readTable(stream: ReadableStream<Uint8Array>, collector: Collector): Promise<boolean> {
    let columns: Map<string, number> | null = null;
    let table: "fitness" | "daily" | "sport" | "member" | "other" = "other";
    await forEachLine(stream, line => {
        if (!line.trim()) return;
        const fields = splitRecord(line);
        if (!columns) {
            columns = new Map(fields.map((field, i) => [field.trim().toLowerCase(), i]));
            if (columns.has("key") && columns.has("value") && columns.has("time")) {
                if (columns.has("category") || columns.has("categroy")) table = "sport";
                else if (columns.has("tag") && !columns.has("did")) table = "daily";
                else if (!columns.has("tag")) table = "fitness";
            } else if (columns.has("birth") && columns.has("xiaomiid")) {
                table = "member";
            }
            return;
        }
        if (table === "other") return;
        if (table === "member") {
            const year = Number((fields[columns.get("birth")!] ?? "").slice(0, 4));
            if (year > 1900 && year < 2100) collector.birthYear = year;
            return;
        }
        collector.rows++;
        const key = fields[columns.get("key")!];
        const time = Number(fields[columns.get("time")!]);
        const value = parseValue(fields[columns.get("value")!]);
        if (!key || !value) {
            collector.skipped++;
            return;
        }
        try {
            if (table === "sport") collector.addSport(key, time, value);
            else if (table === "daily") {
                // Le tabelle riassuntive hanno anche settimane e segnaposti: qui servono solo i giorni.
                if (fields[columns.get("tag")!] === "daily_report") collector.addDaily(key, time, value);
            } else collector.addFitness(key, time, value);
        } catch (err) {
            if (!(err instanceof ImportError)) throw err;
            collector.skipped++;
        }
    });
    return table !== "other" && table !== "member";
}

const isZip = (file: File) => /\.zip$/i.test(file.name);

function unpack(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
    return new Promise((resolve, reject) => {
        unzip(bytes, {filter: file => /\.csv$/i.test(file.name) && file.compression !== 99}, (err, data) => {
            if (err) reject(err);
            else resolve(data);
        });
    });
}

export async function importMiFitness(files: File[], onProgress: (text: string) => void): Promise<ImportResult> {
    const collector = new Collector();
    let tables = 0;
    for (const file of files) {
        onProgress(`Leggo ${file.name}…`);
        if (isZip(file)) {
            const bytes = new Uint8Array(await file.arrayBuffer());
            // Il primo bit dei flag del file segnala la cifratura: l'export di Xiaomi di solito ce l'ha.
            if (bytes.length > 7 && bytes[6] & 1) {
                throw new ImportError("Questo zip è protetto dalla password che Xiaomi ti ha mandato. Estrailo con quella password e trascina qui i file .csv.");
            }
            let content: Record<string, Uint8Array>;
            try {
                content = await unpack(bytes);
            } catch (err) {
                console.error(err);
                throw new ImportError("Non riesco ad aprire questo zip: se ha una password, estrailo e trascina qui i file .csv.");
            }
            for (const data of Object.values(content)) {
                if (await readTable(new Blob([data as Uint8Array<ArrayBuffer>]).stream(), collector)) tables++;
            }
        } else if (await readTable(file.stream(), collector)) {
            tables++;
        }
    }
    if (tables === 0) {
        throw new ImportError("Non ho trovato tabelle di Mi Fitness. Servono i file hlth_center_fitness_data.csv e hlth_center_sport_record.csv dell'export.");
    }
    return collector.finish(tables);
}

/** Le stesse regole dell'export, applicate alle righe arrivate dal cloud. */
export function fromCloud(data: CloudData): ImportResult {
    const collector = new Collector();
    const each = (rows: CloudData["sport"], add: (row: CloudData["sport"][number], value: Record<string, unknown>) => void) => {
        for (const row of rows) {
            collector.rows++;
            const value = parseValue(row.value);
            if (!value) {
                collector.skipped++;
                continue;
            }
            try {
                add(row, value);
            } catch (err) {
                if (!(err instanceof ImportError)) throw err;
                collector.skipped++;
            }
        }
    };
    each(data.sport, (row, value) => collector.addSport(row.key, row.time, value));
    each(data.daily, (row, value) => collector.addDaily(row.key, row.time, value));
    each(data.fitness, (row, value) => collector.addFitness(row.key, row.time, value));
    return collector.finish(3);
}

/** Cartelle trascinate: si raccolgono tutti i file che contengono. */
export async function filesFromDrop(items: DataTransferItemList, fallback: FileList): Promise<File[]> {
    const entries = [...items].filter(item => item.kind === "file").map(item => item.webkitGetAsEntry()).filter((entry): entry is FileSystemEntry => entry !== null);
    if (entries.length === 0) return [...fallback];
    const files: File[] = [];
    const walk = async (entry: FileSystemEntry): Promise<void> => {
        if (entry.isFile) {
            files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
            return;
        }
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        for (;;) {
            const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
            if (batch.length === 0) return;
            for (const child of batch) await walk(child);
        }
    };
    for (const entry of entries) await walk(entry);
    return files;
}
