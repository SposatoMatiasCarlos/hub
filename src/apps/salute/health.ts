import {TARGET_HIGH, TARGET_LOW, ZONES, type IntervalAnalysis} from "./heart.ts";
import {sportOf, type Sport} from "./sports.ts";

export interface HeartZones {
    warmUp: number;
    fatBurn: number;
    aerobic: number;
    anaerobic: number;
    extreme: number;
}

export interface Workout {
    id: string;
    /** Chiave di Mi Fitness (outdoor_running) oppure il nome scritto a mano. */
    sport: string;
    /** Il nome che gli hai dato tu: la band chiama "allenamento libero" tutto ciò che non conosce. */
    activity?: string;
    note?: string;
    date: string;
    /** Secondi dal 1970, per ordinare più allenamenti dello stesso giorno. */
    start: number;
    minutes: number;
    km?: number;
    kcal?: number;
    avgHr?: number;
    maxHr?: number;
    minHr?: number;
    /** Secondi in ciascuna zona, come li calcola la band. */
    zones?: HeartZones;
    load?: number;
    loadLevel?: number;
    /** Effetto allenante aerobico e anaerobico, da 0 a 5. */
    effect?: number;
    anaerobicEffect?: number;
    /** Ore di recupero consigliate. */
    recoveryHours?: number;
    vitality?: number;
    steps?: number;
    source: "mi-fitness" | "manuale";
}

export interface DayStats {
    date: string;
    steps?: number;
    km?: number;
    calories?: number;
    sleepMinutes?: number;
    sleepScore?: number;
    restingHr?: number;
    avgHr?: number;
    minHr?: number;
    maxHr?: number;
    /** Secondi di battito in zona, su tutta la giornata. */
    zones?: HeartZones;
    intensityMinutes?: number;
    standHours?: number;
    load?: number;
    vitality?: number;
    vo2Max?: number;
    weight?: number;
    spo2?: number;
    stress?: number;
}

export interface HealthData {
    workouts: Workout[];
    days: DayStats[];
    importedAt: string | null;
    /** Scelta da te; se manca si stima. */
    hrMax?: number;
    birthYear?: number;
    lastSync?: number;
}

export const HEALTH_SEED: HealthData = {workouts: [], days: [], importedAt: null};

/** Gli identificativi di Mi Fitness dipendono solo dall'inizio: lo stesso allenamento non compare mai due volte. */
function workoutKey(workout: Workout): string {
    return workout.source === "mi-fitness" ? `mi-${workout.start}` : workout.id;
}

/** Unisce i dati nuovi a quelli che ci sono: il nome e la nota scritti da te restano. */
export function mergeHealth(current: HealthData, incoming: {workouts: Workout[]; days: DayStats[]; birthYear?: number}): HealthData {
    const workouts = new Map(current.workouts.map(workout => [workoutKey(workout), workout]));
    for (const workout of incoming.workouts) workouts.set(workoutKey(workout), {...workouts.get(workoutKey(workout)), ...workout, id: workoutKey(workout)});
    const days = new Map(current.days.map(day => [day.date, day]));
    for (const day of incoming.days) days.set(day.date, {...days.get(day.date), ...day});
    return {
        ...current,
        workouts: [...workouts.values()].sort((a, b) => a.start - b.start),
        days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
        importedAt: new Date().toISOString(),
        ...(incoming.birthYear ? {birthYear: incoming.birthYear} : {}),
    };
}

export type Period = "30" | "90" | "365" | "all";

export const PERIODS: {value: Period; label: string}[] = [
    {value: "30", label: "30 giorni"},
    {value: "90", label: "90 giorni"},
    {value: "365", label: "1 anno"},
    {value: "all", label: "Tutto"},
];

export function daysBefore(today: string, count: number): string {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - count);
    return date.toISOString().slice(0, 10);
}

export const daysBetween = (first: string, last: string) => Math.round((Date.parse(`${last}T12:00:00Z`) - Date.parse(`${first}T12:00:00Z`)) / 86400000);

/** Il lunedì della settimana a cui appartiene il giorno. */
export function weekStart(date: string): string {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    return daysBefore(date, weekday);
}

export function eachDay(first: string, last: string): string[] {
    return Array.from({length: Math.max(daysBetween(first, last) + 1, 0)}, (_, i) => daysBefore(first, -i));
}

export const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", options);

/** "ieri alle 18:19": il giorno come lo diresti a voce, con l'ora se la band la conosce. */
export function whenLabel(workout: Workout, today: string): string {
    const ago = daysBetween(workout.date, today);
    const day = ago === 0 ? "oggi" : ago === 1 ? "ieri" : dateLabel(workout.date, {weekday: "long", day: "numeric", month: "long", ...(workout.date.slice(0, 4) === today.slice(0, 4) ? {} : {year: "numeric"})});
    return workout.source === "manuale" ? day : `${day} alle ${new Date(workout.start * 1000).toLocaleTimeString("it-IT", {hour: "2-digit", minute: "2-digit"})}`;
}

function byDate(workouts: Workout[]): Map<string, Workout[]> {
    const groups = new Map<string, Workout[]>();
    for (const workout of workouts) groups.set(workout.date, [...(groups.get(workout.date) ?? []), workout]);
    return groups;
}

export interface ZoneRow {
    key: string;
    label: string;
    detail: string;
    /** L'allenamento da aprire con un clic. */
    target?: string;
    /** Settimane pari e dispari, per leggere il ritmo a colpo d'occhio. */
    band: boolean;
    parts: {key: string; value: number}[];
}

/** Minuti in ogni zona per ogni giorno, o settimana, del periodo: i vuoti sono riposo. */
export function zoneRows(workouts: Workout[], first: string, last: string, weekly: boolean): ZoneRow[] {
    const days = eachDay(first, last);
    const groups = new Map<string, Workout[]>();
    for (const workout of workouts) {
        const key = weekly ? weekStart(workout.date) : workout.date;
        groups.set(key, [...(groups.get(key) ?? []), workout]);
    }
    const keys = weekly ? [...new Set(days.map(weekStart))] : days;
    return keys.map(key => {
        const list = groups.get(key) ?? [];
        const week = Math.floor(Date.parse(`${weekStart(key)}T12:00:00Z`) / (7 * 86400000));
        const names = [...new Set(list.map(workout => sportOf(workout).label))].join(", ");
        const when = weekly ? `Settimana del ${dateLabel(key, {day: "numeric", month: "long"})}` : dateLabel(key, {weekday: "long", day: "numeric", month: "long"});
        return {
            key,
            label: dateLabel(key, {day: "numeric", month: "short"}),
            detail: names ? `${when} · ${names}` : when,
            target: list[list.length - 1]?.id,
            band: !weekly && week % 2 === 0,
            parts: ZONES.map(zone => ({key: zone.key, value: list.reduce((sum, workout) => sum + (workout.zones?.[zone.key] ?? 0), 0) / 60})),
        };
    });
}

export interface ConsistencyDay {
    date: string;
    minutes: number;
    workouts: Workout[];
}

export interface Consistency {
    days: ConsistencyDay[];
    totalDays: number;
    activeDays: number;
    activeWeeks: number;
    totalWeeks: number;
    perWeek: number;
    longestGap: number;
    currentGap: number;
}

/** Quanto sei stato costante: giorni attivi, pause e settimane, compresi quelli in cui non è successo niente. */
export function consistencyOf(workouts: Workout[], first: string, last: string): Consistency {
    const groups = byDate(workouts);
    const days = eachDay(first, last).map(date => {
        const list = groups.get(date) ?? [];
        return {date, workouts: list, minutes: list.reduce((sum, workout) => sum + workout.minutes, 0)};
    });
    let gap = 0;
    let longestGap = 0;
    for (const day of days) {
        gap = day.workouts.length ? 0 : gap + 1;
        longestGap = Math.max(longestGap, gap);
    }
    const active = days.filter(day => day.workouts.length);
    return {
        days,
        totalDays: days.length,
        activeDays: active.length,
        activeWeeks: new Set(active.map(day => weekStart(day.date))).size,
        totalWeeks: new Set(days.map(day => weekStart(day.date))).size,
        perWeek: active.length / Math.max(days.length / 7, 1),
        longestGap,
        currentGap: gap,
    };
}

export interface LoadPoint {
    date: string;
    /** Somma degli ultimi sette giorni, come il "carico settimanale" della band. */
    load: number;
    /** Il carico settimanale medio delle quattro settimane prima; null finché non ci sono abbastanza dati. */
    usual: number | null;
}

/** Il carico è nella norma fra l'80% e il 130% del tuo solito. */
export const LOAD_BAND = [0.8, 1.3] as const;

export function loadTrend(workouts: Workout[], first: string, last: string): LoadPoint[] {
    if (workouts.length === 0) return [];
    const earliest = workouts.reduce((min, workout) => workout.date < min ? workout.date : min, workouts[0].date);
    const daily = new Map<string, number>();
    for (const workout of workouts) daily.set(workout.date, (daily.get(workout.date) ?? 0) + (workout.load ?? 0));
    const sum = (from: string, days: number) => {
        let total = 0;
        for (let i = 0; i < days; i++) total += daily.get(daysBefore(from, -i)) ?? 0;
        return total;
    };
    return eachDay(first, last).map(date => ({
        date,
        load: sum(daysBefore(date, 6), 7),
        usual: daysBefore(date, 34) >= earliest ? sum(daysBefore(date, 34), 28) / 4 : null,
    }));
}

export function formatMinutes(minutes: number): string {
    const rounded = Math.round(minutes);
    if (rounded < 60) return `${rounded} min`;
    const hours = Math.floor(rounded / 60);
    const rest = rounded % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function formatClock(seconds: number): string {
    const total = Math.round(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** La tua scelta; altrimenti il valore più alto fra quanto registrato e la stima per l'età (Tanaka: 208 − 0,7 × età). */
export function estimateHrMax(data: HealthData, year = new Date().getFullYear()): {value: number; source: "tu" | "registrato" | "età" | "nessuno"} {
    if (data.hrMax) return {value: data.hrMax, source: "tu"};
    const observed = Math.max(0, ...data.workouts.map(workout => workout.maxHr ?? 0));
    const byAge = data.birthYear ? Math.round(208 - 0.7 * (year - data.birthYear)) : 0;
    if (!observed && !byAge) return {value: 190, source: "nessuno"};
    return observed >= byAge ? {value: observed, source: "registrato"} : {value: byAge, source: "età"};
}

/** Secondi nelle due zone più alte secondo la band: la parte che in un 4×4 conta. */
export const highSeconds = (zones?: HeartZones) => zones ? zones.anaerobic + zones.extreme : 0;

export const FOUR_BY_FOUR_SECONDS = 16 * 60;
export const BLOCK_SECONDS = 4 * 60;

/** Un allenamento a intervalli: HIIT per la band, oppure qualunque attività con la forma di un 4×4. */
export function isInterval(workout: Workout, analysis: IntervalAnalysis | null): boolean {
    return workout.minutes >= 15 && (sportOf(workout).key === "high_interval_training" || Boolean(analysis?.isFourByFour));
}

export const targetRange = (hrMax: number) => `${Math.round(hrMax * TARGET_LOW)}–${Math.round(hrMax * TARGET_HIGH)}`;

/** I tentativi di pochi minuti non fanno media. */
const SHORT_MINUTES = 8;
const USUAL_SESSIONS = 10;

export type WorkoutMetric = "minutes" | "avgHr" | "maxHr" | "load" | "kcal" | "high";

export const metricOf = (workout: Workout, metric: WorkoutMetric): number | undefined => metric === "high" ? (workout.zones ? highSeconds(workout.zones) : undefined) : workout[metric];

/** La media delle ultime sessioni della stessa attività, prima di questa: il metro per dire se è andata più forte del solito. */
export function usualFor(workouts: Workout[], workout: Workout): {sessions: number; values: Partial<Record<WorkoutMetric, number>>} | null {
    const {key} = sportOf(workout);
    const previous = workouts.filter(item => item.start < workout.start && item.minutes >= SHORT_MINUTES && sportOf(item).key === key).slice(-USUAL_SESSIONS);
    if (previous.length < 3) return null;
    const values: Partial<Record<WorkoutMetric, number>> = {};
    for (const metric of ["minutes", "avgHr", "maxHr", "load", "kcal", "high"] as const) {
        const known = previous.map(item => metricOf(item, metric)).filter(value => value !== undefined);
        if (known.length >= 3) values[metric] = known.reduce((sum, value) => sum + value, 0) / known.length;
    }
    return {sessions: previous.length, values};
}

export interface SportSummary extends Sport {
    workouts: Workout[];
    minutes: number;
    zones: HeartZones;
    avgHr: number | null;
}

/** Le attività del periodo, dalla più praticata. */
export function bySport(workouts: Workout[]): SportSummary[] {
    const groups = new Map<string, SportSummary>();
    for (const workout of workouts) {
        const sport = sportOf(workout);
        let group = groups.get(sport.key);
        if (!group) {
            group = {...sport, workouts: [], minutes: 0, zones: {warmUp: 0, fatBurn: 0, aerobic: 0, anaerobic: 0, extreme: 0}, avgHr: null};
            groups.set(sport.key, group);
        }
        group.workouts.push(workout);
        group.minutes += workout.minutes;
        for (const zone of ZONES) group.zones[zone.key] += workout.zones?.[zone.key] ?? 0;
    }
    for (const group of groups.values()) {
        const read = group.workouts.filter(workout => workout.avgHr);
        const minutes = read.reduce((sum, workout) => sum + workout.minutes, 0);
        // Media pesata sulla durata: una prova di un minuto non conta quanto una sessione intera.
        if (minutes > 0) group.avgHr = Math.round(read.reduce((sum, workout) => sum + workout.avgHr! * workout.minutes, 0) / minutes);
    }
    return [...groups.values()].sort((a, b) => b.minutes - a.minutes);
}
