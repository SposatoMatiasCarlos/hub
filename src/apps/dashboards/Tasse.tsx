import {useMemo, useState} from "react";
import {playSound} from "../../audio.ts";
import Dialog from "../../components/OS/Dialog.tsx";
import FileIcon from "../../components/OS/FileIcon.tsx";
import {useHub} from "../../HubContext.ts";
import {todayIso} from "./finance.ts";
import {allDeadlines, countdown, daysUntil, GUIDES, TAX_SEED, type Deadline, type TaxData} from "./taxes.ts";
import {useAppData} from "./useAppData.ts";
import "./Dashboards.css";

const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", {weekday: "long", day: "numeric", month: "long", year: "numeric"});
const dayOf = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", {day: "numeric"});
const weekdayOf = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", {weekday: "short"});
const monthOf = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", {month: "long", year: "numeric"});

type Urgency = "late" | "soon" | "week" | "done" | null;

/** Lo stato di una scadenza ha sempre icona ed etichetta: il colore da solo non basta. */
function StatusBadge({urgency}: {urgency: Urgency}) {
    switch (urgency) {
        case "late":
            return <span className="status status--critical"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2l6.5 11.5h-13zM8 6.5v3M8 11.5v.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>In ritardo</span>;
        case "soon":
            return <span className="status status--serious"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.7"/><path d="M8 4.8V8l2 1.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>Entro 7 giorni</span>;
        case "week":
            return <span className="status status--warning"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.7"/><path d="M8 4.8V8l2 1.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>Entro 30 giorni</span>;
        case "done":
            return <span className="status status--good"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"/></svg>Fatta</span>;
        default:
            return null;
    }
}

interface DeadlineDialogProps {
    deadline: Deadline | null;
    onClose: () => void;
    onSave: (change: Pick<Deadline, "date" | "title" | "detail">) => void;
    onDelete?: () => void;
}

function DeadlineDialog({deadline, onClose, onSave, onDelete}: DeadlineDialogProps) {

    const [date, setDate] = useState(deadline?.date ?? todayIso());
    const [title, setTitle] = useState(deadline?.title ?? "");
    const [detail, setDetail] = useState(deadline?.detail ?? "");
    const valid = title.trim() !== "" && date.length === 10;

    const save = () => {
        if (valid) onSave({date, title: title.trim(), detail: detail.trim()});
    };

    return (
        <Dialog
            title={deadline ? "Modifica scadenza" : "Nuova scadenza"}
            onClose={onClose}
            actions={(
                <>
                    {onDelete && <button className="gel-button gel-button--quiet-danger" onClick={onDelete}>Togli dall'elenco</button>}
                    <span className="dialog__spacer"/>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button className="gel-button gel-button--primary" disabled={!valid} onClick={save}>Salva</button>
                </>
            )}
        >
            <form onSubmit={event => {
                event.preventDefault();
                save();
            }}>
                <label className="field">
                    Titolo
                    <input autoFocus maxLength={90} placeholder="es. Rata rottamazione" value={title} onChange={event => setTitle(event.target.value)}/>
                </label>
                <label className="field">
                    Data
                    <input type="date" value={date} onChange={event => setDate(event.target.value)}/>
                </label>
                <label className="field">
                    Note (facoltative)
                    <input maxLength={200} value={detail} onChange={event => setDetail(event.target.value)}/>
                </label>
                <button hidden/>
            </form>
        </Dialog>
    );
}

function Tasse({onShowFiles}: {onShowFiles: () => void}) {

    const {nodes} = useHub();
    const {data, update, error} = useAppData<TaxData>("tax", TAX_SEED);
    const [showPast, setShowPast] = useState(false);
    const [editing, setEditing] = useState<Deadline | null | undefined>(undefined);
    const today = todayIso();

    const deadlines = useMemo(() => allDeadlines(data), [data]);
    const isDone = (item: Deadline) => data.done.includes(item.id);
    const pending = deadlines.filter(item => !isDone(item));
    const late = pending.filter(item => item.date < today);
    const next = pending.find(item => item.date >= today) ?? null;
    const visible = deadlines.filter(item => item.date >= today || !isDone(item) || showPast);
    const hiddenPast = deadlines.length - visible.length;

    const months = useMemo(() => {
        const groups = new Map<string, Deadline[]>();
        for (const item of visible) {
            const key = item.date.slice(0, 7);
            groups.set(key, [...(groups.get(key) ?? []), item]);
        }
        return [...groups.entries()];
        // visible cambia insieme a deadlines, today e showPast.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deadlines, showPast, today, data.done]);

    const urgencyOf = (item: Deadline): Urgency => {
        if (isDone(item)) return "done";
        const days = daysUntil(item.date, today);
        if (days < 0) return "late";
        if (days <= 7) return "soon";
        if (days <= 30) return "week";
        return null;
    };

    const toggleDone = (item: Deadline) => {
        playSound(isDone(item) ? "click" : "confirm");
        update(current => ({
            ...current,
            done: current.done.includes(item.id) ? current.done.filter(id => id !== item.id) : [...current.done, item.id],
        }));
    };

    const recentFiles = useMemo(() => {
        const byId = new Map(nodes.map(node => [node.id, node]));
        const trashed = (id: string | null): boolean => {
            const node = id ? byId.get(id) : undefined;
            return !!node && (!!node.trashedAt || trashed(node.parentId));
        };
        return nodes
            .filter(node => node.section === "Tasse" && node.kind !== "folder" && !node.trashedAt && !node.attachmentOf && !trashed(node.parentId))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .slice(0, 5);
    }, [nodes]);

    const heroDays = next ? daysUntil(next.date, today) : 0;

    return (
        <div className="dash">
            {error && <p className="form-error" role="alert">{error}</p>}

            <header className="dash__hero">
                {next ? (
                    <div>
                        <span>Prossima scadenza</span>
                        <strong>{countdown(heroDays)}</strong>
                        <small><b>{next.title}</b> · {longDate(next.date)}</small>
                        {late.length > 0 && <small className="dash__warning">{late.length === 1 ? "C'è 1 scadenza passata" : `Ci sono ${late.length} scadenze passate`} non ancora segnata come fatta.</small>}
                    </div>
                ) : (
                    <div>
                        <span>Prossima scadenza</span>
                        <strong>Nessuna</strong>
                        <small>{late.length > 0 ? `${late.length} passate da segnare come fatte.` : "Non ci sono scadenze aperte nell'elenco."}</small>
                    </div>
                )}
                <button className="gel-button" onClick={() => setEditing(null)}>Nuova scadenza</button>
            </header>

            <div className="dash__columns dash__columns--taxes">
                <section className="card" aria-label="Scadenze">
                    <header className="card__head">
                        <div>
                            <h2>Scadenze</h2>
                            <small>Valgono per le persone fisiche: togli quelle che non ti riguardano.</small>
                        </div>
                        {(hiddenPast > 0 || showPast) && (
                            <button className="card__toggle" aria-pressed={showPast} onClick={() => setShowPast(value => !value)}>
                                {showPast ? "Nascondi quelle fatte" : `Mostra le ${hiddenPast} fatte`}
                            </button>
                        )}
                    </header>
                    {months.map(([key, items]) => (
                        <div key={key} className="deadlines__month">
                            <h3>{monthOf(`${key}-15`)}</h3>
                            <ul>
                                {items.map(item => (
                                    <li key={item.id} className={isDone(item) ? "deadline deadline--done" : "deadline"}>
                                        <label className="deadline__check" title={isDone(item) ? "Segna come da fare" : "Segna come fatta"}>
                                            <input type="checkbox" checked={isDone(item)} aria-label={`Fatta: ${item.title}`} onChange={() => toggleDone(item)}/>
                                        </label>
                                        <div className="deadline__date">
                                            <strong>{dayOf(item.date)}</strong>
                                            <small>{weekdayOf(item.date)}</small>
                                        </div>
                                        <div className="deadline__text">
                                            <strong>{item.title}</strong>
                                            {item.detail && <p>{item.detail}</p>}
                                            <div className="deadline__meta">
                                                <StatusBadge urgency={urgencyOf(item)}/>
                                                {item.status === "official" && <span className="pill" title="Nel calendario dell'Agenzia delle Entrate">Ufficiale</span>}
                                                {item.status === "expected" && <span className="pill pill--soft" title="Atteso con le regole attuali: non è ancora nel calendario ufficiale">Da confermare</span>}
                                                {item.source && <a href={item.source} target="_blank" rel="noopener noreferrer">Fonte</a>}
                                                <button onClick={() => setEditing(item)}>Modifica</button>
                                            </div>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                    {months.length === 0 && <p className="dash__empty">Nessuna scadenza nell'elenco.</p>}
                </section>

                <div className="dash__stack">
                    <section className="card" aria-label="Moduli e guide">
                        <header className="card__head"><h2>Moduli e guide</h2></header>
                        <ul className="guides">
                            {GUIDES.map(guide => (
                                <li key={guide.url}>
                                    <a href={guide.url} target="_blank" rel="noopener noreferrer">
                                        <strong>{guide.title}</strong>
                                        <small>{guide.detail}</small>
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </section>

                    <section className="card" aria-label="Investimenti all'estero">
                        <header className="card__head"><h2>Conti all'estero</h2></header>
                        <p className="card__text">
                            Broker come eToro e Interactive Brokers non trattengono le imposte e possono non comparire nella precompilata. Dal 730/2026 gli investimenti esteri e l'IVAFE si indicano nel <b>quadro W</b>, senza allegare il quadro RW.
                        </p>
                        <p className="dash__fine">Regole riassunte da fonti pubbliche: per i tuoi casi concreti verifica con un CAF o un commercialista.</p>
                    </section>

                    <section className="card" aria-label="File delle tasse">
                        <header className="card__head">
                            <h2>Documenti recenti</h2>
                            <button className="card__toggle" onClick={onShowFiles}>Tutti i file</button>
                        </header>
                        {recentFiles.length === 0 ? <p className="card__text">Metti qui CU, F24 e ricevute: sono nella scheda File.</p> : (
                            <ul className="recent-files">
                                {recentFiles.map(node => (
                                    <li key={node.id}>
                                        <button onClick={onShowFiles} title={node.name}>
                                            <span><FileIcon node={node}/></span>
                                            {node.name}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </div>
            </div>

            {editing !== undefined && (
                <DeadlineDialog
                    deadline={editing}
                    onClose={() => setEditing(undefined)}
                    onSave={change => {
                        update(current => {
                            if (!editing) return {...current, custom: [...current.custom, {id: crypto.randomUUID(), status: "custom", ...change}]};
                            if (editing.status === "custom") return {...current, custom: current.custom.map(item => item.id === editing.id ? {...item, ...change} : item)};
                            return {...current, edits: {...current.edits, [editing.id]: change}};
                        });
                        setEditing(undefined);
                    }}
                    onDelete={editing ? () => {
                        update(current => editing.status === "custom"
                            ? {...current, custom: current.custom.filter(item => item.id !== editing.id), done: current.done.filter(id => id !== editing.id)}
                            : {...current, hidden: [...current.hidden, editing.id], done: current.done.filter(id => id !== editing.id)});
                        setEditing(undefined);
                    } : undefined}
                />
            )}
        </div>
    );
}

export default Tasse;
