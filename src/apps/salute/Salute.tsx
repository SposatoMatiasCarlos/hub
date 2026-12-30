import {useCallback, useEffect, useMemo, useRef, useState, type MouseEvent} from "react";
import {disconnectXiaomi, getAppData, getXiaomiStatus, syncXiaomi} from "../../api/vault.ts";
import {playSound} from "../../audio.ts";
import {RangeFilter, shortDate} from "../../components/charts/Charts.tsx";
import ContextMenu, {type MenuEntry} from "../../components/OS/ContextMenu.tsx";
import {ConfirmDialog} from "../../components/OS/Dialog.tsx";
import {Loading} from "../../components/OS/viewers/Fallback.tsx";
import {iconUrl} from "../../data/iconSet.ts";
import {todayIso} from "../dashboards/finance.ts";
import {useAppData} from "../dashboards/useAppData.ts";
import Allenamenti from "./Allenamenti.tsx";
import Andamento from "./Andamento.tsx";
import {ConnectDialog, ExportGuide, WorkoutDialog} from "./dialogs.tsx";
import {bySport, consistencyOf, daysBefore, daysBetween, estimateHrMax, HEALTH_SEED, mergeHealth, PERIODS, type HealthData, type Period, type Workout} from "./health.ts";
import {analyzeIntervals, type HeartSeries, type HeartStore} from "./heart.ts";
import {filesFromDrop, fromCloud, ImportError, importMiFitness} from "./miFitness.ts";
import {integer} from "./parts.tsx";
import QuattroPerQuattro from "./QuattroPerQuattro.tsx";
import Riepilogo from "./Riepilogo.tsx";
import {sportOf} from "./sports.ts";
import type {HealthView} from "./view.ts";
import WorkoutDetail from "./WorkoutDetail.tsx";
import "../dashboards/Dashboards.css";
import "./Salute.css";

const SYNC_AFTER_SECONDS = 30 * 60;
const STATUS_MS = 7000;

const TABS = ["Riepilogo", "Allenamenti", "4×4", "Andamento"] as const;
type Tab = typeof TABS[number];

const plural = (count: number, one: string, many: string) => count === 1 ? `1 ${one}` : `${integer(count)} ${many}`;

function Salute() {

    const {data, update, loaded, error} = useAppData<HealthData>("health", HEALTH_SEED);
    const [tab, setTab] = useState<Tab>("Riepilogo");
    const [period, setPeriod] = useState<Period>("90");
    const [sport, setSport] = useState<string | null>(null);
    const [dialog, setDialog] = useState<"guide" | "workout" | "connect" | "disconnect" | null>(null);
    const [menu, setMenu] = useState<{x: number; y: number} | null>(null);
    const [status, setStatus] = useState<{text: string; error?: boolean} | null>(null);
    const [busy, setBusy] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [dropping, setDropping] = useState(false);
    const [connected, setConnected] = useState(false);
    const [heart, setHeart] = useState<HeartStore | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const syncStarted = useRef(false);
    const today = todayIso();

    const loadHeart = useCallback(() => {
        getAppData<HeartStore>("health-hr").then(store => setHeart(store ?? {})).catch(err => {
            console.error(err);
            setHeart(current => current ?? {});
        });
    }, []);

    const sync = useCallback((since: number | null) => {
        setSyncing(true);
        syncXiaomi(since)
            .then(cloud => {
                const result = fromCloud(cloud);
                update(current => {
                    const known = new Set(current.workouts.map(workout => workout.start));
                    const added = result.workouts.filter(workout => !known.has(workout.start)).length;
                    const pending = cloud.curves.pending > 0 ? ` Altre ${cloud.curves.pending} curve arrivano alle prossime aperture.` : "";
                    setStatus({text: `${added === 0 ? "Nessun allenamento nuovo" : plural(added, "allenamento nuovo", "allenamenti nuovi")} da Xiaomi.${pending}`});
                    return {...mergeHealth(current, result), lastSync: Math.floor(Date.now() / 1000)};
                });
                loadHeart();
            })
            .catch(err => {
                console.error(err);
                setStatus({text: err instanceof Error ? err.message : "Sincronizzazione non riuscita.", error: true});
            })
            .finally(() => setSyncing(false));
    }, [update, loadHeart]);

    useEffect(() => {
        loadHeart();
        getXiaomiStatus().then(value => setConnected(value.connected)).catch(err => console.error(err));
    }, [loadHeart]);

    // Appena aperta, se è collegata e non legge da un po', si aggiorna da sola.
    useEffect(() => {
        if (!loaded || !connected || syncStarted.current) return;
        syncStarted.current = true;
        const last = data.lastSync ?? null;
        if (last === null || Date.now() / 1000 - last > SYNC_AFTER_SECONDS) sync(last);
    }, [loaded, connected, data.lastSync, sync]);

    // Le buone notizie passano da sole, gli errori restano finché non li leggi.
    useEffect(() => {
        if (!status || status.error || busy) return;
        const timer = window.setTimeout(() => setStatus(null), STATUS_MS);
        return () => window.clearTimeout(timer);
    }, [status, busy]);

    useEffect(() => {
        scroller.current?.scrollTo({top: 0});
    }, [tab]);

    const {value: hrMax, source: hrSource} = estimateHrMax(data);
    const seriesOf = useCallback((workout: Workout): HeartSeries | null => {
        const entry = heart?.[workout.id] ?? heart?.[`mi-${workout.start}`];
        return entry && "bpm" in entry && entry.bpm.length > 0 ? entry : null;
    }, [heart]);
    const analysisOf = useCallback((workout: Workout) => {
        const series = seriesOf(workout);
        return series && analyzeIntervals(series, hrMax);
    }, [seriesOf, hrMax]);

    // Prima del primo dato e dopo l'ultimo non si sa niente: quei giorni non si contano come riposo.
    const [earliest, covered] = useMemo(() => {
        const dates = [...data.workouts, ...data.days].map(item => item.date).sort();
        const synced = data.lastSync ? new Date(data.lastSync * 1000).toLocaleDateString("sv") : "";
        const latest = dates.length && dates[dates.length - 1] > synced ? dates[dates.length - 1] : synced;
        return [dates[0] ?? today, latest && latest < today ? latest : today];
    }, [data, today]);

    const span = period === "all" ? daysBetween(earliest, today) + 1 : Number(period);
    const from = daysBefore(today, span);
    const inPeriod = useMemo(() => data.workouts.filter(item => item.date > from && item.date <= today), [data.workouts, from, today]);
    const sports = useMemo(() => bySport(inPeriod), [inPeriod]);

    const view = useMemo<HealthView>(() => {
        const start = daysBefore(from, -1);
        const first = start > earliest ? start : earliest;
        const workouts = sport && tab !== "4×4" ? inPeriod.filter(item => sportOf(item).key === sport) : inPeriod;
        return {
            data,
            workouts,
            days: data.days.filter(item => item.date >= first && item.date <= today),
            hrMax,
            today,
            first,
            last: covered,
            span: daysBetween(first, covered) + 1,
            consistency: consistencyOf(workouts, first, covered),
            seriesOf,
            analysisOf,
            open: setOpenId,
        };
    }, [data, inPeriod, sport, tab, from, earliest, covered, hrMax, today, seriesOf, analysisOf]);

    const openWorkout = openId ? data.workouts.find(item => item.id === openId) ?? null : null;

    const runImport = async (files: File[]) => {
        if (files.length === 0 || busy) return;
        setBusy(true);
        setStatus({text: "Lettura in corso…"});
        try {
            const result = await importMiFitness(files, text => setStatus({text}));
            update(current => mergeHealth(current, result));
            playSound("confirm");
            const ignored = result.skipped === 0 ? "" : ` ${plural(result.skipped, "riga non riconosciuta è stata saltata", "righe non riconosciute sono state saltate")}.`;
            if (result.workouts.length === 0 && result.days.length === 0) {
                setStatus({text: `Ho letto ${integer(result.rows)} righe ma nessun allenamento o dato giornaliero riconoscibile: Xiaomi potrebbe aver cambiato formato.`, error: true});
            } else {
                setStatus({text: `Importati ${plural(result.workouts.length, "allenamento", "allenamenti")} e ${plural(result.days.length, "giorno", "giorni")} di dati.${ignored}`});
            }
        } catch (err) {
            console.error(err);
            setStatus({text: err instanceof ImportError && err.message ? err.message : "Non riesco a leggere questi file.", error: true});
        }
        setBusy(false);
    };

    const entries: MenuEntry[] = [
        {label: "Aggiungi un allenamento a mano", onSelect: () => setDialog("workout")},
        {label: "Importa i file di Mi Fitness", disabled: busy, onSelect: () => input.current?.click()},
        {label: "Come si ottiene l'export", onSelect: () => setDialog("guide")},
        ...(connected ? ["separator" as const, {label: "Scollega l'account Xiaomi", danger: true, onSelect: () => setDialog("disconnect")}] : []),
    ];
    const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        setMenu({x: box.right - 260, y: box.bottom + 6});
    };

    const isEmpty = data.workouts.length === 0 && data.days.length === 0;
    const syncButton = connected
        ? (
            <button className="gel-button" disabled={syncing} onClick={() => sync(data.lastSync ?? null)} title={data.lastSync ? `Ultimo aggiornamento: ${new Date(data.lastSync * 1000).toLocaleString("it-IT", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"})}` : undefined}>
                <svg className={`glyph${syncing ? " is-spinning" : ""}`} viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.750M13.3 2.2v2.9h-2.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
                {syncing ? "Leggo da Xiaomi…" : "Aggiorna"}
            </button>
        )
        : <button className="gel-button gel-button--primary" onClick={() => setDialog("connect")}>Collega Xiaomi</button>;

    const content = (() => {
        switch (tab) {
            case "Riepilogo": return <Riepilogo view={view} onSport={key => {
                setSport(key);
                setTab("Allenamenti");
            }}/>;
            case "Allenamenti": return <Allenamenti view={view}/>;
            case "4×4": return <QuattroPerQuattro view={view} hrSetting={{value: hrMax, source: hrSource, onChange: value => update(current => ({...current, hrMax: value ?? undefined}))}}/>;
            case "Andamento": return <Andamento view={view}/>;
        }
    })();

    return (
        <div
            ref={scroller}
            className={`dash salute${dropping ? " dash--drop" : ""}`}
            onDragOver={event => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                setDropping(true);
            }}
            onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropping(false);
            }}
            onDrop={event => {
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setDropping(false);
                void filesFromDrop(event.dataTransfer.items, event.dataTransfer.files).then(runImport);
            }}
        >
            <input
                ref={input}
                type="file"
                multiple
                hidden
                accept=".csv,.zip"
                onChange={event => {
                    void runImport([...(event.target.files ?? [])]);
                    event.target.value = "";
                }}
            />
            {error && <p className="form-error" role="alert">{error}</p>}

            {!error && (!loaded || heart === null) ? <Loading/> : isEmpty ? (
                <div className="dash__welcome">
                    <img src={iconUrl("hub-bracciale")} alt="" draggable={false}/>
                    <h2>Nessun allenamento, per ora</h2>
                    <p>Collega l'account Xiaomi con un QR: da lì in poi allenamenti, zone cardiache e curve arrivano da soli ogni volta che apri questa pagina.</p>
                    <div className="dash__actions">
                        {syncButton}
                        <button className="gel-button" onClick={() => setDialog("workout")}>Aggiungi a mano</button>
                        <button className="gel-button" disabled={busy} onClick={() => input.current?.click()}>Importa file</button>
                        <button className="gel-button" onClick={() => setDialog("guide")}>Come si fa</button>
                    </div>
                    {status && <p className={status.error ? "form-error" : "dash__status"} role="status">{status.text}</p>}
                </div>
            ) : (
                <>
                    <header className="salute__bar">
                        <div className="segmented" role="tablist" aria-label="Viste">
                            {TABS.map(item => <button key={item} role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>{item}</button>)}
                        </div>
                        <RangeFilter label="Periodo" options={PERIODS} value={period} onChange={setPeriod}/>
                        <span className="salute__status" role="status">{status ? <span className={status.error ? "form-error" : undefined}>{status.text}</span> : covered < today ? `Dati fino al ${shortDate(covered)}` : null}</span>
                        {syncButton}
                        <button className="gel-button salute__more" aria-label="Altre azioni" aria-haspopup="menu" onClick={openMenu}>
                            <svg className="glyph" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="13" cy="8" r="1.4" fill="currentColor"/></svg>
                        </button>
                    </header>
                    {tab !== "4×4" && (sports.length > 1 || sport) && (
                        <div className="chips" role="group" aria-label="Attività">
                            <button aria-pressed={sport === null} onClick={() => setSport(null)}>Tutte <b>{inPeriod.length}</b></button>
                            {sports.map(item => (
                                <button key={item.key} aria-pressed={sport === item.key} onClick={() => setSport(sport === item.key ? null : item.key)}>
                                    <img src={iconUrl(item.icon)} alt="" draggable={false}/>{item.label} <b>{item.workouts.length}</b>
                                </button>
                            ))}
                        </div>
                    )}
                    {content}
                </>
            )}

            {menu && <ContextMenu {...menu} entries={entries} onClose={() => setMenu(null)}/>}
            {openWorkout && (
                <WorkoutDetail
                    key={openWorkout.id}
                    view={view}
                    workout={openWorkout}
                    connected={connected}
                    onClose={() => setOpenId(null)}
                    onRename={(activity, note) => update(current => ({
                        ...current,
                        workouts: current.workouts.map(item => {
                            if (item.id !== openWorkout.id) return item;
                            const {activity: _, note: __, ...rest} = item;
                            // Il nome della band non si salva come scelta tua: così resta sempre quello originale.
                            const own = activity && activity !== sportOf(rest).label ? {activity} : {};
                            return {...rest, ...own, ...(note ? {note} : {})};
                        }),
                    }))}
                    onDelete={openWorkout.source === "manuale" ? () => {
                        update(current => ({...current, workouts: current.workouts.filter(item => item.id !== openWorkout.id)}));
                        setOpenId(null);
                    } : undefined}
                />
            )}
            {dialog === "guide" && <ExportGuide onClose={() => setDialog(null)}/>}
            {dialog === "disconnect" && (
                <ConfirmDialog
                    title="Scollegare Xiaomi?"
                    confirm="Scollega"
                    danger
                    onClose={() => setDialog(null)}
                    onConfirm={() => {
                        disconnectXiaomi().then(() => setConnected(false)).catch(err => {
                            console.error(err);
                            setStatus({text: "Non riesco a scollegare l'account: riprova.", error: true});
                        });
                    }}
                >
                    <p>Gli allenamenti già scaricati restano. Per riceverne di nuovi dovrai rifare l'accesso con il QR.</p>
                </ConfirmDialog>
            )}
            {dialog === "connect" && (
                <ConnectDialog
                    onClose={() => setDialog(null)}
                    onConnected={() => {
                        setDialog(null);
                        setConnected(true);
                        playSound("confirm");
                        syncStarted.current = true;
                        sync(null);
                    }}
                />
            )}
            {dialog === "workout" && (
                <WorkoutDialog
                    onClose={() => setDialog(null)}
                    onSave={workout => {
                        playSound("confirm");
                        update(current => ({...current, workouts: [...current.workouts, workout].sort((a, b) => a.start - b.start)}));
                        setDialog(null);
                    }}
                />
            )}
        </div>
    );
}

export default Salute;
