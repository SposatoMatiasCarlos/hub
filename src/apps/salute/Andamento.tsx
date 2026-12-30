import {ChartCard, ConsistencyCalendar, DataTable, LineChart, shortDate, Sparkline, type DatePoint} from "../../components/charts/Charts.tsx";
import {daysBetween, formatClock, formatMinutes, highSeconds, type DayStats, type Workout} from "./health.ts";
import {ZONES} from "./heart.ts";
import {decimal, integer} from "./parts.tsx";
import {sportOf} from "./sports.ts";
import type {HealthView} from "./view.ts";

const average = (points: DatePoint[]) => points.reduce((sum, point) => sum + point.value, 0) / Math.max(points.length, 1);

const SESSION_METRICS: {title: string; pick: (workout: Workout) => number | undefined; format: (value: number) => string}[] = [
    {title: "Durata", pick: workout => workout.minutes, format: formatMinutes},
    {title: "Battito medio", pick: workout => workout.avgHr, format: value => `${integer(value)} bpm`},
    {title: "Battito massimo", pick: workout => workout.maxHr, format: value => `${integer(value)} bpm`},
    {title: "Tempo in zona alta", pick: workout => workout.zones && highSeconds(workout.zones) / 60, format: value => formatClock(value * 60)},
    {title: "Carico", pick: workout => workout.load, format: integer},
    {title: "Effetto aerobico, su 5", pick: workout => workout.effect, format: decimal},
    {title: "Effetto anaerobico, su 5", pick: workout => workout.anaerobicEffect, format: decimal},
    {title: "Recupero consigliato", pick: workout => workout.recoveryHours, format: value => `${integer(value)} h`},
];

const DAY_METRICS: {title: string; pick: (day: DayStats) => number | undefined; format: (value: number) => string}[] = [
    {title: "Battito a riposo", pick: day => day.restingHr, format: value => `${integer(value)} bpm`},
    {title: "Ore di sonno", pick: day => day.sleepMinutes && day.sleepMinutes / 60, format: value => `${decimal(value)} h`},
    {title: "VO₂ max", pick: day => day.vo2Max, format: decimal},
    {title: "Peso", pick: day => day.weight, format: value => `${decimal(value)} kg`},
    {title: "Ossigeno nel sangue", pick: day => day.spo2, format: value => `${integer(value)}%`},
    {title: "Stress", pick: day => day.stress, format: integer},
    {title: "Passi", pick: day => day.steps, format: integer},
    {title: "Minuti intensi", pick: day => day.intensityMinutes, format: value => `${integer(value)} min`},
    {title: "Calorie attive", pick: day => day.calories, format: value => `${integer(value)} kcal`},
    {title: "Vitalità", pick: day => day.vitality, format: integer},
];

const WEEKDAYS = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

/** In che giorni, e verso che ora, ti alleni davvero. */
function Weekdays({workouts}: {workouts: Workout[]}) {
    const counts = WEEKDAYS.map((_, i) => new Set(workouts.filter(workout => (new Date(`${workout.date}T12:00:00Z`).getUTCDay() + 6) % 7 === i).map(workout => workout.date)).size);
    const most = Math.max(...counts, 1);
    const hours = workouts.filter(workout => workout.source === "mi-fitness").map(workout => {
        const start = new Date(workout.start * 1000);
        return start.getHours() + start.getMinutes() / 60;
    }).sort((a, b) => a - b);
    return (
        <div>
            <h3>I giorni in cui ti alleni{hours.length > 2 ? `, di solito verso le ${Math.round(hours[Math.floor(hours.length / 2)])}` : ""}</h3>
            <ol className="weekdays">
                {WEEKDAYS.map((day, i) => <li key={day} className={counts[i] ? undefined : "is-empty"}><b>{counts[i]}</b><i style={{height: `${counts[i] / most * 100}px`}}/>{day}</li>)}
            </ol>
        </div>
    );
}

function Andamento({view}: {view: HealthView}) {

    const {consistency, workouts, days} = view;
    const sessions = SESSION_METRICS
        .map(metric => ({...metric, points: workouts.filter(workout => workout.minutes >= 5).flatMap(workout => {
            const value = metric.pick(workout);
            return value ? [{date: workout.date, value}] : [];
        })}))
        .filter(metric => metric.points.length > 1);
    const daily = DAY_METRICS
        .map(metric => ({...metric, points: days.flatMap(day => {
            const value = metric.pick(day);
            return value ? [{date: day.date, value}] : [];
        })}))
        .filter(metric => metric.points.length > 1);
    const daysWorn = days.filter(day => day.avgHr || day.steps).length;
    const allDays = daysBetween(view.first, view.last) + 1;
    const mixed = new Set(workouts.map(workout => sportOf(workout).key)).size > 1;

    return (
        <>
            <ChartCard
                title="Costanza"
                note={view.last < view.today ? `I dati si fermano al ${shortDate(view.last, true)}: dopo non si sa` : `${consistency.activeDays} giorni di allenamento su ${consistency.totalDays}`}
                table={<DataTable rowKey={row => row.date} rows={[...consistency.days].reverse()} columns={[
                    {label: "Giorno", render: row => shortDate(row.date, true)},
                    {label: "Allenamento", render: row => row.workouts.length ? row.workouts.map(item => sportOf(item).label).join(", ") : "Riposo"},
                    {label: "Tempo", numeric: true, render: row => row.minutes ? formatMinutes(row.minutes) : "—"},
                ]}/>}
            >
                <div className="habits">
                    <ConsistencyCalendar
                        days={consistency.days}
                        onSelect={view.open}
                        describe={day => day.workouts.length ? `${shortDate(day.date, true)}: ${day.workouts.map(item => sportOf(item).label).join(", ")}, ${formatMinutes(day.minutes)}` : `${shortDate(day.date, true)}: riposo`}
                    />
                    <Weekdays workouts={workouts}/>
                    <dl className="consistency__numbers">
                        <div><dt>Giorni a settimana</dt><dd>{decimal(consistency.perWeek)}</dd></div>
                        <div><dt>Settimane attive</dt><dd>{consistency.activeWeeks} su {consistency.totalWeeks}</dd></div>
                        <div><dt>Pausa più lunga</dt><dd>{consistency.longestGap === 1 ? "1 giorno" : `${consistency.longestGap} giorni`}</dd></div>
                        <div><dt>Ultimo allenamento</dt><dd>{view.last < view.today ? "—" : consistency.currentGap === 0 ? "Oggi" : consistency.currentGap === 1 ? "Ieri" : `${consistency.currentGap} giorni fa`}</dd></div>
                    </dl>
                </div>
            </ChartCard>

            <h2 className="salute__heading">Sessione per sessione{mixed && <small>Attività diverse insieme: scegline una in alto per un confronto pulito</small>}</h2>
            <div className="trends">
                {sessions.map(metric => (
                    <ChartCard key={metric.title} title={metric.title} note={`Media ${metric.format(average(metric.points))}`} table={<DataTable rowKey={row => `${row.date}-${row.value}`} rows={[...metric.points].reverse()} columns={[
                        {label: "Data", render: row => shortDate(row.date, true)},
                        {label: "Valore", numeric: true, render: row => metric.format(row.value)},
                    ]}/>}>
                        <LineChart points={metric.points} label={metric.title} color={ZONES[3].color} format={metric.format} formatAxis={value => value.toLocaleString("it-IT", {maximumFractionDigits: 1})} height={150} dots/>
                    </ChartCard>
                ))}
            </div>

            {daily.length > 0 && (
                <ChartCard
                    title="Le giornate"
                    note={`La band ha registrato ${daysWorn} giorni su ${allDays}: sono quasi solo quelli in cui ti alleni, quindi non dicono com'è una tua giornata qualunque`}
                    table={<DataTable rowKey={row => row.date} rows={[...days].reverse()} columns={[
                        {label: "Giorno", render: row => shortDate(row.date, true)},
                        ...daily.map(metric => ({label: metric.title, numeric: true, render: (row: DayStats) => {
                            const value = metric.pick(row);
                            return value ? metric.format(value) : "—";
                        }})),
                    ]}/>}
                >
                    <ul className="daily">
                        {daily.map(metric => (
                            <li key={metric.title}>
                                <span>{metric.title}</span>
                                <strong>{metric.format(metric.points[metric.points.length - 1].value)}</strong>
                                <Sparkline values={metric.points.map(point => point.value)} color={ZONES[3].color} width={130} height={34}/>
                                <small>media {metric.format(average(metric.points))}, {metric.points.length} giorni</small>
                            </li>
                        ))}
                    </ul>
                </ChartCard>
            )}
        </>
    );
}

export default Andamento;
