import {useId, useMemo, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent} from "react";
import {niceTicks, shortDate, tipStyle, useWidth} from "../../components/charts/Charts.tsx";
import {BLOCK_SECONDS, formatClock, LOAD_BAND, type HeartZones, type LoadPoint} from "./health.ts";
import {BELOW_ZONES, resample, smooth, strokes, TARGET_HIGH, TARGET_LOW, zoneFloor, zoneIndex, zoneRange, ZONES, type HeartInterval, type HeartSeries} from "./heart.ts";

const INK = "#151a23";
const INK_SOFT = "#5a6372";
const GRID = "#e6eaf0";
const SURFACE = "#ffffff";
/** I blocchi in ordine, dal primo al più recente: una tinta fredda che non si confonde con le zone. */
const BLOCK_COLORS = ["#9fb2ef", "#6f87e0", "#4259bd", "#1e2b73"];

const safeId = (id: string) => `zone-${id.replace(/\W/g, "")}`;

/** Il colore della zona lungo l'altezza: il tratto cambia tinta esattamente dove cambia zona. */
function ZoneGradient({id, hrMax, toY}: {id: string; hrMax: number; toY: (bpm: number) => number}) {
    const top = toY(hrMax * 1.02);
    const bottom = toY(hrMax * 0.4);
    const at = (bpm: number) => `${(Math.max(0, Math.min(1, (toY(bpm) - top) / (bottom - top))) * 100).toFixed(2)}%`;
    return (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={top} y2={bottom}>
            <stop offset="0%" stopColor={ZONES[4].color}/>
            {[4, 3, 2, 1, 0].flatMap(index => [
                <stop key={`${index}-a`} offset={at(zoneFloor(index, hrMax) + 1)} stopColor={ZONES[index].color}/>,
                <stop key={`${index}-b`} offset={at(zoneFloor(index, hrMax) - 1)} stopColor={ZONES[index - 1]?.color ?? BELOW_ZONES}/>,
            ])}
        </linearGradient>
    );
}

function pathOf(values: number[], [from, to]: [number, number], toX: (index: number) => number, toY: (bpm: number) => number): string {
    let path = "";
    for (let i = from; i <= to; i++) if (!Number.isNaN(values[i])) path += `${path ? "L" : "M"}${toX(i).toFixed(1)} ${toY(values[i]).toFixed(1)}`;
    return path;
}

interface HeartChartProps {
    series: HeartSeries;
    hrMax: number;
    /** I blocchi riconosciuti, numerati in alto. */
    intervals?: HeartInterval[];
    height?: number;
}

/** La curva del battito con il colore della zona in cui ti trovi, secondo per secondo. */
export function HeartChart({series, hrMax, intervals = [], height = 260}: HeartChartProps) {

    const [holder, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const id = safeId(useId());
    const duration = series.bpm.length * series.step;
    const [lowest, highest] = useMemo(() => series.bpm.reduce(([min, max], value) => value ? [Math.min(min, value), Math.max(max, value)] : [min, max], [Infinity, 0]), [series]);

    const names = width > 620;
    const left = 38;
    const right = names ? 104 : 12;
    const top = intervals.length ? 30 : 10;
    const bottom = 26;
    const low = Math.floor(Math.min(lowest - 6, hrMax * 0.5) / 10) * 10;
    const high = Math.ceil(Math.max(highest, hrMax) / 10) * 10;
    const plot = Math.max(width - left - right, 1);
    const toY = (bpm: number) => top + (1 - (bpm - low) / (high - low)) * (height - top - bottom);
    const toX = (seconds: number) => left + seconds / duration * plot;

    const {line, area} = useMemo(() => {
        const count = Math.min(Math.ceil(plot / 1.5), series.bpm.length);
        const values = resample(series, count);
        const seconds = duration / values.length;
        const pieces = strokes(values, seconds);
        const x = (index: number) => toX((index + 0.5) * seconds);
        const lines = pieces.map(piece => pathOf(values, piece, x, toY));
        return {
            line: lines.join(""),
            area: lines.map((path, i) => path && `${path}L${x(pieces[i][1]).toFixed(1)} ${toY(low)}L${x(pieces[i][0]).toFixed(1)} ${toY(low)}Z`).join(""),
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [series, width, height, low, high, top]);

    const minutes = duration / 60;
    const every = [1, 2, 5, 10, 15, 30].find(step => minutes / step <= Math.max(plot / 70, 3)) ?? 60;
    const marks = Array.from({length: Math.floor(minutes / every) + 1}, (_, i) => i * every);
    const step = Math.max(Math.round(10 / series.step), 1);

    const onPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const index = Math.round(((event.clientX - box.left) * (width / box.width) - left) / plot * (series.bpm.length - 1));
        setActive(index >= 0 && index < series.bpm.length ? index : null);
    };
    const onKey = (event: KeyboardEvent) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setActive(index => Math.max(0, Math.min(series.bpm.length - 1, (index ?? 0) + (event.key === "ArrowLeft" ? -step : step))));
        } else if (event.key === "Escape" && active !== null) {
            event.stopPropagation();
            setActive(null);
        }
    };

    const bpm = active === null ? 0 : series.bpm[active];
    const zone = bpm ? zoneIndex(bpm, hrMax) : -1;
    const second = active === null ? 0 : active * series.step;
    const block = intervals.findIndex(interval => second >= interval.start && second < interval.end);

    return (
        <div ref={holder} className="chart heart">
            {width > 0 && (
                <svg
                    width={width}
                    height={height}
                    role="img"
                    tabIndex={0}
                    aria-label={`Battito durante l'allenamento, da ${lowest} a ${highest} bpm. Usa le frecce per leggerlo.`}
                    onPointerMove={onPointer}
                    onPointerLeave={() => setActive(null)}
                    onBlur={() => setActive(null)}
                    onKeyDown={onKey}
                >
                    <defs><ZoneGradient id={id} hrMax={hrMax} toY={toY}/></defs>
                    {intervals.map(interval => (
                        <rect key={interval.start} x={toX(interval.start)} width={toX(interval.end) - toX(interval.start)} y={top - 4} height={height - top - bottom + 4} rx="6" fill="#6b1046" fillOpacity="0.045"/>
                    ))}
                    {ZONES.map((item, index) => {
                        const y = toY(zoneFloor(index, hrMax));
                        const middle = (y + (index === 4 ? toY(high) : toY(zoneFloor(index + 1, hrMax)))) / 2;
                        return (
                            <g key={item.key}>
                                <line x1={left} x2={width - right} y1={y} y2={y} stroke={GRID}/>
                                <text x={left - 8} y={y + 4} textAnchor="end" fontSize="12" fill={INK_SOFT}>{zoneFloor(index, hrMax)}</text>
                                {names && (
                                    <g>
                                        <rect x={width - right + 10} y={middle - 5} width="4" height="10" rx="2" fill={item.color}/>
                                        <text x={width - right + 20} y={middle + 4} fontSize="12" fill={INK_SOFT}>{item.label}</text>
                                    </g>
                                )}
                            </g>
                        );
                    })}
                    <line x1={left} x2={width - right} y1={toY(low)} y2={toY(low)} stroke="#c6cdd8"/>
                    {marks.map(minute => <text key={minute} x={toX(minute * 60)} y={height - bottom + 18} textAnchor={minute === 0 ? "start" : "middle"} fontSize="12" fill={INK_SOFT}>{minute}′</text>)}
                    <path d={area} fill={`url(#${id})`} fillOpacity="0.17"/>
                    <path className="heart__line" d={line} fill="none" stroke={`url(#${id})`} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>
                    {intervals.map((interval, i) => {
                        const x = (toX(interval.start) + toX(interval.end)) / 2;
                        const wide = toX(interval.end) - toX(interval.start) > 62;
                        return (
                            <g key={interval.start}>
                                <rect x={x - (wide ? 28 : 9)} y="4" width={wide ? 56 : 18} height="18" rx="9" fill="#fff" stroke="#dde2ea"/>
                                <text x={x} y="17" textAnchor="middle" fontSize="12" fill={INK}><tspan fontWeight="700">{i + 1}</tspan>{wide && <tspan dx="5">{formatClock(interval.end - interval.start)}</tspan>}</text>
                            </g>
                        );
                    })}
                    {active !== null && (
                        <>
                            <line x1={toX(second)} x2={toX(second)} y1={top} y2={height - bottom} stroke={INK_SOFT}/>
                            {bpm > 0 && <circle cx={toX(second)} cy={toY(bpm)} r="5.5" fill={ZONES[zone]?.color ?? BELOW_ZONES} stroke={SURFACE} strokeWidth="2"/>}
                        </>
                    )}
                </svg>
            )}
            {active !== null && (
                <div className="chart__tip" style={tipStyle(toX(second), bpm ? toY(bpm) : top + 44, width)}>
                    <strong>{bpm ? `${bpm} bpm` : "Nessuna lettura"}</strong>
                    {bpm > 0 && <span className="chart__tip-row"><i style={{background: ZONES[zone]?.color ?? BELOW_ZONES}}/>{ZONES[zone]?.label ?? "Sotto le zone"}, {Math.round(bpm / hrMax * 100)}%</span>}
                    <small>al minuto {formatClock(second)}{block >= 0 ? `, blocco ${block + 1}` : ""}</small>
                </div>
            )}
        </div>
    );
}

const MINI_POINTS = 90;

/** L'impronta di un allenamento: la stessa curva in piccolo, sempre sulla stessa scala, da confrontare a occhio. */
export function MiniHeart({series, hrMax, height = 34}: {series: HeartSeries; hrMax: number; height?: number}) {
    const id = safeId(useId());
    const toY = (bpm: number) => 2 + (1 - Math.max(bpm / hrMax - 0.4, 0) / 0.62) * (height - 3);
    const {line, area} = useMemo(() => {
        const values = resample(series, MINI_POINTS);
        const pieces = strokes(values, series.bpm.length * series.step / values.length);
        const x = (index: number) => index / Math.max(values.length - 1, 1) * 100;
        const lines = pieces.map(piece => pathOf(values, piece, x, toY));
        return {line: lines.join(""), area: lines.map((path, i) => path && `${path}L${x(pieces[i][1]).toFixed(1)} ${height}L${x(pieces[i][0]).toFixed(1)} ${height}Z`).join("")};
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [series, hrMax, height]);
    return (
        <svg className="mini-heart" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{height}} aria-hidden="true">
            <defs><ZoneGradient id={id} hrMax={hrMax} toY={toY}/></defs>
            <path d={area} fill={`url(#${id})`} fillOpacity="0.2"/>
            <path d={line} fill="none" stroke={`url(#${id})`} strokeWidth="1.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
        </svg>
    );
}

export function ZoneBar({zones, height = 8}: {zones: HeartZones; height?: number}) {
    const parts = ZONES.filter(zone => zones[zone.key] > 0);
    return (
        <span className="zone-bar" style={{height}} role="img" aria-label={parts.map(zone => `${zone.label} ${formatClock(zones[zone.key])}`).join(", ")}>
            {parts.map(zone => <i key={zone.key} style={{flexGrow: zones[zone.key], background: zone.color}} title={`${zone.label}: ${formatClock(zones[zone.key])}`}/>)}
        </span>
    );
}

/** Le zone in ordine d'intensità, con i battiti a cui corrispondono e il tempo passato in ognuna. */
export function ZoneTable({zones, hrMax}: {zones: HeartZones; hrMax: number}) {
    const total = ZONES.reduce((sum, zone) => sum + zones[zone.key], 0);
    const longest = Math.max(...ZONES.map(zone => zones[zone.key]), 1);
    return (
        <table className="zone-table">
            <thead><tr><th scope="col">Zona</th><th scope="col">bpm</th><th scope="col" aria-label="Tempo in proporzione"/><th scope="col">Tempo</th><th scope="col">Quota</th></tr></thead>
            <tbody>
                {ZONES.map((zone, index) => ({zone, index})).reverse().map(({zone, index}) => (
                    <tr key={zone.key}>
                        <th scope="row"><i style={{background: zone.color}}/>{zone.label}</th>
                        <td>{zoneRange(index, hrMax)}</td>
                        <td><span className="zone-table__track"><i style={{width: `${zones[zone.key] / longest * 100}%`, background: zone.color}}/></span></td>
                        <td>{formatClock(zones[zone.key])}</td>
                        <td>{total ? Math.round(zones[zone.key] / total * 100) : 0}%</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** Il carico degli ultimi sette giorni dentro la fascia del tuo solito. */
export function LoadChart({points, height = 150}: {points: LoadPoint[]; height?: number}) {

    const [holder, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const ticks = useMemo(() => niceTicks(0, Math.max(...points.map(point => Math.max(point.load, (point.usual ?? 0) * LOAD_BAND[1])), 1), 3), [points]);
    const left = 34;
    const right = 10;
    const top = 8;
    const bottom = 22;
    const highest = ticks[ticks.length - 1];
    const toX = (index: number) => left + index / Math.max(points.length - 1, 1) * (width - left - right);
    const toY = (value: number) => top + (1 - value / highest) * (height - top - bottom);
    const line = points.map((point, i) => `${i ? "L" : "M"}${toX(i).toFixed(1)} ${toY(point.load).toFixed(1)}`).join("");
    const known = points.map((point, i) => ({...point, i})).filter(point => point.usual !== null);
    const band = known.length > 1
        ? `${known.map((point, k) => `${k ? "L" : "M"}${toX(point.i).toFixed(1)} ${toY(point.usual! * LOAD_BAND[1]).toFixed(1)}`).join("")}${[...known].reverse().map(point => `L${toX(point.i).toFixed(1)} ${toY(point.usual! * LOAD_BAND[0]).toFixed(1)}`).join("")}Z`
        : "";
    const shown = active ?? points.length - 1;
    const point = points[shown];

    const onKey = (event: KeyboardEvent) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        setActive(index => Math.max(0, Math.min(points.length - 1, (index ?? points.length - 1) + (event.key === "ArrowLeft" ? -1 : 1))));
    };

    return (
        <div ref={holder} className="chart">
            {width > 0 && point && (
                <svg
                    width={width}
                    height={height}
                    role="img"
                    tabIndex={0}
                    aria-label={`Carico degli ultimi sette giorni: ${Math.round(points[points.length - 1].load)}. Usa le frecce per leggere i giorni.`}
                    onPointerMove={event => {
                        const box = event.currentTarget.getBoundingClientRect();
                        const index = Math.round(((event.clientX - box.left) * (width / box.width) - left) / (width - left - right) * (points.length - 1));
                        setActive(Math.max(0, Math.min(points.length - 1, index)));
                    }}
                    onPointerLeave={() => setActive(null)}
                    onBlur={() => setActive(null)}
                    onKeyDown={onKey}
                >
                    {band && <path d={band} fill="#f3e9e2"/>}
                    {ticks.map(tick => (
                        <g key={tick}>
                            <line x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} stroke={tick === 0 ? "#c6cdd8" : GRID}/>
                            <text x={left - 7} y={toY(tick) + 4} textAnchor="end" fontSize="12" fill={INK_SOFT}>{tick}</text>
                        </g>
                    ))}
                    {[0, points.length - 1].map((index, i) => <text key={index} x={i ? width - right : left} y={height - 5} textAnchor={i ? "end" : "start"} fontSize="12" fill={INK_SOFT}>{shortDate(points[index].date)}</text>)}
                    <path d={line} fill="none" stroke={ZONES[3].color} strokeWidth="2" strokeLinejoin="round"/>
                    {active !== null && <line x1={toX(active)} x2={toX(active)} y1={top} y2={height - bottom} stroke={INK_SOFT}/>}
                    <circle cx={toX(shown)} cy={toY(point.load)} r="4.5" fill={ZONES[3].color} stroke={SURFACE} strokeWidth="2"/>
                </svg>
            )}
            {active !== null && point && (
                <div className="chart__tip" style={tipStyle(toX(active), toY(point.load), width)}>
                    <strong>Carico {Math.round(point.load)}</strong>
                    {point.usual !== null && <span>Di solito {Math.round(point.usual * LOAD_BAND[0])}–{Math.round(point.usual * LOAD_BAND[1])}</span>}
                    <small>7 giorni fino al {shortDate(point.date)}</small>
                </div>
            )}
        </div>
    );
}

/** Tutti i blocchi della sessione fatti partire insieme: si vede quanto ci metti a salire e se cedi alla fine. */
export function BlockOverlay({series, intervals, hrMax, height = 230}: {series: HeartSeries; intervals: HeartInterval[]; hrMax: number; height?: number}) {

    const [holder, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const curve = useMemo(() => smooth(series, 4), [series]);
    const blocks = intervals.slice(-BLOCK_COLORS.length);
    const lead = 30;
    const longest = Math.max(...blocks.map(block => block.end - block.start), BLOCK_SECONDS) + 60;
    const values = blocks.map(block => curve.slice(Math.max(Math.round((block.start - lead) / series.step), 0), Math.round((block.start + longest) / series.step)));
    const all = values.flat().filter(value => !Number.isNaN(value));
    const low = Math.floor(Math.min(...all, hrMax * 0.8) / 10) * 10;
    const high = Math.ceil(Math.max(...all, hrMax * 0.98) / 10) * 10;
    const left = 38;
    const right = 14;
    const top = 8;
    const bottom = 26;
    const plot = Math.max(width - left - right, 1);
    const toX = (seconds: number) => left + (seconds + lead) / (longest + lead) * plot;
    const toY = (bpm: number) => top + (1 - (bpm - low) / (high - low)) * (height - top - bottom);
    const ticks = niceTicks(low, high, 4).filter(tick => tick >= low && tick <= high);
    const at = (index: number, second: number) => values[index][Math.round((second + Math.min(lead, blocks[index].start)) / series.step)];
    const colorOf = (index: number) => BLOCK_COLORS[index + BLOCK_COLORS.length - blocks.length];

    return (
        <div>
            <ul className="segments__legend block-legend">
                {blocks.map((block, i) => <li key={block.start}><i style={{background: colorOf(i)}}/><span>Blocco {intervals.indexOf(block) + 1}</span></li>)}
                <li><i style={{background: "#f6ddd0"}}/><span>Fascia 85–95%</span></li>
            </ul>
            <div ref={holder} className="chart">
                {width > 0 && (
                    <svg
                        width={width}
                        height={height}
                        role="img"
                        tabIndex={0}
                        aria-label="I blocchi intensi sovrapposti, dall'inizio di ognuno. I numeri sono nella tabella del dettaglio."
                        onPointerMove={event => {
                            const box = event.currentTarget.getBoundingClientRect();
                            const second = ((event.clientX - box.left) * (width / box.width) - left) / plot * (longest + lead) - lead;
                            setActive(second >= -lead && second <= longest ? Math.round(second / 5) * 5 : null);
                        }}
                        onPointerLeave={() => setActive(null)}
                    >
                        <rect x={left} width={plot} y={toY(hrMax * TARGET_HIGH)} height={toY(hrMax * TARGET_LOW) - toY(hrMax * TARGET_HIGH)} fill="#f6ddd0" fillOpacity="0.75"/>
                        {ticks.map(tick => (
                            <g key={tick}>
                                <line x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} stroke={GRID}/>
                                <text x={left - 8} y={toY(tick) + 4} textAnchor="end" fontSize="12" fill={INK_SOFT}>{tick}</text>
                            </g>
                        ))}
                        {Array.from({length: Math.floor(longest / 60) + 1}, (_, minute) => <text key={minute} x={toX(minute * 60)} y={height - 8} textAnchor="middle" fontSize="12" fill={INK_SOFT}>{minute}′</text>)}
                        {values.map((list, i) => {
                            const offset = Math.min(lead, blocks[i].start);
                            return strokes(list, series.step).map(piece => (
                                <path key={`${i}-${piece[0]}`} d={pathOf(list, piece, index => toX(index * series.step - offset), toY)} fill="none" stroke={colorOf(i)} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round"/>
                            ));
                        })}
                        {active !== null && <line x1={toX(active)} x2={toX(active)} y1={top} y2={height - bottom} stroke={INK_SOFT}/>}
                        {active !== null && values.map((_, i) => {
                            const bpm = at(i, active);
                            return bpm ? <circle key={i} cx={toX(active)} cy={toY(bpm)} r="4" fill={colorOf(i)} stroke={SURFACE} strokeWidth="2"/> : null;
                        })}
                    </svg>
                )}
                {active !== null && (
                    <div className="chart__tip" style={tipStyle(toX(active), 70, width)}>
                        <strong>{active < 0 ? `${-active} s prima` : `Al minuto ${formatClock(active)}`}</strong>
                        {values.map((_, i) => at(i, active) ? <span key={i} className="chart__tip-row"><i style={{background: colorOf(i)}}/>Blocco {intervals.indexOf(blocks[i]) + 1}: {Math.round(at(i, active))} bpm</span> : null)}
                    </div>
                )}
            </div>
        </div>
    );
}

/** Una sessione come striscia di colore: zona per zona, tutte sullo stesso asse dei minuti. */
export function HeartStrip({series, hrMax, minutes}: {series: HeartSeries; hrMax: number; minutes: number}) {
    const runs = useMemo(() => {
        const count = Math.max(Math.round(series.bpm.length * series.step / 10), 1);
        const values = resample(series, count);
        const list: {from: number; to: number; zone: number | null}[] = [];
        values.forEach((value, i) => {
            const zone = Number.isNaN(value) ? null : zoneIndex(value, hrMax);
            const last = list[list.length - 1];
            if (last && last.zone === zone) last.to = i + 1;
            else list.push({from: i, to: i + 1, zone});
        });
        return list.map(run => ({...run, from: run.from / count, to: run.to / count}));
    }, [series, hrMax]);
    const span = series.bpm.length * series.step / 60 / minutes * 100;
    return (
        <svg className="heart-strip" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
            {runs.map(run => run.zone === null ? null : <rect key={run.from} x={run.from * span} width={(run.to - run.from) * span + 0.05} y="0" height="20" fill={ZONES[run.zone]?.color ?? "#e4e9f0"}/>)}
        </svg>
    );
}
