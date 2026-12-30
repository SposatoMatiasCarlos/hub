import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {playSound} from "../../audio.ts";
import {ChartCard, ColumnChart, DataTable, LineChart, SegmentedBar, SERIES, shortDate, StackedColumns, StatTile, type DatePoint} from "../../components/charts/Charts.tsx";
import Dialog, {ConfirmDialog} from "../../components/OS/Dialog.tsx";
import {iconUrl} from "../../data/iconSet.ts";
import {LIBRETTO_URL, subscribeUnito, takeUnitoPage, unitoBookmarklet} from "../../data/unitoBridge.ts";
import {parseAmount, todayIso} from "./finance.ts";
import {averageNeeded, diffExams, gradeBuckets, gradeLabel, mergeExams, newCareer, newExam, normalizeStudy, parseStudyText, STATE_LABELS, STUDY_SEED, StudyImportError, summarize, type Career, type Exam, type ExamState, type StudyData, type StudyImport} from "./study.ts";
import {useAppData} from "./useAppData.ts";
import "./Dashboards.css";

const number2 = (value: number) => value.toLocaleString("it-IT", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const axisText = (value: number) => value.toLocaleString("it-IT", {maximumFractionDigits: 1});
const cfuText = (value: number) => `${value.toLocaleString("it-IT", {maximumFractionDigits: 1})} CFU`;

interface ExamDialogProps {
    exam: Exam | null;
    onClose: () => void;
    onSave: (change: Omit<Exam, "id">) => void;
    onDelete?: () => void;
}

function ExamDialog({exam, onClose, onSave, onDelete}: ExamDialogProps) {

    const [name, setName] = useState(exam?.name ?? "");
    const [cfu, setCfu] = useState(exam ? String(exam.cfu) : "");
    const [state, setState] = useState<ExamState>(exam?.state ?? "passed");
    const [grade, setGrade] = useState(exam?.grade !== null && exam?.grade !== undefined ? String(exam.grade) : "");
    const [honors, setHonors] = useState(exam?.honors ?? false);
    const [judgment, setJudgment] = useState(exam?.judgment !== null && exam?.judgment !== undefined);
    const [date, setDate] = useState(exam?.date ?? todayIso());
    const [year, setYear] = useState(exam?.year ? String(exam.year) : "");
    const [extra, setExtra] = useState(exam?.extra ?? false);

    const cfuValue = parseAmount(cfu);
    const gradeValue = Number(grade);
    const passed = state === "passed";
    const gradeOk = !passed || judgment || (Number.isInteger(gradeValue) && gradeValue >= 18 && gradeValue <= 30);
    const valid = name.trim() !== "" && cfuValue !== null && cfuValue > 0 && cfuValue <= 60 && gradeOk && (!passed || date.length === 10);

    const save = () => {
        if (!valid) return;
        onSave({
            code: exam?.code ?? "",
            name: name.trim(),
            cfu: cfuValue!,
            year: year ? Number(year) : null,
            state,
            grade: passed && !judgment ? gradeValue : null,
            honors: passed && !judgment && gradeValue === 30 && honors,
            judgment: passed && judgment ? exam?.judgment ?? "Idoneo" : null,
            date: passed ? date : null,
            extra,
        });
    };

    return (
        <Dialog
            title={exam ? "Modifica esame" : "Nuovo esame"}
            onClose={onClose}
            actions={(
                <>
                    {onDelete && <button className="gel-button gel-button--quiet-danger" onClick={onDelete}>Elimina</button>}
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
                    Esame
                    <input autoFocus value={name} onChange={event => setName(event.target.value)}/>
                </label>
                <div className="field-row">
                    <label className="field">
                        CFU
                        <input inputMode="decimal" value={cfu} onChange={event => setCfu(event.target.value)}/>
                    </label>
                    <label className="field">
                        Anno di corso
                        <select value={year} onChange={event => setYear(event.target.value)}>
                            <option value="">Non indicato</option>
                            {[1, 2, 3, 4, 5, 6].map(item => <option key={item} value={item}>{item}°</option>)}
                        </select>
                    </label>
                    <label className="field">
                        Stato
                        <select value={state} onChange={event => setState(event.target.value as ExamState)}>
                            {(Object.keys(STATE_LABELS) as ExamState[]).map(item => <option key={item} value={item}>{STATE_LABELS[item]}</option>)}
                        </select>
                    </label>
                </div>
                {passed && (
                    <>
                        <div className="field-row">
                            <label className="field">
                                Voto
                                <input inputMode="numeric" placeholder="18–30" disabled={judgment} value={grade} onChange={event => setGrade(event.target.value)}/>
                            </label>
                            <label className="field">
                                Data
                                <input type="date" max={todayIso()} value={date} onChange={event => setDate(event.target.value)}/>
                            </label>
                        </div>
                        <label className="study__check"><input type="checkbox" disabled={judgment || gradeValue !== 30} checked={honors} onChange={event => setHonors(event.target.checked)}/> Con lode</label>
                        <label className="study__check"><input type="checkbox" checked={judgment} onChange={event => setJudgment(event.target.checked)}/> Idoneità, senza voto</label>
                    </>
                )}
                <label className="study__check"><input type="checkbox" checked={extra} onChange={event => setExtra(event.target.checked)}/> In sovrannumero: non conta per la laurea</label>
                <button hidden/>
            </form>
        </Dialog>
    );
}

function CourseDialog({career, onClose, onSave, onDelete}: {career: Career | null; onClose: () => void; onSave: (course: string, total: number | null) => void; onDelete?: () => void}) {

    const [course, setCourse] = useState(career?.course ?? "");
    const [total, setTotal] = useState(career?.totalCfu ? String(career.totalCfu) : "");
    const [confirming, setConfirming] = useState(false);
    const totalValue = total.trim() ? parseAmount(total) : null;
    const valid = course.trim() !== "" && (total.trim() === "" || (totalValue !== null && totalValue > 0 && totalValue <= 600));
    const save = () => {
        if (valid) onSave(course.trim(), totalValue);
    };

    if (confirming && career) {
        return (
            <ConfirmDialog danger title={`Eliminare ${career.course}?`} confirm="Elimina corso" onConfirm={() => onDelete?.()} onClose={() => setConfirming(false)}>
                <p>Spariscono dall'hub i suoi {career.exams.length} esami. Sul sito di UniTo non cambia niente.</p>
            </ConfirmDialog>
        );
    }

    return (
        <Dialog
            title={career ? "Il corso" : "Nuovo corso"}
            onClose={onClose}
            actions={(
                <>
                    {career && onDelete && <button className="gel-button gel-button--quiet-danger" onClick={() => setConfirming(true)}>Elimina</button>}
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
                    Corso di laurea
                    <input autoFocus value={course} onChange={event => setCourse(event.target.value)}/>
                </label>
                <label className="field">
                    CFU necessari per laurearti
                    <input inputMode="numeric" placeholder="Di solito 180 per la triennale, 120 per la magistrale" value={total} onChange={event => setTotal(event.target.value)}/>
                </label>
                <button hidden/>
            </form>
        </Dialog>
    );
}

/** Il preferito va solo trascinato: React non accetta indirizzi javascript:, quindi si imposta a mano. */
function BookmarkButton() {

    const link = useRef<HTMLAnchorElement>(null);
    const [clicked, setClicked] = useState(false);

    useEffect(() => {
        link.current?.setAttribute("href", unitoBookmarklet(window.location.origin));
    }, []);

    return (
        <div className="study__bookmark">
            <a ref={link} className="gel-button gel-button--primary" draggable title="Trascinami nella barra dei preferiti" onClick={event => {
                event.preventDefault();
                setClicked(true);
            }}>Aggiorna da UniTo</a>
            <div>
                {clicked && <p className="form-error" role="alert">Qui non si clicca: tienilo premuto e trascinalo nella barra dei preferiti.</p>}
                <ol className="study__steps">
                    <li><b>Una volta sola:</b> trascina questo pulsante nella barra dei preferiti (Ctrl+Maiusc+B la mostra).</li>
                    <li><a href={LIBRETTO_URL} target="_blank" rel="noopener noreferrer">Apri il libretto di UniTo</a>, entra e scegli il corso.</li>
                    <li>Su quella pagina clicca il preferito: qui vedi solo le novità.</li>
                </ol>
            </div>
        </div>
    );
}

interface ImportTarget {
    careerId: string | null;
    newCourse: string;
    matricola: string | null;
}

interface ImportDialogProps {
    received: {result: StudyImport; matricola: string | null} | null;
    careers: Career[];
    selected: string | null;
    ready: boolean;
    onClose: () => void;
    onImport: (result: StudyImport, target: ImportTarget) => void;
}

/** A quale corso appartengono questi esami: dalla matricola, poi dagli esami in comune. Se non c'è niente in comune è un corso nuovo. */
function guessCareer(careers: Career[], selected: string | null, result: StudyImport, matricola: string | null): string | null {
    const byMatricola = matricola ? careers.find(career => career.matricola === matricola) : undefined;
    if (byMatricola) return byMatricola.id;
    const overlap = careers.find(career => diffExams(career.exams, result.exams).added.length < result.exams.length);
    if (overlap) return overlap.id;
    const empty = careers.find(career => career.id === selected && career.exams.length === 0);
    if (empty) return empty.id;
    return result.exams.length === 0 ? selected : null;
}

function ImportDialog({received, careers, selected, ready, onClose, onImport}: ImportDialogProps) {

    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [preview, setPreview] = useState<StudyImport | null>(received?.result ?? null);
    const [careerId, setCareerId] = useState<string | null>(received ? guessCareer(careers, selected, received.result, received.matricola) : null);
    const [newCourse, setNewCourse] = useState("");

    const read = () => {
        try {
            setError(null);
            const result = parseStudyText(text);
            setPreview(result);
            // Incollando a mano stai guardando un corso: si propone quello, e il menu è lì per cambiarlo.
            setCareerId(guessCareer(careers, selected, result, null) ?? selected);
        } catch (err) {
            setPreview(null);
            // Dal riquadro sbagliato può arrivare la password codificata: non resta a schermo.
            if (/^curl\b|Authorization:|Basic\s/i.test(text.trim())) setText("");
            setError(err instanceof StudyImportError ? err.message : "Non riesco a leggere questo testo.");
        }
    };

    const onlyStats = preview !== null && preview.exams.length === 0;
    const career = careers.find(item => item.id === careerId) ?? null;
    const existing = career?.exams ?? [];
    const diff = useMemo(() => preview ? diffExams(existing, preview.exams) : null, [preview, existing]);
    const news = diff ? [...diff.added, ...diff.changed] : [];
    const updating = existing.length > 0;
    const upToDate = preview !== null && !onlyStats && updating && news.length === 0;
    const canSave = ready && (careerId !== null || newCourse.trim() !== "");

    return (
        <Dialog
            wide
            title={preview ? "Controlla e salva" : "Importa dal libretto"}
            onClose={onClose}
            actions={(
                <>
                    {preview && !received && <button className="gel-button" onClick={() => setPreview(null)}>Indietro</button>}
                    <span className="dialog__spacer"/>
                    <button className="gel-button" onClick={onClose}>{upToDate ? "Chiudi" : "Annulla"}</button>
                    {!preview && <button className="gel-button gel-button--primary" disabled={!text.trim()} onClick={read}>Leggi</button>}
                    {preview && !upToDate && (
                        <button className="gel-button gel-button--primary" disabled={!canSave} onClick={() => onImport(preview, {careerId, newCourse: newCourse.trim(), matricola: received?.matricola ?? null})}>
                            {onlyStats ? "Salva" : updating ? `Aggiorna ${news.length} ${news.length === 1 ? "esame" : "esami"}` : `Importa ${preview.exams.length} esami`}
                        </button>
                    )}
                </>
            )}
        >
            {!preview ? (
                <>
                    <BookmarkButton/>
                    <p className="study__or">Oppure a mano:</p>
                    <ol className="study__steps">
                        <li>Entra in MyUniTo e apri il tuo libretto, oppure il PDF dell'autocertificazione esami.</li>
                        <li>Seleziona tutta la tabella e copiala.</li>
                        <li>Incollala qui sotto. Prima di salvare controlli quello che ho capito.</li>
                    </ol>
                    <label className="field">
                        Testo del libretto
                        <textarea
                            autoFocus
                            rows={6}
                            spellCheck={false}
                            placeholder="1  MFN0001 - Nome esame  9  2023/2024  28  12/06/2024"
                            value={text}
                            onChange={event => setText(event.target.value)}
                        />
                    </label>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <p className="dash__fine">Il testo resta su questo computer.</p>
                </>
            ) : (
                <>
                    <div className="field-row">
                        <label className="field">
                            Di quale corso sono?
                            <select value={careerId ?? ""} onChange={event => setCareerId(event.target.value || null)}>
                                {careers.map(item => <option key={item.id} value={item.id}>{item.course}</option>)}
                                <option value="">Nuovo corso…</option>
                            </select>
                        </label>
                        {careerId === null && (
                            <label className="field">
                                Nome del corso
                                <input autoFocus value={newCourse} onChange={event => setNewCourse(event.target.value)}/>
                            </label>
                        )}
                    </div>
                    {onlyStats ? (
                        <p>
                            {preview.totalCfu ? `CFU necessari: ${preview.totalCfu}. ` : ""}
                            {preview.official?.weighted ? `Media ponderata ufficiale: ${number2(preview.official.weighted)}. ` : ""}
                            {preview.official?.arithmetic ? `Media aritmetica ufficiale: ${number2(preview.official.arithmetic)}.` : ""}
                        </p>
                    ) : (
                        <>
                            <p className="study__summary">
                                {upToDate
                                    ? `Questo corso è già aggiornato: ${preview.exams.length} esami letti, nessuna novità.`
                                    : updating
                                        ? `${diff!.added.length === 1 ? "1 esame nuovo" : `${diff!.added.length} esami nuovi`}, ${diff!.changed.length === 1 ? "1 cambiato" : `${diff!.changed.length} cambiati`}.`
                                        : `${preview.exams.length} esami riconosciuti.`}
                                {preview.skipped > 0 ? ` ${preview.skipped} righe saltate perché non chiare.` : ""}
                                {!upToDate && " Se qualcosa non torna, lo correggi dopo cliccando sulla riga."}
                            </p>
                            {(preview.skippedRows?.length ?? 0) > 0 && (
                                <div className="dash__notice" role="alert">
                                    <b>Righe che non ho capito, quindi non importate:</b>
                                    <ul>{preview.skippedRows!.map(row => <li key={row}>{row}</li>)}</ul>
                                </div>
                            )}
                            <DataTable
                                maxHeight={320}
                                rowKey={row => row.id}
                                rows={updating && !upToDate ? news : preview.exams}
                                columns={[
                                    {label: "Esame", render: row => row.name},
                                    {label: "Anno", render: row => row.year ?? "—"},
                                    {label: "CFU", numeric: true, render: row => row.cfu},
                                    {label: "Voto", render: gradeLabel},
                                    {label: "Data", render: row => row.date ? shortDate(row.date, true) : "—"},
                                ]}
                            />
                        </>
                    )}
                </>
            )}
        </Dialog>
    );
}

interface StructurePage {
    path: string;
    skeleton: string;
    at: string;
}

interface StructureData {
    pages: StructurePage[];
}

const STRUCTURE_SEED: StructureData = {pages: []};

function StructureDialog({pages, justSaved, onClose, onClear}: {pages: StructurePage[]; justSaved: string | null; onClose: () => void; onClear: () => void}) {

    const [copied, setCopied] = useState(false);
    const report = useMemo(() => pages.map(page => `=== ${page.path}\n${page.skeleton}`).join("\n\n"), [pages]);

    const copy = () => {
        void navigator.clipboard.writeText(report).then(() => setCopied(true));
    };

    return (
        <Dialog
            wide
            title="Forma delle pagine di UniTo"
            onClose={onClose}
            actions={(
                <>
                    <button className="gel-button gel-button--quiet-danger" onClick={onClear}>Svuota</button>
                    <span className="dialog__spacer"/>
                    <button className="gel-button" onClick={copy}>{copied ? "Copiata" : "Copia"}</button>
                    <button className="gel-button gel-button--primary" onClick={onClose}>Chiudi</button>
                </>
            )}
        >
            {justSaved && <p className="study__summary">Ho registrato <b>{justSaved}</b>. In questa pagina non ci sono esami da importare.</p>}
            <p>Raccolgo solo la forma delle pagine, con nomi, numeri e date mascherati. Serve per aggiungere piano di studi, appelli e tasse. Apri ognuna di quelle pagine sul sito e clicca il pulsante.</p>
            <ul className="study__steps">
                {pages.map(page => <li key={page.path}>{page.path}</li>)}
            </ul>
            <label className="field">
                Controlla che non ci sia niente di tuo
                <textarea className="study__report" readOnly rows={12} spellCheck={false} value={report}/>
            </label>
        </Dialog>
    );
}

type Dialogs =
    | {kind: "exam"; exam: Exam | null}
    | {kind: "course"; career: Career | null}
    | {kind: "import"; received: {result: StudyImport; matricola: string | null} | null}
    | {kind: "structure"; justSaved: string | null};
type Filter = "all" | "passed" | "todo";
const OVERVIEW = "overview";

function CareerCard({career, color, onOpen}: {career: Career; color: string; onOpen: () => void}) {
    const summary = summarize(career.exams);
    // Senza i CFU del corso la barra misura il libretto, e lo dice.
    const total = career.totalCfu ?? summary.cfuPassed + summary.cfuPending;
    const count = (value: number) => value.toLocaleString("it-IT", {maximumFractionDigits: 1});
    return (
        <button className="card study__career" onClick={onOpen}>
            <h2>{career.course}</h2>
            <strong>{count(summary.cfuPassed)}<em className="study__of"> su {count(total)} CFU{career.totalCfu === null ? " in libretto" : ""}</em></strong>
            <span className="study__track"><i style={{width: `${total ? Math.min(summary.cfuPassed / total * 100, 100) : 0}%`, background: color}}/></span>
            <dl>
                <div><dt>Media ponderata</dt><dd>{summary.weighted !== null ? number2(summary.weighted) : "—"}</dd></div>
                <div><dt>Base di laurea</dt><dd>{summary.base110 !== null ? number2(summary.base110) : "—"}</dd></div>
                <div><dt>Esami dati</dt><dd>{summary.passedCount}</dd></div>
                <div><dt>Da dare</dt><dd>{summary.pendingCount}</dd></div>
            </dl>
            <small>{career.updatedAt ? `Libretto aggiornato il ${shortDate(career.updatedAt, true)}` : "Mai aggiornato dal sito"}</small>
        </button>
    );
}

const COURSE_COLORS = [SERIES[0], SERIES[1], SERIES[2], SERIES[3]];

/** Tutti i corsi insieme: a che punto sono, che anni hai avuto, che cosa hai dato per ultimo e che cosa manca. */
function Overview({careers, onOpen}: {careers: Career[]; onOpen: (id: string) => void}) {

    const all = useMemo(() => careers.flatMap(career => career.exams.filter(exam => !exam.extra).map(exam => ({exam, career}))), [careers]);
    const done = useMemo(() => all.filter(item => item.exam.state === "passed" && item.exam.date).sort((a, b) => b.exam.date!.localeCompare(a.exam.date!)), [all]);
    const todo = useMemo(() => all.filter(item => item.exam.state !== "passed").sort((a, b) => (a.exam.year ?? 9) - (b.exam.year ?? 9) || a.exam.name.localeCompare(b.exam.name, "it")), [all]);

    const years = useMemo(() => {
        if (done.length === 0) return [];
        const first = Number(done[done.length - 1].exam.date!.slice(0, 4));
        const last = Number(done[0].exam.date!.slice(0, 4));
        // Anche un anno senza esami è un'informazione: resta, vuoto.
        return Array.from({length: last - first + 1}, (_, i) => {
            const year = String(first + i);
            return {key: year, label: year, detail: year, parts: careers.map(career => ({
                key: career.id,
                value: done.filter(item => item.career.id === career.id && item.exam.date!.startsWith(year)).reduce((sum, item) => sum + item.exam.cfu, 0),
            }))};
        });
    }, [careers, done]);
    const series = careers.map((career, i) => ({key: career.id, label: career.course, color: COURSE_COLORS[i % COURSE_COLORS.length]})).filter(item => years.some(year => year.parts.some(part => part.key === item.key && part.value > 0)));

    return (
        <>
            <div className="study__overview">
                {careers.map((career, i) => <CareerCard key={career.id} career={career} color={COURSE_COLORS[i % COURSE_COLORS.length]} onOpen={() => onOpen(career.id)}/>)}
            </div>
            {done.length > 0 && (
                <div className="dash__columns dash__columns--even">
                    <ChartCard
                        title="CFU anno per anno"
                        note="Secondo la data in cui hai superato l'esame"
                        table={<DataTable rowKey={row => row.key} rows={[...years].reverse()} columns={[
                            {label: "Anno", render: row => row.label},
                            ...series.map(item => ({label: item.label, numeric: true, render: (row: typeof years[number]) => row.parts.find(part => part.key === item.key)?.value || "—"})),
                        ]}/>}
                    >
                        <StackedColumns rows={years.map(year => ({...year, parts: year.parts.filter(part => series.some(item => item.key === part.key))}))} series={series} format={cfuText} formatAxis={axisText} height={230} emptyText="Nessun esame"/>
                    </ChartCard>
                    <ChartCard title="Gli ultimi esami">
                        <DataTable maxHeight={290} rowKey={row => row.exam.id} rows={done.slice(0, 12)} onRowClick={row => onOpen(row.career.id)} columns={[
                            {label: "Data", render: row => shortDate(row.exam.date!, true)},
                            {label: "Esame", render: row => row.exam.name},
                            {label: "CFU", numeric: true, render: row => row.exam.cfu},
                            {label: "Voto", render: row => gradeLabel(row.exam)},
                        ]}/>
                    </ChartCard>
                </div>
            )}
            {todo.length > 0 && (
                <ChartCard title="Che cosa manca" note={`${todo.length === 1 ? "1 esame" : `${todo.length} esami`} in libretto, ${cfuText(todo.reduce((sum, item) => sum + item.exam.cfu, 0))}`}>
                    <DataTable maxHeight={420} rowKey={row => row.exam.id} rows={todo} onRowClick={row => onOpen(row.career.id)} columns={[
                        {label: "Esame", render: row => row.exam.name},
                        {label: "Corso", render: row => row.career.course},
                        {label: "Anno", render: row => row.exam.year ? `${row.exam.year}°` : "—"},
                        {label: "Stato", render: row => STATE_LABELS[row.exam.state]},
                        {label: "CFU", numeric: true, render: row => row.exam.cfu},
                    ]}/>
                </ChartCard>
            )}
        </>
    );
}

function CareerView({career, onEditCourse, onEditExam}: {career: Career; onEditCourse: () => void; onEditExam: (exam: Exam) => void}) {

    const [filter, setFilter] = useState<Filter>("all");
    const [target, setTarget] = useState("");
    const {exams} = career;

    const summary = useMemo(() => summarize(exams), [exams]);
    const dated = useMemo(() => exams
        .filter(exam => exam.state === "passed" && exam.date && !exam.extra)
        .sort((a, b) => a.date!.localeCompare(b.date!)), [exams]);

    const cfuTrend: DatePoint[] = useMemo(() => {
        const byDate = new Map<string, number>();
        let sum = 0;
        for (const exam of dated) {
            sum += exam.cfu;
            byDate.set(exam.date!, sum);
        }
        return [...byDate].map(([date, value]) => ({date, value}));
    }, [dated]);

    const gradeTrend: DatePoint[] = useMemo(() => {
        const byDate = new Map<string, number[]>();
        for (const exam of dated) {
            if (exam.grade !== null) byDate.set(exam.date!, [...(byDate.get(exam.date!) ?? []), exam.grade]);
        }
        return [...byDate].map(([date, grades]) => ({date, value: grades.reduce((sum, grade) => sum + grade, 0) / grades.length}));
    }, [dated]);

    const buckets = useMemo(() => gradeBuckets(exams.filter(exam => !exam.extra)), [exams]);

    const yearRows = useMemo(() => {
        const years = [...new Set(exams.filter(exam => exam.year !== null && !exam.extra).map(exam => exam.year!))].sort((a, b) => a - b);
        return years.map(year => {
            const list = exams.filter(exam => exam.year === year && !exam.extra);
            const passed = list.filter(exam => exam.state === "passed").reduce((sum, exam) => sum + exam.cfu, 0);
            const pending = list.filter(exam => exam.state !== "passed").reduce((sum, exam) => sum + exam.cfu, 0);
            return {key: String(year), label: `${year}° anno`, detail: `${year}° anno`, parts: [{key: "passed", value: passed}, {key: "pending", value: pending}]};
        });
    }, [exams]);

    const rows = useMemo(() => {
        const list = exams.filter(exam => filter === "all" || (filter === "passed" ? exam.state === "passed" : exam.state !== "passed"));
        return [...list].sort((a, b) => {
            if (a.state === "passed" && b.state !== "passed") return -1;
            if (a.state !== "passed" && b.state === "passed") return 1;
            return (b.date ?? "").localeCompare(a.date ?? "") || (a.year ?? 9) - (b.year ?? 9) || a.name.localeCompare(b.name, "it");
        });
    }, [exams, filter]);

    const total = career.totalCfu;
    const remaining = total !== null ? Math.max(total - summary.cfuPassed, 0) : null;
    const percent = total ? Math.min(summary.cfuPassed / total * 100, 100) : null;
    const targetValue = parseAmount(target);
    const validTarget = targetValue !== null && targetValue >= 18 && targetValue <= 30;
    const needed = validTarget && remaining !== null ? averageNeeded(summary, targetValue, remaining) : null;

    return (
        <>
            <button className="study__course" onClick={onEditCourse} title="Modifica corso e CFU necessari">
                {career.course}
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 11.5V13h1.5l6.8-6.8-1.5-1.5zM11 3.7l1.5 1.5 1-1a1 1 0 000-1.4l-.1-.1a1 1 0 00-1.4 0z" fill="currentColor"/></svg>
            </button>

            <div className="dash__columns">
                <section className="card study__hero" aria-label="CFU acquisiti">
                    <span>CFU acquisiti</span>
                    <strong>{summary.cfuPassed.toLocaleString("it-IT", {maximumFractionDigits: 1})}{total !== null && <em className="study__of"> su {total}</em>}</strong>
                    <small>
                        {percent !== null ? `${percent.toLocaleString("it-IT", {maximumFractionDigits: 0})}% del percorso · ne mancano ${remaining}` : "Indica i CFU necessari per vedere quanto manca"}
                    </small>
                    {total !== null && (
                        <div className="study__progress">
                            <SegmentedBar
                                format={cfuText}
                                data={[
                                    {key: "passed", label: "Superati", value: summary.cfuPassed, color: SERIES[0]},
                                    {key: "pending", label: "In libretto, da fare", value: Math.min(summary.cfuPending, remaining ?? 0), color: "#94bbec"},
                                    {key: "rest", label: "Non ancora in libretto", value: Math.max((remaining ?? 0) - summary.cfuPending, 0), color: "#dfe4ec"},
                                ].filter(item => item.value > 0)}
                            />
                        </div>
                    )}
                </section>
                <ChartCard title="Obiettivo" note="Che media ti serve negli esami che mancano">
                    <label className="field study__target">
                        Media ponderata che vorresti
                        <input inputMode="decimal" placeholder="Per esempio 27,5" value={target} onChange={event => setTarget(event.target.value)}/>
                    </label>
                    {target.trim() !== "" && !validTarget && <p className="dash__fine">Scrivi un numero tra 18 e 30.</p>}
                    {validTarget && remaining === null && <p className="dash__fine">Prima indica i CFU necessari per laurearti, cliccando sul nome del corso.</p>}
                    {validTarget && remaining === 0 && <p className="dash__fine">Non mancano CFU: la media è quella che vedi qui sotto.</p>}
                    {needed !== null && (
                        <p className="study__needed">
                            {needed > 30
                                ? <><b>Non raggiungibile</b>: servirebbe più di 30 di media.</>
                                : needed < 18
                                    ? <><b>Già al sicuro</b>: basta passare gli esami che mancano.</>
                                    : <>Ti serve <b>{number2(needed)}</b> di media nei {remaining} CFU che mancano.</>}
                        </p>
                    )}
                    {needed !== null && <p className="dash__fine">Il calcolo conta tutti i CFU mancanti come esami con voto: tirocinio e prova finale possono cambiare un po' il risultato.</p>}
                </ChartCard>
            </div>

            {career.official?.weighted && summary.weighted !== null && Math.abs(career.official.weighted - summary.weighted) > 0.02 && (
                <p className="dash__warning" role="status">La media ponderata di UniTo è {number2(career.official.weighted)}, qui risulta {number2(summary.weighted)}: può mancare un esame, o UniTo può pesare diversamente la lode. Clicca di nuovo il pulsante sul libretto di questo corso.</p>
            )}

            <div className="dash__stats">
                <StatTile label="Media ponderata" value={summary.weighted !== null ? number2(summary.weighted) : "—"} note={career.official?.weighted ? `UniTo: ${number2(career.official.weighted)}` : "Pesata sui CFU"}/>
                <StatTile label="Media aritmetica" value={summary.arithmetic !== null ? number2(summary.arithmetic) : "—"} note={career.official?.arithmetic ? `UniTo: ${number2(career.official.arithmetic)}` : `${summary.gradedCount} esami con voto`}/>
                <StatTile label="Base di laurea" value={summary.base110 !== null ? `${number2(summary.base110)} / 110` : "—"} note="Stima, senza punti aggiuntivi"/>
                <StatTile label="Esami superati" value={String(summary.passedCount)} note={summary.pendingCount > 0 ? `${summary.pendingCount} ancora in libretto` : undefined}/>
            </div>

            {(cfuTrend.length > 0 || gradeTrend.length > 0) && (
                <div className="dash__columns dash__columns--even">
                    {cfuTrend.length > 0 && (
                        <ChartCard
                            title="CFU nel tempo"
                            note="Le pause tra un esame e l'altro restano visibili"
                            table={<DataTable rowKey={row => row.id} rows={[...dated].reverse()} columns={[
                                {label: "Data", render: row => shortDate(row.date!, true)},
                                {label: "Esame", render: row => row.name},
                                {label: "CFU", numeric: true, render: row => row.cfu},
                            ]}/>}
                        >
                            <LineChart points={cfuTrend} label="CFU acquisiti" format={cfuText} formatAxis={axisText} fromZero dots stepped height={190}/>
                        </ChartCard>
                    )}
                    {gradeTrend.length > 0 && (
                        <ChartCard
                            title="Voti nel tempo"
                            note="Stesso giorno, media dei voti"
                            table={<DataTable rowKey={row => row.date} rows={[...gradeTrend].reverse()} columns={[
                                {label: "Data", render: row => shortDate(row.date, true)},
                                {label: "Voto", numeric: true, render: row => row.value.toLocaleString("it-IT", {maximumFractionDigits: 1})},
                            ]}/>}
                        >
                            <LineChart points={gradeTrend} label="Voto" format={value => value.toLocaleString("it-IT", {maximumFractionDigits: 1})} formatAxis={axisText} dots height={190}/>
                        </ChartCard>
                    )}
                </div>
            )}

            {exams.length > 0 && (
                <div className="dash__columns dash__columns--even">
                    <ChartCard
                        title="Come sono distribuiti i voti"
                        table={<DataTable rowKey={row => row.key} rows={buckets.filter(item => item.value > 0)} columns={[
                            {label: "Voto", render: row => row.detail},
                            {label: "Esami", numeric: true, render: row => row.value},
                        ]}/>}
                    >
                        <ColumnChart data={buckets} label="Esami" format={value => value === 1 ? "1 esame" : `${value} esami`} formatAxis={axisText} height={190} wholeNumbers labelGap={24}/>
                    </ChartCard>
                    {yearRows.length > 0 && (
                        <ChartCard
                            title="CFU per anno di corso"
                            table={<DataTable rowKey={row => row.key} rows={yearRows} columns={[
                                {label: "Anno", render: row => row.label},
                                {label: "Superati", numeric: true, render: row => row.parts[0].value},
                                {label: "Da fare", numeric: true, render: row => row.parts[1].value},
                            ]}/>}
                        >
                            <StackedColumns
                                rows={yearRows}
                                series={[{key: "passed", label: "Superati", color: SERIES[0]}, {key: "pending", label: "Da fare", color: "#94bbec"}]}
                                format={cfuText}
                                formatAxis={axisText}
                                height={190}
                            />
                        </ChartCard>
                    )}
                </div>
            )}

            <ChartCard title="Libretto" note="Clicca una riga per modificarla">
                <div className="segmented study__filter" role="group" aria-label="Filtra gli esami">
                    <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>Tutti</button>
                    <button aria-pressed={filter === "passed"} onClick={() => setFilter("passed")}>Superati</button>
                    <button aria-pressed={filter === "todo"} onClick={() => setFilter("todo")}>Da fare</button>
                </div>
                <DataTable
                    maxHeight={420}
                    rowKey={row => row.id}
                    rows={rows}
                    onRowClick={onEditExam}
                    columns={[
                        {label: "Esame", render: row => row.extra ? `${row.name} (sovrannumero)` : row.name},
                        {label: "Anno", render: row => row.year ? `${row.year}°` : "—"},
                        {label: "CFU", numeric: true, render: row => row.cfu.toLocaleString("it-IT", {maximumFractionDigits: 1})},
                        {label: "Stato", render: row => STATE_LABELS[row.state]},
                        {label: "Voto", render: gradeLabel},
                        {label: "Data", render: row => row.date ? shortDate(row.date, true) : "—"},
                    ]}
                />
            </ChartCard>
            <p className="dash__fine">Le medie sono calcolate qui sugli esami con voto, la lode conta 30. La base di laurea è la media ponderata su 110: il tuo dipartimento può applicare regole diverse.</p>
        </>
    );
}

/** La situazione universitaria: ogni corso con i suoi CFU, le sue medie e i suoi esami. */
function Studio() {

    const {data: raw, update: updateRaw, loaded, error} = useAppData<StudyData>("study", STUDY_SEED);
    const {data: structure, update: updateStructure} = useAppData<StructureData>("unito-structure", STRUCTURE_SEED);
    const data = useMemo(() => normalizeStudy(raw), [raw]);
    const update = useCallback((change: (current: StudyData) => StudyData) => updateRaw(current => change(normalizeStudy(current))), [updateRaw]);
    const [dialog, setDialog] = useState<Dialogs | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);

    const {careers} = data;
    // Con due corsi si parte dalla panoramica, con uno solo dritti al corso.
    const view = selected ?? (careers.length > 1 ? OVERVIEW : careers[0]?.id ?? OVERVIEW);
    const current = careers.find(career => career.id === view) ?? null;

    const changeCareer = useCallback((id: string, change: (career: Career) => Career) => {
        update(state => ({careers: state.careers.map(career => career.id === id ? change(career) : career)}));
    }, [update]);

    // Una pagina dal sito: la sua forma resta sempre, gli esami passano dall'anteprima.
    useEffect(() => {
        const receive = () => {
            const page = takeUnitoPage();
            if (!page) return;
            updateStructure(state => ({pages: [...state.pages.filter(item => item.path !== page.path), {path: page.path, skeleton: page.skeleton, at: todayIso()}]}));
            try {
                const result = parseStudyText(page.tables, true);
                const {weighted, arithmetic} = page.averages;
                const official = weighted !== null || arithmetic !== null ? {weighted, arithmetic, at: todayIso()} : null;
                setDialog({kind: "import", received: {result: {...result, official}, matricola: page.matricola}});
            } catch {
                setDialog({kind: "structure", justSaved: page.path});
            }
        };
        receive();
        return subscribeUnito(receive);
    }, [updateStructure]);

    const applyImport = (result: StudyImport, target: ImportTarget) => {
        playSound("confirm");
        const created = target.careerId ? null : newCareer(target.newCourse, target.matricola);
        const id = target.careerId ?? created!.id;
        update(state => ({
            careers: [...state.careers, ...(created ? [created] : [])].map(career => career.id !== id ? career : {
                ...career,
                exams: mergeExams(career.exams, result.exams),
                matricola: target.matricola ?? career.matricola,
                totalCfu: result.totalCfu ?? career.totalCfu,
                official: result.official ?? career.official,
                updatedAt: todayIso(),
            }),
        }));
        setSelected(id);
        const secondCourseMissing = careers.length + (created ? 1 : 0) < 2;
        setStatus(`${result.exams.length > 0 ? `${result.exams.length} esami letti.` : "CFU totali e medie ufficiali aggiornati."}${secondCourseMissing ? " Per l'altro corso: sul sito cambia carriera, apri il libretto e clicca di nuovo il pulsante." : ""}`);
        setDialog(null);
    };

    const actions = (
        <>
            <button className="gel-button gel-button--primary" onClick={() => setDialog({kind: "import", received: null})}>Importa dal libretto</button>
            {current && <button className="gel-button" onClick={() => setDialog({kind: "exam", exam: null})}>Aggiungi esame</button>}
            <button className="gel-button" onClick={() => setDialog({kind: "course", career: null})}>Nuovo corso</button>
        </>
    );

    const dialogs = (
        <>
            {dialog?.kind === "exam" && current && (
                <ExamDialog
                    exam={dialog.exam}
                    onClose={() => setDialog(null)}
                    onDelete={dialog.exam ? () => {
                        const id = dialog.exam!.id;
                        playSound("remove");
                        changeCareer(current.id, career => ({...career, exams: career.exams.filter(exam => exam.id !== id)}));
                        setDialog(null);
                    } : undefined}
                    onSave={change => {
                        const editing = dialog.exam;
                        playSound("confirm");
                        changeCareer(current.id, career => ({
                            ...career,
                            exams: editing ? career.exams.map(exam => exam.id === editing.id ? {...change, id: editing.id} : exam) : [...career.exams, newExam(change)],
                        }));
                        setDialog(null);
                    }}
                />
            )}
            {dialog?.kind === "course" && (
                <CourseDialog
                    career={dialog.career}
                    onClose={() => setDialog(null)}
                    onDelete={dialog.career ? () => {
                        const id = dialog.career!.id;
                        playSound("remove");
                        update(state => ({careers: state.careers.filter(career => career.id !== id)}));
                        setSelected(null);
                        setDialog(null);
                    } : undefined}
                    onSave={(course, totalCfu) => {
                        const editing = dialog.career;
                        playSound("confirm");
                        if (editing) {
                            changeCareer(editing.id, career => ({...career, course, totalCfu}));
                        } else {
                            const created = {...newCareer(course), totalCfu};
                            update(state => ({careers: [...state.careers, created]}));
                            setSelected(created.id);
                        }
                        setDialog(null);
                    }}
                />
            )}
            {dialog?.kind === "import" && (
                <ImportDialog
                    received={dialog.received}
                    careers={careers}
                    selected={current?.id ?? null}
                    ready={loaded}
                    onClose={() => setDialog(null)}
                    onImport={applyImport}
                />
            )}
            {dialog?.kind === "structure" && (
                <StructureDialog
                    pages={structure.pages}
                    justSaved={dialog.justSaved}
                    onClose={() => setDialog(null)}
                    onClear={() => {
                        updateStructure(() => STRUCTURE_SEED);
                        setDialog(null);
                    }}
                />
            )}
        </>
    );

    if (careers.length === 0) {
        return (
            <div className="dash">
                <div className="dash__welcome">
                    <img src={iconUrl("hub-studio")} alt="" draggable={false}/>
                    <h2>{loaded ? "Ancora nessun corso" : "Caricamento…"}</h2>
                    <BookmarkButton/>
                    <div className="dash__actions">{actions}</div>
                    {error && <p className="form-error" role="alert">{error}</p>}
                </div>
                {dialogs}
            </div>
        );
    }

    return (
        <div className="dash">
            <header className="dash__bar">
                {careers.length > 1 ? (
                    <div className="segmented" role="tablist" aria-label="Corsi">
                        <button role="tab" aria-selected={view === OVERVIEW} onClick={() => setSelected(OVERVIEW)}>Panoramica</button>
                        {careers.map(career => <button key={career.id} className="study__tab" role="tab" aria-selected={view === career.id} title={career.course} onClick={() => setSelected(career.id)}>{career.course}</button>)}
                    </div>
                ) : <span/>}
                <div className="dash__actions">{actions}</div>
            </header>
            {error && <p className="form-error" role="alert">{error}</p>}
            {status && <p className="dash__status" role="status">{status}</p>}
            {current
                ? <CareerView key={current.id} career={current} onEditCourse={() => setDialog({kind: "course", career: current})} onEditExam={exam => setDialog({kind: "exam", exam})}/>
                : <Overview careers={careers} onOpen={setSelected}/>}
            {structure.pages.length > 0 && (
                <button className="study__link" onClick={() => setDialog({kind: "structure", justSaved: null})}>Pagine di UniTo registrate per aggiungere altri dati: {structure.pages.length}</button>
            )}
            {dialogs}
        </div>
    );
}

export default Studio;
