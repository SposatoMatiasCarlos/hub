import type {Workout} from "./health.ts";

export interface Sport {
    key: string;
    label: string;
    icon: string;
}

/*
 * Le attività di Mi Fitness: i numeri sono quelli del cloud, le chiavi quelle dell'export.
 * La prima chiave è quella con cui l'hub salva l'attività; le altre sono sinonimi.
 */
const ACTIVITIES: [codes: number[], keys: string, label: string, icon: string][] = [
    [[1], "outdoor_running", "Corsa all'aperto", "person-running"],
    [[3], "indoor_running treadmill", "Tapis roulant", "hub-tapis"],
    [[5], "trail_running", "Trail", "mountain"],
    [[2, 15], "outdoor_walking walking", "Camminata", "person-walking"],
    [[333, 325], "indoor_walking", "Camminata al chiuso", "person-walking"],
    [[207], "race_walking", "Marcia", "person-walking"],
    [[], "hiking", "Escursione", "hiking-boot"],
    [[4], "trekking", "Trekking", "hiking-boot"],
    [[200], "climbing rock_climbing", "Arrampicata", "person-climbing"],
    [[6], "outdoor_riding outdoor_cycling", "Bici", "person-biking"],
    [[7, 324], "indoor_riding indoor_cycling spinning", "Cyclette", "person-biking"],
    [[206], "bmx", "BMX", "person-biking"],
    [[8], "free_training free_exercise", "Allenamento libero", "hub-manubrio"],
    [[16], "high_interval_training hiit", "HIIT", "hub-fulmine"],
    [[308], "strength_training", "Forza", "hub-manubrio"],
    [[313], "dumbbell_training", "Manubri", "hub-manubrio"],
    [[314], "barbell_training", "Bilanciere", "person-lifting-weights"],
    [[315], "weightlifting", "Sollevamento pesi", "person-lifting-weights"],
    [[316], "deadlift", "Stacchi", "person-lifting-weights"],
    [[320], "upper_body_training", "Parte alta", "flexed-biceps"],
    [[321], "lower_body_training", "Gambe", "flexed-biceps"],
    [[322, 318], "abs_training sit_ups", "Addominali", "flexed-biceps"],
    [[323], "back_training", "Schiena", "flexed-biceps"],
    [[327, 328], "bar_training", "Sbarra e parallele", "flexed-biceps"],
    [[303], "core_training", "Core", "flexed-biceps"],
    [[311, 319], "functional_training", "Funzionale", "hub-manubrio"],
    [[309, 312, 317], "cross_training", "Cross training", "fire"],
    [[331], "battle_rope", "Battle rope", "hub-corda"],
    [[14], "rope_skipping jump_rope", "Salto della corda", "hub-corda"],
    [[310, 326], "aerobics step_training", "Aerobica", "person-cartwheeling"],
    [[306], "gymnastics", "Ginnastica", "person-cartwheeling"],
    [[203], "parkour", "Parkour", "person-cartwheeling"],
    [[12], "yoga", "Yoga", "person-in-lotus-position"],
    [[305], "pilates", "Pilates", "person-in-lotus-position"],
    [[307, 304], "stretching flexibility", "Stretching", "person-in-lotus-position"],
    [[503], "tai_chi", "Tai chi", "person-in-lotus-position"],
    [[11], "elliptical elliptical_trainer", "Ellittica", "running-shoe"],
    [[300, 301, 302], "stair_climber", "Scale", "running-shoe"],
    [[13], "rowing_machine indoor_rowing", "Vogatore", "person-rowing-boat"],
    [[107, 105, 100, 101], "rowing", "Remo e pagaia", "person-rowing-boat"],
    [[9], "pool_swimming swimming", "Nuoto in piscina", "person-swimming"],
    [[10], "open_water_swimming", "Nuoto in acque libere", "person-swimming"],
    [[17], "triathlon", "Triathlon", "trophy"],
    [[600, 621], "football soccer futsal", "Calcio", "soccer-ball"],
    [[601], "basketball", "Basket", "basketball"],
    [[602, 617], "volleyball beach_volleyball", "Pallavolo", "volleyball"],
    [[609], "tennis", "Tennis", "tennis"],
    [[], "padel", "Padel", "tennis"],
    [[608], "badminton", "Badminton", "tennis"],
    [[607], "table_tennis", "Ping pong", "tennis"],
    [[613], "squash", "Squash", "tennis"],
    [[500, 330], "boxing", "Boxe", "boxing-glove"],
    [[504, 508], "kickboxing muay_thai", "Kickboxing", "boxing-glove"],
    [[501, 502, 505, 506, 507, 509, 510, 511], "martial_arts judo karate taekwondo", "Arti marziali", "martial-arts-uniform"],
    [[400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 499], "dance", "Danza", "mirror-ball"],
    [[709, 708], "skiing snowboarding", "Sci e snowboard", "skis"],
    [[700, 704, 202, 201], "skating", "Pattinaggio", "skis"],
    [[399], "indoor_fitness", "Fitness al chiuso", "stopwatch"],
];

const BY_KEY = new Map<string, Sport>();
const BY_CODE = new Map<number, string>();
for (const [codes, keys, label, icon] of ACTIVITIES) {
    const [main, ...others] = keys.split(" ");
    const sport = {key: main, label, icon};
    for (const key of [main, ...others]) BY_KEY.set(key, sport);
    for (const code of codes) BY_CODE.set(code, main);
}

/** I nomi da suggerire quando scrivi un'attività a mano. */
export const SPORT_LABELS = [...new Set(ACTIVITIES.map(([, , label]) => label))].sort((a, b) => a.localeCompare(b, "it"));

/** Un tipo che l'hub non conosce tiene il suo numero: si può sempre rinominare dal dettaglio. */
export function sportKey(code: number | null): string {
    return (code !== null && BY_CODE.get(code)) || `sport_${code ?? "sconosciuto"}`;
}

function sportFrom(name: string): Sport {
    const known = BY_KEY.get(name.toLowerCase()) ?? [...BY_KEY.values()].find(sport => sport.label.toLowerCase() === name.trim().toLowerCase());
    if (known) return known;
    if (/^sport_/.test(name)) return {key: name, label: `Attività ${name.slice(6)}`, icon: "stopwatch"};
    const text = /_/.test(name) ? name.replace(/_/g, " ") : name.trim();
    return {key: name, label: text.charAt(0).toUpperCase() + text.slice(1), icon: "stopwatch"};
}

/** L'attività di un allenamento: il nome che gli hai dato tu, se c'è, vince su quello della band. */
export const sportOf = (workout: Workout): Sport => sportFrom(workout.activity || workout.sport);
