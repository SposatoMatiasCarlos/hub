import {useMemo} from "react";
import {dateLabel, formatClock, formatMinutes, highSeconds, type Workout} from "./health.ts";
import {MiniHeart, ZoneBar} from "./charts.tsx";
import {integer, SportIcon} from "./parts.tsx";
import {sportOf} from "./sports.ts";
import type {HealthView} from "./view.ts";

/** Ogni allenamento con la sua impronta, raccolti per mese. */
function Allenamenti({view}: {view: HealthView}) {

    const months = useMemo(() => {
        const groups = new Map<string, Workout[]>();
        for (const workout of [...view.workouts].reverse()) {
            const month = workout.date.slice(0, 7);
            groups.set(month, [...(groups.get(month) ?? []), workout]);
        }
        return [...groups.entries()];
    }, [view.workouts]);

    if (months.length === 0) return <p className="dash__empty">Nessun allenamento in questo periodo.</p>;

    return (
        <div className="card diary">
            <div className="diary__columns" aria-hidden="true">
                <span/><span>Attività</span><span>Battito</span><span>Durata</span><span>Medio</span><span>Picco</span><span>Zona alta</span><span>Carico</span>
            </div>
            {months.map(([month, workouts]) => (
                <section key={month} aria-label={dateLabel(`${month}-15`, {month: "long", year: "numeric"})}>
                    <h2>
                        <span>{dateLabel(`${month}-15`, {month: "long", year: "numeric"})}</span>
                        <small>{workouts.length === 1 ? "1 allenamento" : `${workouts.length} allenamenti`}, {formatMinutes(workouts.reduce((sum, workout) => sum + workout.minutes, 0))}, carico {integer(workouts.reduce((sum, workout) => sum + (workout.load ?? 0), 0))}</small>
                    </h2>
                    <ul>
                        {workouts.map(workout => {
                            const sport = sportOf(workout);
                            const series = view.seriesOf(workout);
                            return (
                                <li key={workout.id}>
                                    <button className="diary__row" onClick={() => view.open(workout.id)}>
                                        <SportIcon sport={sport} size={38}/>
                                        <span className="diary__name"><strong>{sport.label}</strong><small>{dateLabel(workout.date, {weekday: "short", day: "numeric", month: "short"})}{workout.source === "manuale" ? ", a mano" : `, ${new Date(workout.start * 1000).toLocaleTimeString("it-IT", {hour: "2-digit", minute: "2-digit"})}`}{workout.note ? ` · ${workout.note}` : ""}</small></span>
                                        <span className="diary__curve">{series ? <MiniHeart series={series} hrMax={view.hrMax} height={38}/> : workout.zones ? <ZoneBar zones={workout.zones} height={8}/> : <small>Senza battito</small>}</span>
                                        <span>{formatMinutes(workout.minutes)}</span>
                                        <span>{workout.avgHr ?? "—"}</span>
                                        <span>{workout.maxHr ?? "—"}</span>
                                        <span>{workout.zones ? formatClock(highSeconds(workout.zones)) : "—"}</span>
                                        <span>{workout.load ? integer(workout.load) : "—"}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
    );
}

export default Allenamenti;
