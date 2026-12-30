import {useEffect, useMemo, useState} from "react";
import {read, utils, type WorkBook} from "xlsx";
import type {VaultNode} from "../../../model/model.ts";
import Fallback, {Loading, useFileBytes} from "./Fallback.tsx";

const MAX_ROWS = 2000;
const MAX_COLUMNS = 200;
const NUMERIC = /^-?[\d.,\s]+%?$/;

function SheetViewer({node}: {node: VaultNode}) {

    const {bytes, error} = useFileBytes(node);
    const [book, setBook] = useState<WorkBook | null>(null);
    const [failed, setFailed] = useState(false);
    const [active, setActive] = useState<string | null>(null);

    useEffect(() => {
        if (!bytes) return;
        // Un attimo di respiro: su un file grande la lettura blocca la pagina.
        const timer = window.setTimeout(() => {
            try {
                const parsed = read(bytes, {type: "array", cellDates: true, cellHTML: false, cellFormula: false, bookVBA: false});
                setBook(parsed);
                const hidden = parsed.Workbook?.Sheets ?? [];
                setActive(parsed.SheetNames.find((_, i) => !hidden[i]?.Hidden) ?? parsed.SheetNames[0] ?? null);
            } catch (err) {
                console.error(err);
                setFailed(true);
            }
        }, 30);
        return () => window.clearTimeout(timer);
    }, [bytes]);

    const table = useMemo(() => {
        const sheet = book && active ? book.Sheets[active] : null;
        if (!sheet) return null;
        const rows = utils.sheet_to_json<string[]>(sheet, {header: 1, raw: false, defval: "", blankrows: true, dateNF: "dd/mm/yyyy"});
        const columns = Math.min(rows.reduce((max, row) => Math.max(max, row.length), 0), MAX_COLUMNS);
        return {rows: rows.slice(0, MAX_ROWS), total: rows.length, columns};
    }, [book, active]);

    if (error) return <Fallback node={node} message={error}/>;
    if (failed) return <Fallback node={node} message="Non riesco a leggere questo foglio: potrebbe essere protetto da password."/>;
    if (!book || !table) return <Loading/>;

    const hidden = book.Workbook?.Sheets ?? [];
    const names = book.SheetNames.filter((_, i) => !hidden[i]?.Hidden);

    return (
        <div className="sheet">
            {table.total > MAX_ROWS && <p className="viewer__notice">Mostro le prime {MAX_ROWS.toLocaleString("it-IT")} righe su {table.total.toLocaleString("it-IT")}: per il resto apri il file con l'app del PC.</p>}
            <div className="sheet__scroll" tabIndex={0}>
                {table.columns === 0 ? <p className="viewer__notice">Questo foglio è vuoto.</p> : (
                    <table>
                        <thead>
                            <tr>
                                <th/>
                                {Array.from({length: table.columns}, (_, i) => <th key={i} scope="col">{utils.encode_col(i)}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {table.rows.map((row, r) => (
                                <tr key={r}>
                                    <th scope="row">{r + 1}</th>
                                    {Array.from({length: table.columns}, (_, c) => <td key={c} className={NUMERIC.test(row[c] ?? "") ? "is-number" : undefined}>{row[c]}</td>)}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {names.length > 1 && (
                <div className="sheet__tabs" role="tablist" aria-label="Fogli">
                    {names.map(name => (
                        <button key={name} role="tab" aria-selected={name === active} onClick={() => setActive(name)}>{name}</button>
                    ))}
                </div>
            )}
        </div>
    );
}

export default SheetViewer;
