import {useMemo, useState} from "react";
import {DataTable} from "../../components/charts/Charts.tsx";
import Dialog from "../../components/OS/Dialog.tsx";
import {formatClock, isInterval, targetRange, whenLabel, type Workout} from "./health.ts";
import {HeartChart, ZoneTable} from "./charts.tsx";
import {SportSuggestions} from "./dialogs.tsx";
import type {HeartSeries} from "./heart.ts";
import {decimal, GoalMeter, headlineOf, integer, SportIcon, WorkoutFacts} from "./parts.tsx";
import {sportOf} from "./sports.ts";
import type {HealthView} from "./view.ts";

/** Primo, secondo e ultimo terzo: se il battito sale a parità di sforzo, ti stai stancando. */
function Thirds({series}: {series: HeartSeries}) {
    const size = Math.ceil(series.bpm.length / 3);
    const parts = ["Primo terzo", "Secondo terzo", "Ultimo terzo"].map((label, i) => {
        const values = series.bpm.slice(i * size, (i + 1) * size).filter(value => value > 0);
        return {label, avg: values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null};
    });
    return (
        <dl className="facts facts--plain">
            {parts.map((part, i) => {
                const change = i > 0 && part.avg !== null && parts[i - 1].avg !== null ? part.avg - parts[i - 1].avg! : null;
                return (
                    <div key={part.label}>
                        <dt>{part.label}</dt>
                        <dd>{part.avg ?? "—"}</dd>
                        <small>{change === null ? "bpm in media" : change === 0 ? "come prima" : `${change > 0 ? "+" : "−"}${Math.abs(change)} bpm`}</small>
                    </div>
                );
            })}
        </dl>
    );
}

function Rename({workout, onSave, onClose}: {workout: Workout; onSave: (activity: string, note: string) => void; onClose: () => void}) {
    const [activity, setActivity] = useState(sportOf(workout).label);
    const [note, setNote] = useState(workout.note ?? "");
    return (
        <form className="rename" onSubmit={event => {
            event.preventDefault();
            onSave(activity.trim(), note.trim());
        }}>
            <label className="field">Che attività era?<input autoFocus maxLength={40} list="sport-labels" value={activity} onChange={event => setActivity(event.target.value)} onFocus={event => event.target.select()}/></label>
            <label className="field">Nota<input maxLength={120} placeholder="facoltativa: esercizi, sensazioni, luogo" value={note} onChange={event => setNote(event.target.value)}/></label>
            <SportSuggestions/>
            <div>
                <button type="button" className="gel-button" onClick={onClose}>Annulla</button>
                <button className="gel-button gel-button--primary">Salva</button>
            </div>
        </form>
    );
}

interface DetailProps {
    view: HealthView;
    workout: Workout;
    connected: boolean;
    onClose: () => void;
    onRename: (activity: string, note: string) => void;
    onDelete?: () => void;
}

function WorkoutDetail({view, workout, connected, onClose, onRename, onDelete}: DetailProps) {

    const [renaming, setRenaming] = useState(false);
    const sport = sportOf(workout);
    const {hrMax} = view;
    const series = view.seriesOf(workout);
    const analysis = useMemo(() => view.analysisOf(workout), [view, workout]);
    const interval = isInterval(workout, analysis);
    const headline = headlineOf(workout, analysis);
    const blocks = analysis?.intervals ?? [];

    return (
        <Dialog
            xl
            title={sport.label}
            onClose={onClose}
            actions={(
                <>
                    {onDelete && <button className="gel-button gel-button--quiet-danger" onClick={onDelete}>Elimina</button>}
                    <button className="gel-button" onClick={() => setRenaming(value => !value)}>Cambia nome o nota</button>
                    <span className="dialog__spacer"/>
                    <button className="gel-button gel-button--primary" onClick={onClose}>Chiudi</button>
                </>
            )}
        >
            {renaming && <Rename workout={workout} onClose={() => setRenaming(false)} onSave={(activity, note) => {
                onRename(activity, note);
                setRenaming(false);
            }}/>}
            <div className="last__numbers detail__top">
                <SportIcon sport={sport} size={58}/>
                <div className="last__key">
                    <small>{whenLabel(workout, view.today)}</small>
                    <strong>{headline.value}</strong>
                    <span>{headline.label}</span>
                </div>
                <WorkoutFacts
                    workout={workout}
                    workouts={view.data.workouts}
                    extra={(
                        <>
                            {workout.km && <div><dt>Distanza</dt><dd>{decimal(workout.km)} km</dd></div>}
                            {workout.steps && <div><dt>Passi</dt><dd>{integer(workout.steps)}</dd></div>}
                            {workout.effect && <div><dt>Aerobico</dt><dd>{decimal(workout.effect)}</dd><small>effetto, su 5</small></div>}
                            {workout.anaerobicEffect && <div><dt>Anaerobico</dt><dd>{decimal(workout.anaerobicEffect)}</dd><small>effetto, su 5</small></div>}
                            {workout.recoveryHours && <div><dt>Recupero</dt><dd>{workout.recoveryHours} h</dd><small>per la band</small></div>}
                        </>
                    )}
                />
            </div>
            {workout.note && !renaming && <p className="detail__note">{workout.note}</p>}

            {series ? <HeartChart series={series} hrMax={hrMax} intervals={interval ? blocks : undefined} height={300}/> : (
                <p className="dash__fine">
                    {connected
                        ? "La curva di questa sessione non c'è: Xiaomi non l'ha fornita. L'hub la richiede da solo per un mese e mezzo; il riepilogo qui sotto viene comunque dalla band."
                        : "L'export di Mi Fitness non contiene la curva secondo per secondo: arriva collegando l'account Xiaomi."}
                </p>
            )}

            <div className="detail__columns">
                {workout.zones && (
                    <section>
                        <h3>Tempo nelle zone</h3>
                        <ZoneTable zones={workout.zones} hrMax={hrMax}/>
                        {headline.goal && <GoalMeter {...headline.goal}/>}
                    </section>
                )}
                {series && !interval && <section><h3>Battito medio, un terzo alla volta</h3><Thirds series={series}/></section>}
                {interval && blocks.length > 0 && (
                    <section>
                        <h3>{analysis!.isFourByFour ? "I quattro blocchi" : blocks.length === 1 ? "Un blocco intenso" : `${blocks.length} blocchi intensi`} <small>fascia 85–95%: {targetRange(hrMax)} bpm</small></h3>
                        <DataTable
                            rowKey={row => String(row.start)}
                            rows={blocks}
                            maxHeight={300}
                            columns={[
                                {label: "", render: row => blocks.indexOf(row) + 1},
                                {label: "Inizio", numeric: true, render: row => formatClock(row.start)},
                                {label: "Durata", numeric: true, render: row => formatClock(row.end - row.start)},
                                {label: "Medio", numeric: true, render: row => row.avg},
                                {label: "Picco", numeric: true, render: row => row.peak},
                                {label: "In fascia", numeric: true, render: row => formatClock(row.inTarget)},
                                {label: "Oltre", numeric: true, render: row => row.above ? formatClock(row.above) : "—"},
                                {label: "Calo in 1′", numeric: true, render: row => row.recovery?.dropAt60 != null ? `${row.recovery.dropAt60} bpm` : "—"},
                            ]}
                        />
                    </section>
                )}
            </div>
        </Dialog>
    );
}

export default WorkoutDetail;
