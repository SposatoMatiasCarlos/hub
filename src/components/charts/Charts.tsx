import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type CSSProperties} from "react";
import "./Charts.css";

/** Ordine fisso: il colore segue l'entità, mai la sua posizione in classifica. */
export const SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];

const INK_SOFT = "#5a6372";
const GRID = "#e6eaf0";
const BASELINE = "#c6cdd8";
const SURFACE = "#ffffff";

export interface DatePoint {
    date: string;
    value: number;
}

export const dateMs = (date: string) => new Date(`${date}T12:00:00`).getTime();

const DAY = new Intl.DateTimeFormat("it-IT", {day: "numeric", month: "short"});
const DAY_WITH_YEAR = new Intl.DateTimeFormat("it-IT", {day: "numeric", month: "short", year: "numeric"});

/** Con spazi che non vanno a capo: una data spezzata su due righe si legge male, soprattutto nelle tabelle. */
export function shortDate(date: string, withYear = false): string {
    return (withYear ? DAY_WITH_YEAR : DAY).format(dateMs(date)).replace(/ /g, "\u00a0");
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
    const element = useRef<T>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        if (!element.current) return;
        setWidth(element.current.clientWidth);
        const observer = new ResizeObserver(() => setWidth(element.current?.clientWidth ?? 0));
        observer.observe(element.current);
        return () => observer.disconnect();
    }, []);
    return [element, width];
}

/** Tacche "tonde" dell'asse: 0, 500, 1000 e non 0, 487, 974. */
export function niceTicks(min: number, max: number, count = 4): number[] {
    if (min === max) {
        const pad = Math.abs(min) * 0.1 || 1;
        min -= pad;
        max += pad;
    }
    const rough = (max - min) / count;
    const power = 10 ** Math.floor(Math.log10(rough));
    const fraction = rough / power;
    const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
    const first = Math.floor(min / step) * step;
    const last = Math.ceil(max / step) * step;
    const ticks: number[] = [];
    for (let value = first; value <= last + step / 2; value += step) ticks.push(Math.round(value / step) * step);
    return ticks;
}

export function tipStyle(x: number, y: number, width: number): React.CSSProperties {
    const flip = x > width - 170;
    return {left: flip ? undefined : x + 12, right: flip ? width - x + 12 : undefined, top: Math.max(y - 44, 0)};
}

interface LineChartProps {
    points: DatePoint[];
    label: string;
    color?: string;
    format: (value: number) => string;
    formatAxis?: (value: number) => string;
    height?: number;
    /** Per quantità che partono da zero, come i passi. */
    fromZero?: boolean;
    /** Un punto per ogni valore: fra un allenamento e l'altro si vede quanto tempo è passato. */
    dots?: boolean;
    /** Un valore scritto a mano resta quello fino al successivo: una linea dritta inventerebbe quelli in mezzo. */
    stepped?: boolean;
    /** Fin dove arriva l'asse, oltre l'ultimo punto: il tratto in più è punteggiato, perché è solo l'ultimo valore noto. */
    until?: string;
    /** Un alone sotto la linea. Sfuma prima dell'asse, quindi non si legge come un'area da misurare. */
    glow?: boolean;
}

export function LineChart({points, label, color = SERIES[0], format, formatAxis = format, height = 220, fromZero, dots, stepped, until, glow}: LineChartProps) {

    const [holder, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const glowId = useId();

    const scale = useMemo(() => {
        const values = points.map(point => point.value);
        const low = fromZero ? 0 : Math.min(...values);
        const ticks = niceTicks(low, Math.max(...values));
        const longest = Math.max(...ticks.map(tick => formatAxis(tick).length));
        const left = Math.min(Math.max(longest * 7 + 10, 34), 92);
        const top = 12;
        const right = 14;
        const bottom = 26;
        const first = dateMs(points[0]?.date ?? "2000-01-01");
        const last = Math.max(dateMs(points[points.length - 1]?.date ?? "2000-01-01"), until ? dateMs(until) : 0);
        const toX = (date: string) => last === first
            ? left + (width - left - right) / 2
            : left + (dateMs(date) - first) / (last - first) * (width - left - right);
        const yLow = ticks[0];
        const yHigh = ticks[ticks.length - 1];
        const toY = (value: number) => top + (1 - (value - yLow) / (yHigh - yLow)) * (height - top - bottom);
        return {ticks, left, right, top, bottom, toX, toY, first, last};
    }, [points, width, height, fromZero, formatAxis, until]);

    if (points.length === 0) return <div ref={holder} className="chart chart--empty"/>;

    const {ticks, left, right, bottom, toX, toY, first, last} = scale;
    const plotted = width > 0 ? points.map(point => ({x: toX(point.date), y: toY(point.value), point})) : [];
    const line = plotted.map((item, i) => i && stepped ? `H${item.x.toFixed(1)}V${item.y.toFixed(1)}` : `${i ? "L" : "M"}${item.x.toFixed(1)} ${item.y.toFixed(1)}`).join("");
    const baseY = toY(ticks[0]);
    // Il riempimento ha senso solo se l'asse parte da zero: altrimenti ingigantirebbe le differenze.
    const area = plotted.length > 1 && ticks[0] === 0 ? `${line}L${plotted[plotted.length - 1].x.toFixed(1)} ${baseY}L${plotted[0].x.toFixed(1)} ${baseY}Z` : "";
    const end = plotted[plotted.length - 1];
    const current = active !== null ? plotted[active] : null;
    const single = first === last;
    const tail = end && until && last > dateMs(end.point.date) ? width - right : null;
    const halo = glow && plotted.length > 0 && !single ? `${line}${tail ? `H${tail}` : ""}V${baseY}H${plotted[0].x.toFixed(1)}Z` : "";

    const xLabels = (() => {
        if (single) return [points[0].date];
        const count = Math.max(Math.min(Math.floor((width - left - right) / 90), 6), 2);
        const labels: string[] = [];
        for (let i = 0; i < count; i++) labels.push(new Date(first + (last - first) * i / (count - 1)).toISOString().slice(0, 10));
        return labels;
    })();
    const longRange = last - first > 330 * 86400000;

    const onPointer = (event: ReactPointerEvent<SVGSVGElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - box.left) * (width / box.width);
        let best = 0;
        plotted.forEach((item, i) => {
            if (stepped ? item.x <= x : Math.abs(item.x - x) < Math.abs(plotted[best].x - x)) best = i;
        });
        setActive(best);
    };

    const onKey = (event: KeyboardEvent) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const step = event.key === "ArrowLeft" ? -1 : 1;
            setActive(index => Math.max(0, Math.min(points.length - 1, (index ?? points.length - 1) + step)));
        } else if (event.key === "Escape" && active !== null) {
            event.stopPropagation();
            setActive(null);
        }
    };

    const lastPoint = points[points.length - 1];

    return (
        <div ref={holder} className="chart">
            {width > 0 && (
                <svg
                    width={width}
                    height={height}
                    role="img"
                    tabIndex={0}
                    aria-label={`${label}: ultimo valore ${format(lastPoint.value)} il ${shortDate(lastPoint.date, true)}. Usa le frecce per leggere i punti.`}
                    onPointerMove={onPointer}
                    onPointerLeave={() => setActive(null)}
                    onKeyDown={onKey}
                    onBlur={() => setActive(null)}
                >
                    {ticks.map(tick => (
                        <g key={tick}>
                            <line x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} stroke={tick === ticks[0] ? BASELINE : GRID} strokeWidth="1"/>
                            <text x={left - 8} y={toY(tick) + 4} textAnchor="end" fontSize="12" fill={INK_SOFT}>{formatAxis(tick)}</text>
                        </g>
                    ))}
                    {xLabels.map((date, i) => (
                        <text
                            key={date}
                            x={single ? toX(date) : left + (width - left - right) * i / (xLabels.length - 1)}
                            y={height - bottom + 18}
                            textAnchor={single ? "middle" : i === 0 ? "start" : i === xLabels.length - 1 ? "end" : "middle"}
                            fontSize="12"
                            fill={INK_SOFT}
                        >
                            {shortDate(date, longRange)}
                        </text>
                    ))}
                    {halo && (
                        <>
                            <linearGradient id={glowId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0" stopColor={color} stopOpacity="0.2"/>
                                <stop offset="0.85" stopColor={color} stopOpacity="0"/>
                            </linearGradient>
                            <path d={halo} fill={`url(#${glowId})`}/>
                        </>
                    )}
                    {tail && <path d={`M${end.x} ${end.y}H${tail}`} stroke={color} strokeWidth="2" strokeDasharray="1 6" strokeLinecap="round"/>}
                    {area && <path d={area} fill={color} fillOpacity="0.1"/>}
                    {plotted.length > 1 && <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>}
                    {dots && plotted.map((item, i) => <circle key={i} cx={item.x} cy={item.y} r="2.5" fill={color} stroke={SURFACE} strokeWidth="1"/>)}
                    {current && <line x1={current.x} x2={current.x} y1={scale.top} y2={baseY} stroke={INK_SOFT} strokeWidth="1"/>}
                    {!current && end && <circle cx={end.x} cy={end.y} r="4" fill={color} stroke={SURFACE} strokeWidth="2"/>}
                    {current && <circle cx={current.x} cy={current.y} r="5" fill={color} stroke={SURFACE} strokeWidth="2"/>}
                </svg>
            )}
            {current && (
                <div className="chart__tip" style={tipStyle(current.x, current.y, width)}>
                    <strong>{format(current.point.value)}</strong>
                    <span>{label}</span>
                    <small>{shortDate(current.point.date, true)}</small>
                </div>
            )}
        </div>
    );
}

export interface ColumnDatum {
    key: string;
    label: string;
    /** Etichetta completa nel riquadro al passaggio del mouse. */
    detail?: string;
    value: number;
}

interface ColumnChartProps {
    data: ColumnDatum[];
    label: string;
    color?: string;
    format: (value: number) => string;
    formatAxis?: (value: number) => string;
    height?: number;
    /** Per conteggi: niente tacche a 0,25 esami. */
    wholeNumbers?: boolean;
    /** Spazio minimo fra le etichette in basso. */
    labelGap?: number;
}

export function ColumnChart({data, label, color = SERIES[0], format, formatAxis = format, height = 220, wholeNumbers, labelGap = 64}: ColumnChartProps) {

    const [holder, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const ticks = useMemo(() => {
        const all = niceTicks(0, Math.max(...data.map(item => item.value), 1));
        return wholeNumbers ? all.filter(Number.isInteger) : all;
    }, [data, wholeNumbers]);
    const longest = Math.max(...ticks.map(tick => formatAxis(tick).length));
    const left = Math.min(Math.max(longest * 7 + 10, 34), 92);
    const right = 8;
    const top = 12;
    const bottom = 26;
    const step = data.length > 0 ? (width - left - right) / data.length : 0;
    const barWidth = Math.min(24, Math.max(step - 2, 2));
    const yHigh = ticks[ticks.length - 1];
    const toY = (value: number) => top + (1 - value / yHigh) * (height - top - bottom);
    const baseY = toY(0);
    const labelEvery = Math.max(Math.ceil(data.length / Math.max(Math.floor((width - left - right) / labelGap), 1)), 1);
    const current = active !== null ? data[active] : null;

    const onKey = (event: KeyboardEvent) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const move = event.key === "ArrowLeft" ? -1 : 1;
            setActive(index => Math.max(0, Math.min(data.length - 1, (index ?? data.length - 1) + move)));
        } else if (event.key === "Escape" && active !== null) {
            event.stopPropagation();
            setActive(null);
        }
    };

    return (
        <div ref={holder} className="chart">
            {width > 0 && (
                <svg
                    width={width}
                    height={height}
                    role="img"
                    tabIndex={0}
                    aria-label={`${label}, ${data.length} colonne. Usa le frecce per leggerle.`}
                    onPointerLeave={() => setActive(null)}
                    onKeyDown={onKey}
                    onBlur={() => setActive(null)}
                >
                    {ticks.map(tick => (
                        <g key={tick}>
                            <line x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} stroke={tick === 0 ? BASELINE : GRID} strokeWidth="1"/>
                            <text x={left - 8} y={toY(tick) + 4} textAnchor="end" fontSize="12" fill={INK_SOFT}>{formatAxis(tick)}</text>
                        </g>
                    ))}
                    {data.map((item, i) => {
                        const x = left + step * i + (step - barWidth) / 2;
                        const y = toY(item.value);
                        const radius = Math.min(4, barWidth / 2, baseY - y);
                        return (
                            <g key={item.key} onPointerEnter={() => setActive(i)}>
                                {/* L'area sensibile è tutta la colonna: una barra bassa si raggiunge comunque. */}
                                <rect x={left + step * i} y={top} width={step} height={baseY - top} fill="transparent"/>
                                {item.value > 0 && (
                                    <path
                                        d={`M${x} ${baseY}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + barWidth - radius}Q${x + barWidth} ${y} ${x + barWidth} ${y + radius}V${baseY}Z`}
                                        fill={color}
                                        fillOpacity={active === null || active === i ? 1 : 0.5}
                                    />
                                )}
                                {i % labelEvery === 0 && (
                                    <text x={left + step * i + step / 2} y={height - bottom + 18} textAnchor="middle" fontSize="12" fill={INK_SOFT}>{item.label}</text>
                                )}
                            </g>
                        );
                    })}
                </svg>
            )}
            {current && active !== null && (
                <div className="chart__tip" style={tipStyle(left + step * active + step / 2, toY(current.value), width)}>
                    <strong>{format(current.value)}</strong>
                    <span>{label}</span>
                    <small>{current.detail ?? current.label}</small>
                </div>
            )}
        </div>
    );
}

export interface RankedDatum {
    key: string;
    label: string;
    value: number;
}

/** Classifica orizzontale: i nomi lunghi si leggono e il valore è scritto accanto alla barra. */
export function RankedBars({data, format, color = SERIES[0]}: {data: RankedDatum[]; format: (value: number) => string; color?: string}) {
    const max = Math.max(...data.map(item => item.value), 1);
    return (
        <ul className="ranked">
            {data.map(item => (
                <li key={item.key}>
                    <span className="ranked__label" title={item.label}>{item.label}</span>
                    <span className="ranked__track">
                        <i style={{width: `${Math.max(item.value / max * 100, 1)}%`, background: color}}/>
                    </span>
                    <span className="ranked__value">{format(item.value)}</span>
                </li>
            ))}
        </ul>
    );
}

export interface SegmentDatum {
    key: string;
    label: string;
    value: number;
    color: string;
}

/**
 * Un anello e la sua legenda, che è anche la tabella: nome, quota e valore di ogni parte.
 * Passando su una parte il centro dice la sua quota; a riposo ci sta ciò che passa chi lo usa.
 */
export function Donut({data, format, center, label}: {data: SegmentDatum[]; format: (value: number) => string; center: ReactNode; label: string}) {
    const [active, setActive] = useState<string | null>(null);
    const total = data.reduce((sum, item) => sum + item.value, 0);
    if (total <= 0) return null;
    const percent = (value: number) => `${(value / total * 100).toLocaleString("it-IT", {maximumFractionDigits: 1})}%`;
    const size = 208;
    const thick = 30;
    const radius = (size - thick) / 2 - 3;
    const round = 2 * Math.PI * radius;
    const gap = data.length > 1 ? 3 : 0;
    let from = 0;
    const current = data.find(item => item.key === active);
    return (
        <div className="donut" onPointerLeave={() => setActive(null)}>
            <div className="donut__ring">
                <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${data.map(item => `${item.label} ${percent(item.value)}`).join(", ")}`}>
                    {data.map(item => {
                        const length = item.value / total * round;
                        const start = from;
                        from += length;
                        return (
                            <circle
                                key={item.key}
                                cx={size / 2}
                                cy={size / 2}
                                r={radius}
                                fill="none"
                                stroke={item.color}
                                strokeWidth={active === item.key ? thick + 5 : thick}
                                strokeOpacity={active === null || active === item.key ? 1 : 0.35}
                                strokeDasharray={`${Math.max(length - gap, 1.5)} ${round}`}
                                strokeDashoffset={-start}
                                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                                onPointerEnter={() => setActive(item.key)}
                            />
                        );
                    })}
                </svg>
                <div className="donut__center">{current ? <><strong>{percent(current.value)}</strong><span>{current.label}</span></> : center}</div>
            </div>
            <ul className="donut__legend">
                {data.map(item => (
                    <li key={item.key} className={active === item.key ? "is-active" : undefined} onPointerEnter={() => setActive(item.key)}>
                        <i style={{background: item.color}} aria-hidden="true"/>
                        <span>{item.label}</span>
                        <strong>{percent(item.value)}</strong>
                        <small>{format(item.value)}</small>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** Barra alta divisa in parti, con la legenda sotto: per poche parti di un totale. */
export function SegmentedBar({data, format}: {data: SegmentDatum[]; format: (value: number) => string}) {
    const total = data.reduce((sum, item) => sum + item.value, 0);
    if (total <= 0) return null;
    const percent = (value: number) => (value / total * 100).toLocaleString("it-IT", {maximumFractionDigits: 1});
    return (
        <div className="segments">
            <div className="segments__bar" role="img" aria-label={data.map(item => `${item.label} ${percent(item.value)}%`).join(", ")}>
                {data.map(item => (
                    <i key={item.key} style={{flexGrow: item.value, background: item.color}} title={`${item.label}: ${format(item.value)} (${percent(item.value)}%)`}/>
                ))}
            </div>
            <ul className="segments__legend">
                {data.map(item => (
                    <li key={item.key}>
                        <i style={{background: item.color}}/>
                        <span>{item.label}</span>
                        <strong>{percent(item.value)}%</strong>
                        <small>{format(item.value)}</small>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export interface StackedRow {
    key: string;
    label: string;
    detail: string;
    target?: string;
    band?: boolean;
    parts: {key: string; value: number}[];
}

/** Colonne divise in parti, con la legenda sopra: una per sessione, con i minuti in ciascuna zona. */
export function StackedColumns({rows, series, format, formatAxis = format, height = 240, onSelect, emptyText, goal}: {
    rows: StackedRow[];
    series: {key: string; label: string; color: string}[];
    format: (value: number) => string;
    formatAxis?: (value: number) => string;
    height?: number;
    onSelect?: (key: string) => void;
    /** Cosa dire di una colonna vuota. */
    emptyText?: string;
    /** Una soglia da raggiungere, tratteggiata sopra le colonne. */
    goal?: {value: number; label: string};
}) {

    const [holder, width] = useWidth<HTMLDivElement>();
    const [active, setActive] = useState<number | null>(null);
    const totals = rows.map(row => row.parts.reduce((sum, part) => sum + part.value, 0));
    const ticks = useMemo(() => niceTicks(0, Math.max(...totals, goal?.value ?? 1)), [totals.join(), goal?.value]);
    const left = 40;
    const right = goal ? 46 : 8;
    const top = 8;
    const bottom = 26;
    const step = rows.length ? (width - left - right) / rows.length : 0;
    const barWidth = Math.min(24, Math.max(step - 2, 2));
    const yHigh = ticks[ticks.length - 1];
    const toY = (value: number) => top + (1 - value / yHigh) * (height - top - bottom);
    const labelEvery = Math.max(Math.ceil(rows.length / Math.max(Math.floor((width - left - right) / 64), 1)), 1);
    const current = active !== null ? rows[active] : null;

    return (
        <div className="stacked">
            <ul className="segments__legend stacked__legend">
                {series.map(item => <li key={item.key}><i style={{background: item.color}}/><span>{item.label}</span></li>)}
            </ul>
            <div ref={holder} className="chart">
                {width > 0 && (
                    <svg
                        width={width}
                        height={height}
                        role="img"
                        tabIndex={0}
                        aria-label={`${rows.length} sessioni. Usa le frecce per leggerle, Invio per aprirne una.`}
                        onPointerLeave={() => setActive(null)}
                        onBlur={() => setActive(null)}
                        onKeyDown={event => {
                            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                                event.preventDefault();
                                const move = event.key === "ArrowLeft" ? -1 : 1;
                                setActive(index => Math.max(0, Math.min(rows.length - 1, (index ?? rows.length - 1) + move)));
                            } else if (event.key === "Enter" && active !== null && rows[active].target) {
                                onSelect?.(rows[active].target!);
                            }
                        }}
                    >
                        {ticks.map(tick => (
                            <g key={tick}>
                                <line x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} stroke={tick === 0 ? BASELINE : GRID} strokeWidth="1"/>
                                <text x={left - 8} y={toY(tick) + 4} textAnchor="end" fontSize="12" fill={INK_SOFT}>{formatAxis(tick)}</text>
                            </g>
                        ))}
                        {rows.map((row, i) => row.band ? <rect key={`band-${row.key}`} x={left + step * i} y={top} width={step} height={height - top - bottom} fill="#f4f6f9"/> : null)}
                        {ticks.map(tick => <line key={`grid-${tick}`} x1={left} x2={width - right} y1={toY(tick)} y2={toY(tick)} stroke={tick === 0 ? BASELINE : GRID} strokeWidth="1"/>)}
                        {rows.map((row, i) => {
                            const x = left + step * i + (step - barWidth) / 2;
                            let sum = 0;
                            const visible = row.parts.filter(part => part.value > 0);
                            return (
                                <g key={row.key} onPointerEnter={() => setActive(i)} onClick={() => {
                                    if (row.target) onSelect?.(row.target);
                                }} style={onSelect && row.target ? {cursor: "pointer"} : undefined} opacity={active === null || active === i ? 1 : 0.55}>
                                    <rect x={left + step * i} y={top} width={step} height={height - top - bottom} fill="transparent"/>
                                    {visible.map((part, index) => {
                                        const from = toY(sum);
                                        sum += part.value;
                                        const to = toY(sum);
                                        const isTop = index === visible.length - 1;
                                        const color = series.find(item => item.key === part.key)?.color;
                                        // 2px di stacco fra le parti; solo la cima ha gli angoli tondi.
                                        const gap = index > 0 ? 2 : 0;
                                        const y = to;
                                        const h = Math.max(from - to - gap, 0.5);
                                        const r = isTop ? Math.min(4, h, barWidth / 2) : 0;
                                        return <path key={part.key} fill={color} d={`M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + barWidth - r}Q${x + barWidth} ${y} ${x + barWidth} ${y + r}V${y + h}Z`}/>;
                                    })}
                                    {/* Un trattino a terra per i giorni vuoti: si contano a colpo d'occhio. */}
                                    {visible.length === 0 && <rect x={x} y={toY(0) - 2} width={barWidth} height={2} fill={BASELINE}/>}
                                    {i % labelEvery === 0 && <text x={left + step * i + step / 2} y={height - bottom + 18} textAnchor="middle" fontSize="12" fill={INK_SOFT}>{row.label}</text>}
                                </g>
                            );
                        })}
                        {goal && (
                            <g pointerEvents="none">
                                <line x1={left} x2={width - right} y1={toY(goal.value)} y2={toY(goal.value)} stroke="#151a23" strokeWidth="1.2" strokeDasharray="5 4"/>
                                <rect x={width - right + 6} y={toY(goal.value) - 9} width="34" height="18" rx="9" fill="#151a23"/>
                                <text x={width - right + 23} y={toY(goal.value) + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">{goal.label}</text>
                            </g>
                        )}
                    </svg>
                )}
                {current && active !== null && (
                    <div className="chart__tip" style={tipStyle(left + step * active + step / 2, 60, width)}>
                        <strong>{totals[active] > 0 ? format(totals[active]) : emptyText ?? format(0)}</strong>
                        <small>{current.detail}</small>
                        {current.parts.filter(part => part.value > 0).reverse().map(part => (
                            <span key={part.key} className="chart__tip-row"><i style={{background: series.find(item => item.key === part.key)?.color}}/>{series.find(item => item.key === part.key)?.label}: {format(part.value)}</span>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

const CALENDAR_STEPS = [
    {below: 15, color: "#cdd7f8", label: "Meno di 15′"},
    {below: 30, color: "#9fb2ef", label: "15–30′"},
    {below: 45, color: "#6f87e0", label: "30–45′"},
    {below: 60, color: "#4259bd", label: "45–60′"},
    {below: Infinity, color: "#1e2b73", label: "Oltre 60′"},
];

interface CalendarDay {
    date: string;
    minutes: number;
    workouts: {id: string}[];
}

/** Un quadretto per ogni giorno, a settimane: la costanza, o la sua mancanza, si vede subito. */
export function ConsistencyCalendar<T extends CalendarDay>({days, describe, onSelect}: {days: T[]; describe: (day: T) => string; onSelect?: (id: string) => void}) {

    const [active, setActive] = useState<T | null>(null);
    const weekdayOf = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const lead = days.length ? weekdayOf(days[0].date) : 0;
    const columns = Math.ceil((lead + days.length) / 7);
    const months: {column: number; label: string}[] = [];
    days.forEach((day, i) => {
        if (day.date.endsWith("-01") || i === 0) months.push({column: Math.floor((lead + i) / 7), label: new Date(`${day.date}T12:00:00`).toLocaleDateString("it-IT", {month: "short"})});
    });
    const shown = months.filter((month, i) => !months[i + 1] || months[i + 1].column - month.column >= 3);

    return (
        <div className="calendar" style={{"--cell": columns > 30 ? "13px" : columns > 16 ? "18px" : "24px"} as CSSProperties} onPointerLeave={() => setActive(null)}>
            <div className="calendar__scroll">
                <div className="calendar__weekdays" aria-hidden="true">{["L", "", "M", "", "V", "", "D"].map((day, i) => <span key={i}>{day}</span>)}</div>
                <div className="calendar__months" style={{gridTemplateColumns: `repeat(${columns}, var(--cell))`}}>
                    {shown.map(month => <span key={`${month.column}-${month.label}`} style={{gridColumn: `${month.column + 1} / span 3`}}>{month.label}</span>)}
                </div>
                <div className="calendar__grid" role="img" aria-label={`${days.filter(day => day.workouts.length).length} giorni di allenamento su ${days.length}. I dati completi sono nella tabella.`} style={{gridTemplateColumns: `repeat(${columns}, var(--cell))`}}>
                    {days.map((day, i) => {
                        const step = day.workouts.length ? CALENDAR_STEPS.find(item => day.minutes < item.below) : null;
                        return (
                            <i
                                key={day.date}
                                className={day.workouts.length ? "is-active" : undefined}
                                style={{gridRow: weekdayOf(day.date) + 1, gridColumn: Math.floor((lead + i) / 7) + 1, background: step?.color}}
                                title={describe(day)}
                                onPointerEnter={() => setActive(day)}
                                onClick={() => {
                                    const last = day.workouts[day.workouts.length - 1];
                                    if (last) onSelect?.(last.id);
                                }}
                            />
                        );
                    })}
                </div>
            </div>
            <div className="calendar__foot">
                <span className="calendar__readout" role="status">{active ? describe(active) : "Passa su un giorno per leggerlo"}</span>
                <ul className="segments__legend calendar__legend">
                    <li><i className="calendar__rest"/><span>Riposo</span></li>
                    {CALENDAR_STEPS.map(item => <li key={item.label}><i style={{background: item.color}}/><span>{item.label}</span></li>)}
                </ul>
            </div>
        </div>
    );
}

export function Sparkline({values, color = SERIES[0], width = 104, height = 30}: {values: number[]; color?: string; width?: number; height?: number}) {
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const points = values.map((value, i) => [4 + i / (values.length - 1) * (width - 10), 4 + (1 - (value - min) / range) * (height - 8)]);
    const last = points[points.length - 1];
    return (
        <svg className="sparkline" width={width} height={height} aria-hidden="true">
            <polyline points={points.map(point => point.map(n => n.toFixed(1)).join(",")).join(" ")} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
            <circle cx={last[0]} cy={last[1]} r="3" fill={color} stroke={SURFACE} strokeWidth="1.5"/>
        </svg>
    );
}

export function StatTile({label, value, note}: {label: string; value: string; note?: string}) {
    return (
        <div className="stat">
            <span>{label}</span>
            <strong>{value}</strong>
            {note && <small>{note}</small>}
        </div>
    );
}

export interface TableColumn<T> {
    label: string;
    render: (row: T) => ReactNode;
    numeric?: boolean;
}

export function DataTable<T>({columns, rows, rowKey, maxHeight = 260, onRowClick}: {columns: TableColumn<T>[]; rows: T[]; rowKey: (row: T) => string; maxHeight?: number; onRowClick?: (row: T) => void}) {
    return (
        <div className="data-table" style={{maxHeight}} tabIndex={0}>
            <table>
                <thead>
                    <tr>{columns.map(column => <th key={column.label} scope="col" className={column.numeric ? "is-number" : undefined}>{column.label}</th>)}</tr>
                </thead>
                <tbody>
                    {rows.map(row => (
                        <tr
                            key={rowKey(row)}
                            className={onRowClick ? "is-clickable" : undefined}
                            tabIndex={onRowClick ? 0 : undefined}
                            onClick={onRowClick ? () => onRowClick(row) : undefined}
                            onKeyDown={onRowClick ? event => {
                                if (event.key === "Enter") onRowClick(row);
                            } : undefined}
                        >
                            {columns.map(column => <td key={column.label} className={column.numeric ? "is-number" : undefined}>{column.render(row)}</td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

interface ChartCardProps {
    title: string;
    note?: string;
    /** Filtri in una sola riga, sopra il grafico. */
    filters?: ReactNode;
    table?: ReactNode;
    children: ReactNode;
    className?: string;
}

/** Ogni grafico ha la sua tabella: i numeri si possono sempre leggere anche senza distinguere i colori. */
export function ChartCard({title, note, filters, table, children, className}: ChartCardProps) {

    const [showTable, setShowTable] = useState(false);

    useEffect(() => {
        if (!table) setShowTable(false);
    }, [table]);

    return (
        <section className={`card${className ? ` ${className}` : ""}`} aria-label={title}>
            <header className="card__head">
                <div>
                    <h2>{title}</h2>
                    {note && <small>{note}</small>}
                </div>
                <div className="card__filters">
                    {filters}
                    {table && (
                        <button className="card__toggle" aria-pressed={showTable} onClick={() => setShowTable(value => !value)}>
                            {showTable ? "Grafico" : "Tabella"}
                        </button>
                    )}
                </div>
            </header>
            {showTable ? table : children}
        </section>
    );
}

interface RangeOption<T extends string> {
    value: T;
    label: string;
}

export function RangeFilter<T extends string>({options, value, onChange, label}: {options: RangeOption<T>[]; value: T; onChange: (value: T) => void; label: string}) {
    return (
        <div className="segmented segmented--small" role="group" aria-label={label}>
            {options.map(option => (
                <button key={option.value} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
            ))}
        </div>
    );
}
