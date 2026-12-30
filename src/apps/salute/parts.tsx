import type {ReactNode} from "react";
import {iconUrl} from "../../data/iconSet.ts";
import {count} from "../dashboards/finance.ts";
import {FOUR_BY_FOUR_SECONDS, formatClock, formatMinutes, highSeconds, isInterval, metricOf, usualFor, type Workout, type WorkoutMetric} from "./health.ts";
import type {IntervalAnalysis} from "./heart.ts";
import type {Sport} from "./sports.ts";

export const integer = (value: number) => count(Math.round(value));
export const decimal = (value: number) => count(value, 1);

export function SportIcon({sport, size = 40}: {sport: Sport; size?: number}) {
    return <span className="sport-icon" style={{width: size, height: size}}><img src={iconUrl(sport.icon)} alt="" draggable={false}/></span>;
}

export interface Headline {
    value: string;
    label: string;
    goal?: {seconds: number; of: number};
}

/** Il numero che conta di più, diverso per ogni attività: nel 4×4 il tempo in zona alta, altrove la distanza o la durata. */
export function headlineOf(workout: Workout, analysis: IntervalAnalysis | null): Headline {
    if (workout.zones && isInterval(workout, analysis)) {
        const seconds = highSeconds(workout.zones);
        return {value: formatClock(seconds), label: "in zona alta", goal: {seconds, of: FOUR_BY_FOUR_SECONDS}};
    }
    if (workout.km && workout.km >= 1) return {value: `${decimal(workout.km)} km`, label: "percorsi"};
    return {value: formatMinutes(workout.minutes), label: "di allenamento"};
}

/** L'obiettivo del 4×4, con la tacca a 16 minuti. */
export function GoalMeter({seconds, of}: {seconds: number; of: number}) {
    const scale = Math.max(of * 1.5, seconds);
    const reached = seconds >= of;
    return (
        <div className={`goal${reached ? " goal--reached" : ""}`}>
            <span className="goal__track" role="img" aria-label={`${formatClock(seconds)} su ${formatClock(of)}`}>
                <i style={{width: `${seconds / scale * 100}%`}}/>
                <b style={{left: `${of / scale * 100}%`}}/>
            </span>
            <small>{reached ? <><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>Obiettivo 4×4 raggiunto: {formatClock(of)}</> : <>Mancano {formatClock(of - seconds)} ai {formatClock(of)} del 4×4</>}</small>
        </div>
    );
}

const FACTS: {metric: WorkoutMetric; label: string; format: (value: number) => string}[] = [
    {metric: "minutes", label: "Durata", format: formatMinutes},
    {metric: "avgHr", label: "Battito medio", format: integer},
    {metric: "maxHr", label: "Picco", format: integer},
    {metric: "load", label: "Carico", format: integer},
    {metric: "kcal", label: "Calorie", format: integer},
];

/** I numeri della sessione accanto a quelli delle ultime dello stesso tipo. */
export function WorkoutFacts({workout, workouts, extra}: {workout: Workout; workouts: Workout[]; extra?: ReactNode}) {
    const usual = usualFor(workouts, workout);
    return (
        <dl className="facts" title={usual ? `"Di solito" è la media delle ${usual.sessions} sessioni precedenti della stessa attività` : undefined}>
            {FACTS.map(fact => {
                const value = metricOf(workout, fact.metric);
                const average = usual?.values[fact.metric];
                return value === undefined ? null : (
                    <div key={fact.metric}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.format(value)}</dd>
                        {average !== undefined && <small>di solito {fact.format(average)}</small>}
                    </div>
                );
            })}
            {extra}
        </dl>
    );
}
