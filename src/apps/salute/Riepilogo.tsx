import {useMemo} from "react";
import {ChartCard, DataTable, shortDate, StackedColumns} from "../../components/charts/Charts.tsx";
import {bySport, daysBefore, dateLabel, formatClock, formatMinutes, LOAD_BAND, loadTrend, weekStart, whenLabel, zoneRows, type Workout} from "./health.ts";
import {HeartChart, LoadChart, MiniHeart, ZoneBar} from "./charts.tsx";
import {ZONES} from "./heart.ts";
import {decimal, GoalMeter, headlineOf, integer, SportIcon, WorkoutFacts} from "./parts.tsx";
import {sportOf} from "./sports.ts";
import type {HealthView} from "./view.ts";

/** L'ultimo allenamento, di qualunque tipo: la curva è la protagonista. */
function LastWorkout({view, workout}: {view: HealthView; workout: Workout}) {
    const sport = sportOf(workout);
    const series = view.seriesOf(workout);
    const analysis = view.analysisOf(workout);
    const headline = headlineOf(workout, analysis);
    return (
        <section className="card last" aria-label="Ultimo allenamento">
            <header className="last__head">
                <SportIcon sport={sport} size={46}/>
                <div>
                    <h2>{sport.label}</h2>
                    <small>{whenLabel(workout, view.today)}</small>
                </div>
                <button className="gel-button" onClick={() => view.open(workout.id)}>Dettaglio</button>
            </header>
            <div className="last__numbers">
                <div className="last__key">
                    <strong>{headline.value}</strong>
                    <span>{headline.label}</span>
                    {headline.goal && <GoalMeter {...headline.goal}/>}
                </div>
                <WorkoutFacts workout={workout} workouts={view.data.workouts}/>
            </div>
            {series
                ? <HeartChart series={series} hrMax={view.hrMax} intervals={headline.goal ? analysis?.intervals : undefined} height={252}/>
                : workout.zones ? <ZoneBar zones={workout.zones} height={14}/> : null}
        </section>
    );
}

const WEEKDAYS = ["L", "M", "M", "G", "V", "S", "D"];

function Week({view}: {view: HealthView}) {
    const monday = weekStart(view.today);
    const days = WEEKDAYS.map((letter, i) => {
        const date = daysBefore(monday, -i);
        return {letter, date, workouts: view.data.workouts.filter(workout => workout.date === date)};
    });
    const done = days.flatMap(day => day.workouts);
    // Il "di solito" guarda le otto settimane intere prima di questa.
    const past = view.data.workouts.filter(workout => workout.date >= daysBefore(monday, 56) && workout.date < monday);
    const usual = new Set(past.map(workout => workout.date)).size / 8;
    return (
        <section className="card week" aria-label="Questa settimana">
            <header className="card__head">
                <div>
                    <h2>Questa settimana</h2>
                    <small>{done.length === 0 ? "Ancora nessun allenamento" : `${done.length === 1 ? "1 allenamento" : `${done.length} allenamenti`}, ${formatMinutes(done.reduce((sum, workout) => sum + workout.minutes, 0))}`}{usual > 0 ? ` · di solito ${decimal(usual)} giorni` : ""}</small>
                </div>
            </header>
            <ol className="week__days">
                {days.map(day => {
                    const workout = day.workouts[day.workouts.length - 1];
                    return (
                        <li key={day.date} className={day.date === view.today ? "is-today" : day.date > view.today ? "is-future" : undefined}>
                            <span>{day.letter}</span>
                            {workout
                                ? <button onClick={() => view.open(workout.id)} title={`${sportOf(workout).label}, ${formatMinutes(workout.minutes)}`} aria-label={`${dateLabel(day.date, {weekday: "long"})}: ${sportOf(workout).label}`}><SportIcon sport={sportOf(workout)} size={36}/></button>
                                : <i/>}
                            <small>{Number(day.date.slice(8))}</small>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

function Load({view}: {view: HealthView}) {
    // Il carico è di tutto il corpo: non segue il filtro per attività.
    const points = useMemo(() => loadTrend(view.data.workouts, view.first, view.last), [view.data.workouts, view.first, view.last]);
    const now = points[points.length - 1];
    if (!now || !points.some(point => point.load > 0)) return null;
    const ratio = now.usual ? now.load / now.usual : null;
    const state = ratio === null ? null : ratio > LOAD_BAND[1] ? "Più del solito" : ratio < LOAD_BAND[0] ? "Meno del solito" : "Nel tuo solito";
    return (
        <section className="card load" aria-label="Carico degli ultimi sette giorni">
            <header className="card__head">
                <div>
                    <h2>Carico degli ultimi 7 giorni</h2>
                    <small>{now.usual ? `Fascia chiara: 80–130% della media delle 4 settimane prima` : "Servono cinque settimane di dati per il confronto"}</small>
                </div>
            </header>
            <p className="load__now"><strong>{integer(now.load)}</strong>{state && <span className="pill">{state}{now.usual ? `: ${integer(now.usual * LOAD_BAND[0])}–${integer(now.usual * LOAD_BAND[1])}` : ""}</span>}</p>
            <LoadChart points={points}/>
        </section>
    );
}

function Riepilogo({view, onSport}: {view: HealthView; onSport: (key: string) => void}) {

    const {workouts} = view;
    const last = [...workouts].reverse().find(workout => workout.minutes >= 5) ?? workouts[workouts.length - 1];
    const weekly = view.span > 120;
    const rows = useMemo(() => zoneRows(workouts, view.first, view.last, weekly), [workouts, view.first, view.last, weekly]);
    const sports = useMemo(() => bySport(workouts), [workouts]);

    if (!last) return <p className="dash__empty">Nessun allenamento in questo periodo.</p>;

    return (
        <>
            <div className="salute__top">
                <LastWorkout view={view} workout={last}/>
                <div className="dash__stack">
                    <Week view={view}/>
                    <Load view={view}/>
                </div>
            </div>

            <div className="sports">
                {sports.map(sport => {
                    const latest = [...sport.workouts].reverse().find(workout => view.seriesOf(workout) && workout.minutes >= 5);
                    const series = latest && view.seriesOf(latest);
                    return (
                        <button key={sport.key} className="card sport" onClick={() => onSport(sport.key)} title={`Mostra solo ${sport.label}`}>
                            <span className="sport__head">
                                <SportIcon sport={sport}/>
                                <span><strong>{sport.label}</strong><small>{sport.workouts.length === 1 ? "1 volta" : `${sport.workouts.length} volte`}, {formatMinutes(sport.minutes)}</small></span>
                                {sport.avgHr && <span className="sport__bpm"><b>{sport.avgHr}</b> bpm</span>}
                            </span>
                            {series ? <MiniHeart series={series} hrMax={view.hrMax} height={46}/> : <span className="sport__blank"/>}
                            <ZoneBar zones={sport.zones} height={6}/>
                        </button>
                    );
                })}
            </div>

            <ChartCard
                title={weekly ? "Minuti in ogni zona, settimana per settimana" : "Minuti in ogni zona, giorno per giorno"}
                note={weekly ? "Clicca una colonna per l'ultimo allenamento di quella settimana" : "Le fasce sullo sfondo sono le settimane. Clicca una colonna per il dettaglio."}
                table={<DataTable rowKey={row => row.id} rows={[...workouts].reverse()} onRowClick={row => view.open(row.id)} columns={[
                    {label: "Data", render: row => shortDate(row.date, true)},
                    {label: "Attività", render: row => sportOf(row).label},
                    ...ZONES.map(zone => ({label: zone.label, numeric: true, render: (row: Workout) => formatClock(row.zones?.[zone.key] ?? 0)})),
                ]}/>}
            >
                <StackedColumns rows={rows} series={ZONES} format={formatMinutes} formatAxis={value => `${integer(value)}′`} emptyText="Riposo" onSelect={view.open}/>
            </ChartCard>
        </>
    );
}

export default Riepilogo;
