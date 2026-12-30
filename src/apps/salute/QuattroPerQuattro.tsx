import {useEffect, useMemo, useState, type CSSProperties} from "react";
import {ChartCard, DataTable, LineChart, shortDate, StackedColumns} from "../../components/charts/Charts.tsx";
import {BLOCK_SECONDS, dateLabel, FOUR_BY_FOUR_SECONDS, formatClock, formatMinutes, highSeconds, isInterval, targetRange, whenLabel, type Workout} from "./health.ts";
import {BlockOverlay, HeartStrip} from "./charts.tsx";
import {ZONES, type HeartInterval} from "./heart.ts";
import {GoalMeter, integer} from "./parts.tsx";
import type {HealthView} from "./view.ts";

const HR_SOURCES = {tu: "scelto da te", registrato: "il più alto registrato", età: "stimato dall'età", nessuno: "valore provvisorio"};

export interface HrMaxSetting {
    value: number;
    source: keyof typeof HR_SOURCES;
    /** null torna al valore stimato. */
    onChange: (value: number | null) => void;
}

function HrMaxField({value, source, onChange}: HrMaxSetting) {
    const [draft, setDraft] = useState(String(value));
    useEffect(() => setDraft(String(value)), [value]);
    const commit = () => {
        const next = Number(draft);
        if (Number.isInteger(next) && next >= 120 && next <= 230) {
            if (next !== value) onChange(next);
        } else {
            setDraft(String(value));
        }
    };
    return (
        <div className="hr-max">
            <label>
                Battito massimo
                <span><input inputMode="numeric" maxLength={3} value={draft} onChange={event => setDraft(event.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={event => {
                    if (event.key === "Enter") commit();
                }}/> bpm</span>
            </label>
            <small>{HR_SOURCES[source]}{source === "tu" && <button onClick={() => onChange(null)}>Torna al valore registrato</button>}</small>
        </div>
    );
}

/** Un blocco come una provetta: quanto dei quattro minuti hai passato sopra l'85%. */
function Block({block, index}: {block: HeartInterval; index: number}) {
    const share = (seconds: number) => ({height: `${Math.min(seconds / BLOCK_SECONDS, 1) * 100}%`}) as CSSProperties;
    const reached = block.inTarget + block.above;
    return (
        <li className="block">
            <span className="block__tube" role="img" aria-label={`${formatClock(reached)} sopra l'85% su 4:00`}>
                <i style={{...share(block.inTarget), background: ZONES[3].color}}/>
                <i style={{...share(Math.min(block.above, BLOCK_SECONDS - Math.min(block.inTarget, BLOCK_SECONDS))), background: ZONES[4].color}}/>
            </span>
            <div>
                <small>Blocco {index + 1}, lungo {formatClock(block.end - block.start)}</small>
                <strong>{formatClock(reached)}</strong>
                <span>sopra l'85%{block.above > 0 ? `, di cui ${formatClock(block.above)} oltre il 95%` : ""}</span>
                <span>Medio {block.avg}, picco {block.peak} bpm</span>
                <span>{block.recovery?.dropAt60 != null ? `Recupero in 1′: ${block.recovery.dropAt60 > 0 ? "−" : "+"}${Math.abs(block.recovery.dropAt60)} bpm` : "Nessun recupero registrato"}</span>
            </div>
        </li>
    );
}

const COMPARED = 14;

function QuattroPerQuattro({view, hrSetting}: {view: HealthView; hrSetting: HrMaxSetting}) {

    const {hrMax, analysisOf, seriesOf} = view;
    const [selected, setSelected] = useState<string | null>(null);
    const sessions = useMemo(() => view.workouts.filter(workout => isInterval(workout, analysisOf(workout))), [view.workouts, analysisOf]);
    const current = sessions.find(workout => workout.id === selected) ?? sessions[sessions.length - 1];

    if (!current) return <p className="dash__empty">Nessun allenamento a intervalli in questo periodo.</p>;

    const series = seriesOf(current);
    const analysis = analysisOf(current);
    const withCurve = sessions.filter(workout => seriesOf(workout)).slice(-COMPARED).reverse();
    const longest = Math.max(...withCurve.map(workout => workout.minutes), 1);
    const reached = sessions.filter(workout => highSeconds(workout.zones) >= FOUR_BY_FOUR_SECONDS).length;

    const pointsOf = (pick: (workout: Workout) => number | null | undefined) => sessions.flatMap(workout => {
        const value = pick(workout);
        return value == null ? [] : [{date: workout.date, value}];
    });
    const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const trends = [
        {title: "Recupero dopo un minuto", note: "Quanti battiti perdi in media nel primo minuto dopo ogni blocco", points: pointsOf(workout => mean((analysisOf(workout)?.intervals ?? []).flatMap(block => block.recovery?.dropAt60 ?? []))), format: (value: number) => `${integer(value)} bpm`, unit: ""},
        {title: "Battito medio nei blocchi", note: `Fascia del 4×4: ${targetRange(hrMax)} bpm`, points: pointsOf(workout => mean((analysisOf(workout)?.intervals ?? []).map(block => block.avg))), format: (value: number) => `${integer(value)} bpm`, unit: ""},
        {title: "Tempo sopra l'85% per blocco", note: "Media dei blocchi riconosciuti nella sessione", points: pointsOf(workout => mean((analysisOf(workout)?.intervals ?? []).map(block => (block.inTarget + block.above) / 60))), format: (value: number) => formatClock(value * 60), unit: "′"},
    ].filter(item => item.points.length > 1);

    return (
        <>
            <section className="card quattro" aria-label="Sessione a intervalli">
                <header className="card__head">
                    <div>
                        <h2>{current.id === sessions[sessions.length - 1].id ? "L'ultima sessione" : "La sessione scelta"}</h2>
                        <small>{whenLabel(current, view.today)}, {formatMinutes(current.minutes)}{analysis?.isFourByFour ? " · forma 4×4 riconosciuta" : ""}</small>
                    </div>
                    <button className="gel-button" onClick={() => view.open(current.id)}>Dettaglio</button>
                </header>
                <div className="quattro__body">
                    <div className="quattro__key">
                        <strong>{formatClock(highSeconds(current.zones))}</strong>
                        <span>in zona alta</span>
                        <GoalMeter seconds={highSeconds(current.zones)} of={FOUR_BY_FOUR_SECONDS}/>
                        <HrMaxField {...hrSetting}/>
                    </div>
                    {analysis && analysis.intervals.length > 0
                        ? <ol className="blocks">{analysis.intervals.slice(-6).map(block => <Block key={block.start} block={block} index={analysis.intervals.indexOf(block)}/>)}</ol>
                        : <p className="dash__empty">{series ? "In questa sessione non si distinguono blocchi intensi." : "Per questa sessione Xiaomi non ha la curva del battito."}</p>}
                </div>
            </section>

            <div className="dash__columns dash__columns--even">
                {series && analysis && analysis.intervals.length > 1 && (
                    <ChartCard title="Blocchi sovrapposti" note="Fatti partire tutti insieme: si vede chi sale prima e chi cede">
                        <BlockOverlay series={series} intervals={analysis.intervals} hrMax={hrMax} height={Math.max(withCurve.length * 23, 230)}/>
                    </ChartCard>
                )}
                <ChartCard
                    title="Sessioni a confronto"
                    note="Ogni striscia è una sessione, colorata per zona. Clicca per vederla qui sopra."
                >
                    <ul className="strips">
                        {withCurve.map(workout => (
                            <li key={workout.id}>
                                <button aria-pressed={workout.id === current.id} onClick={() => setSelected(workout.id)}>
                                    <span>{dateLabel(workout.date, {day: "numeric", month: "short"})}</span>
                                    <HeartStrip series={seriesOf(workout)!} hrMax={hrMax} minutes={longest}/>
                                    <b>{formatClock(highSeconds(workout.zones))}</b>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <ul className="segments__legend strips__legend">{ZONES.map(zone => <li key={zone.key}><i style={{background: zone.color}}/><span>{zone.label}</span></li>)}</ul>
                </ChartCard>
            </div>

            <ChartCard
                title="Tempo in zona alta, sessione per sessione"
                note={`${reached} su ${sessions.length} oltre i 16 minuti`}
                table={<DataTable rowKey={row => row.id} rows={[...sessions].reverse()} onRowClick={row => view.open(row.id)} columns={[
                    {label: "Data", render: row => shortDate(row.date, true)},
                    {label: "Zona alta", numeric: true, render: row => formatClock(highSeconds(row.zones))},
                    {label: "Anaerobica", numeric: true, render: row => formatClock(row.zones?.anaerobic ?? 0)},
                    {label: "Massima", numeric: true, render: row => formatClock(row.zones?.extreme ?? 0)},
                    {label: "Blocchi", numeric: true, render: row => String(analysisOf(row)?.intervals.length ?? "—")},
                ]}/>}
            >
                <StackedColumns
                    rows={sessions.map(workout => ({
                        key: workout.id,
                        target: workout.id,
                        label: dateLabel(workout.date, {day: "numeric", month: "short"}),
                        detail: dateLabel(workout.date, {weekday: "long", day: "numeric", month: "long"}),
                        parts: [{key: "anaerobic", value: (workout.zones?.anaerobic ?? 0) / 60}, {key: "extreme", value: (workout.zones?.extreme ?? 0) / 60}],
                    }))}
                    series={ZONES.slice(3)}
                    goal={{value: 16, label: "16′"}}
                    format={value => formatClock(value * 60)}
                    formatAxis={value => `${integer(value)}′`}
                    onSelect={view.open}
                    height={210}
                />
            </ChartCard>

            <div className="dash__columns dash__columns--even">
                {trends.map(item => (
                    <ChartCard key={item.title} title={item.title} note={item.note} table={<DataTable rowKey={row => `${row.date}-${row.value}`} rows={[...item.points].reverse()} columns={[
                        {label: "Data", render: row => shortDate(row.date, true)},
                        {label: "Valore", numeric: true, render: row => item.format(row.value)},
                    ]}/>}>
                        <LineChart points={item.points} label={item.title} color={ZONES[3].color} format={item.format} formatAxis={value => `${value.toLocaleString("it-IT", {maximumFractionDigits: 1})}${item.unit}`} height={170} dots/>
                    </ChartCard>
                ))}
            </div>
        </>
    );
}

export default QuattroPerQuattro;
