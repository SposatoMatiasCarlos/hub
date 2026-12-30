import {useRef, useState, type ReactNode} from "react";
import {saveConnector, type AssetClass, type ConnectorName, type Holding} from "../../api/vault.ts";
import {shortDate, type DatePoint} from "../../components/charts/Charts.tsx";
import Dialog from "../../components/OS/Dialog.tsx";
import {ASSET_CLASSES, CURRENCIES, latestOf, money, parseAmount, sharesOf, todayIso, type Account, type Content} from "./finance.ts";

/** Le classi che ha senso scegliere a mano. */
const CONTENT_CHOICES = ASSET_CLASSES.filter(item => item.id !== "altro");

const GUIDES: Record<ConnectorName, {title: string; fields: {name: string; label: string}[]; steps: ReactNode[]}> = {
    ibkr: {
        title: "Collega Interactive Brokers",
        fields: [{name: "token", label: "Token del Flex Web Service"}, {name: "queryId", label: "Query ID"}],
        steps: [
            <>Accedi a Client Portal: <b>Performance &amp; Reports → Flex Queries</b>.</>,
            <>In <b>Flex Web Service</b> attivalo e genera il token (decidi tu la durata, da 6 ore a 1 anno).</>,
            <>Crea una <b>Activity Flex Query</b> in formato <b>XML</b> con la sezione <b>Net Asset Value (NAV) in Base</b> e annota il suo Query ID.</>,
            <>Se aggiungi anche la sezione <b>Open Positions</b>, la ripartizione distingue le azioni singole dagli ETF.</>,
        ],
    },
    etoro: {
        title: "Collega eToro",
        fields: [{name: "apiKey", label: "API key"}, {name: "userKey", label: "User key"}],
        steps: [
            <>Accedi a <a href="https://api-portal.etoro.com" target="_blank" rel="noopener noreferrer">api-portal.etoro.com</a>: <b>Settings → Trading → API Key Management</b>.</>,
            <>Crea una chiave. Se ti fa scegliere, dalle <b>solo i permessi di lettura</b>: all'hub basta leggere il valore del conto.</>,
            <>La User key si vede una volta sola: copiala subito.</>,
        ],
    },
};

interface ConnectDialogProps {
    name: ConnectorName;
    onClose: () => void;
    onSaved: () => void;
}

export function ConnectDialog({name, onClose, onSaved}: ConnectDialogProps) {

    const guide = GUIDES[name];
    const [values, setValues] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const complete = guide.fields.every(field => values[field.name]?.trim());

    return (
        <Dialog
            title={guide.title}
            onClose={onClose}
            actions={(
                <>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button
                        className="gel-button gel-button--primary"
                        disabled={!complete || saving}
                        onClick={() => {
                            setSaving(true);
                            saveConnector(name, values)
                                .then(onSaved)
                                .catch(err => {
                                    console.error(err);
                                    setError(err instanceof Error ? err.message : "Non salvato");
                                    setSaving(false);
                                });
                        }}
                    >
                        Salva
                    </button>
                </>
            )}
        >
            <ol>{guide.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
            {guide.fields.map(field => (
                <label key={field.name} className="field">
                    {field.label}
                    <input
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        value={values[field.name] ?? ""}
                        onChange={event => setValues(current => ({...current, [field.name]: event.target.value}))}
                    />
                </label>
            ))}
            <p className="dash__fine">Restano in chiaro nel file data/secrets.json su questo computer, escluso da git, e la pagina non le rilegge mai. L'hub le usa solo quando premi Sincronizza.</p>
            {error && <p className="form-error" role="alert">{error}</p>}
        </Dialog>
    );
}

/** Serve a correggere una valuta sbagliata: i numeri restano, non vengono convertiti. */
function CurrencyNote({currency}: {currency: string}) {
    return <p className="dash__fine">I saldi già inseriti restano con gli stessi numeri e passano a {currency}: non vengono convertiti.</p>;
}

type BalanceMode = "totale" | "posizioni";

interface PositionDraft {
    id: number;
    name: string;
    assetClass: AssetClass;
    value: string;
}

/** Come si riscriverebbe a mano un importo già salvato. */
const typed = (value: number) => value.toLocaleString("it-IT", {useGrouping: false, maximumFractionDigits: 2});

interface BalanceDialogProps {
    account: Account;
    /** Da quale delle due viste partire; senza, quella usata l'ultima volta per questo conto. */
    mode?: BalanceMode;
    onClose: () => void;
    onSave: (point: DatePoint, currency: string, positions: Holding[] | null) => void;
}

/** Il saldo del conto: un numero solo, oppure quello che c'è dentro, e la somma la fa l'hub. */
export function BalanceDialog({account, mode: initial, onClose, onSave}: BalanceDialogProps) {

    const last = latestOf(account);
    const known = account.holdings?.manual ? account.holdings.items : [];
    const classes = Object.keys(sharesOf(account).shares) as AssetClass[];
    // Un conto di sole crypto propone crypto: è la scelta giusta quasi sempre.
    const usual: AssetClass = classes.length === 1 && classes[0] !== "altro" ? classes[0] : "azioni";
    const nextId = useRef(known.length + 1);
    const [mode, setMode] = useState<BalanceMode>(initial ?? (known.length > 0 ? "posizioni" : "totale"));
    const [amount, setAmount] = useState("");
    const [rows, setRows] = useState<PositionDraft[]>(() => known.length > 0
        ? known.map((item, i) => ({id: i, name: item.name, assetClass: item.assetClass, value: typed(item.value)}))
        : [{id: 0, name: "", assetClass: usual, value: ""}]);
    const [date, setDate] = useState(todayIso());
    const [currency, setCurrency] = useState(account.currency);

    const filled = rows.filter(row => row.name.trim() || row.value.trim());
    const values = filled.map(row => parseAmount(row.value));
    const complete = filled.length > 0 && filled.every((row, i) => row.name.trim() && values[i] !== null);
    const sum = values.reduce<number>((total, value) => total + (value ?? 0), 0);
    const value = mode === "totale" ? parseAmount(amount) : complete ? Math.round(sum * 100) / 100 : null;
    const valid = value !== null && date.length === 10 && date <= todayIso();

    const change = (id: number, part: Partial<PositionDraft>) => setRows(list => list.map(row => row.id === id ? {...row, ...part} : row));
    const add = () => setRows(list => [...list, {id: nextId.current++, name: "", assetClass: usual, value: ""}]);

    const save = () => {
        if (!valid) return;
        onSave({date, value: value!}, currency, mode === "totale" ? null : filled.map((row, i) => ({name: row.name.trim(), assetClass: row.assetClass, value: values[i]!})));
    };

    return (
        <Dialog
            wide={mode === "posizioni"}
            title={`Aggiorna ${account.name}`}
            onClose={onClose}
            actions={(
                <>
                    {mode === "posizioni" && <span className="positions__sum">Totale <b>{money(sum, currency)}</b></span>}
                    <span className="dialog__spacer"/>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button className="gel-button gel-button--primary" disabled={!valid} onClick={save}>Salva</button>
                </>
            )}
        >
            <div className="segmented balance__mode" role="group" aria-label="Come aggiornare il conto">
                <button aria-pressed={mode === "totale"} onClick={() => setMode("totale")}>Solo il totale</button>
                <button aria-pressed={mode === "posizioni"} onClick={() => setMode("posizioni")}>Cosa c'è dentro</button>
            </div>
            <form onSubmit={event => {
                event.preventDefault();
                save();
            }}>
                {mode === "totale" ? (
                    <label className="field">
                        Saldo
                        <input autoFocus inputMode="decimal" placeholder={last ? typed(last.value) : "1.234,56"} value={amount} onChange={event => setAmount(event.target.value)}/>
                    </label>
                ) : (
                    <div className="positions__edit">
                        {rows.map((row, i) => (
                            <div key={row.id} className="positions__draft">
                                <input autoFocus={i === rows.length - 1 && !row.name} aria-label="Nome" placeholder="Nome, es. Bitcoin o VWCE" maxLength={60} value={row.name} onChange={event => change(row.id, {name: event.target.value})}/>
                                <select aria-label="Tipo" value={row.assetClass} onChange={event => change(row.id, {assetClass: event.target.value as AssetClass})}>
                                    {ASSET_CLASSES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                                </select>
                                <input aria-label="Valore" inputMode="decimal" placeholder="Valore" value={row.value} onChange={event => change(row.id, {value: event.target.value})}/>
                                <button type="button" className="dash__row-delete" aria-label={`Togli ${row.name || "la riga"}`} title="Togli" disabled={rows.length === 1} onClick={() => setRows(list => list.filter(item => item.id !== row.id))}>
                                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
                                </button>
                            </div>
                        ))}
                        <button type="button" className="gel-button" onClick={add}>Aggiungi una riga</button>
                    </div>
                )}
                <div className="field-row">
                    <label className="field">
                        Valuta
                        <select value={currency} onChange={event => setCurrency(event.target.value)}>
                            {CURRENCIES.map(item => <option key={item}>{item}</option>)}
                        </select>
                    </label>
                    <label className="field">
                        Data
                        <input type="date" max={todayIso()} value={date} onChange={event => setDate(event.target.value)}/>
                    </label>
                </div>
                {currency !== account.currency && account.snapshots.length > 0 && <CurrencyNote currency={currency}/>}
                {mode === "posizioni" && <p className="dash__fine">I prezzi non si aggiornano da soli: la prossima volta ritrovi queste righe e cambi solo i valori.</p>}
                <button hidden/>
            </form>
        </Dialog>
    );
}

interface AccountDialogProps {
    account: Account | null;
    onClose: () => void;
    onSave: (change: {name: string; site: string | null; currency: string; content: Content | undefined}) => void;
    onDelete?: () => void;
}

export function AccountDialog({account, onClose, onSave, onDelete}: AccountDialogProps) {

    const [name, setName] = useState(account?.name ?? "");
    const [site, setSite] = useState(account?.site ?? "");
    const [currency, setCurrency] = useState(account?.currency ?? "EUR");
    const [armed, setArmed] = useState(false);

    // Si parte da quanto indicato a mano, anche se intanto il broker ha dato le posizioni.
    const manual = account ? sharesOf({...account, holdings: undefined}) : null;
    const manualIds = manual && manual.source === "manuale" ? Object.keys(manual.shares) as AssetClass[] : [];
    const [kind, setKind] = useState<AssetClass | "misto" | "">(manualIds.length === 1 ? manualIds[0] : manualIds.length > 1 ? "misto" : "");
    const [mix, setMix] = useState<Record<string, string>>(() => Object.fromEntries(manualIds.map(id => [id, String(Math.round(manual!.shares[id] ?? 0))])));
    const mixTotal = CONTENT_CHOICES.reduce((sum, item) => sum + (parseAmount(mix[item.id] ?? "") ?? 0), 0);
    const mixValid = kind !== "misto" || (mixTotal > 0 && CONTENT_CHOICES.every(item => (parseAmount(mix[item.id] ?? "") ?? 0) >= 0));
    const positions = account?.holdings?.items.length ? account.holdings : null;

    const save = () => {
        if (!name.trim() || !mixValid) return;
        const address = site.trim();
        let content: Content | undefined;
        if (kind === "misto") {
            content = {};
            for (const item of CONTENT_CHOICES) {
                const share = parseAmount(mix[item.id] ?? "") ?? 0;
                if (share > 0) content[item.id] = share / mixTotal * 100;
            }
        } else if (kind !== "") {
            content = {[kind]: 100};
        } else {
            // Scelto apposta: non deve tornare il contenuto iniziale del conto.
            content = {};
        }
        onSave({name: name.trim(), site: address ? (/^https?:\/\//i.test(address) ? address : `https://${address}`) : null, currency, content});
    };

    return (
        <Dialog
            title={account ? `Modifica ${account.name}` : "Nuovo conto"}
            onClose={onClose}
            actions={(
                <>
                    {onDelete && (
                        <button
                            className={`gel-button ${armed ? "gel-button--danger" : "gel-button--quiet-danger"}`}
                            onClick={() => {
                                if (armed) onDelete();
                                else setArmed(true);
                            }}
                        >
                            {armed ? "Conferma: cancella anche i saldi" : "Elimina conto"}
                        </button>
                    )}
                    <span className="dialog__spacer"/>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button className="gel-button gel-button--primary" disabled={!name.trim() || !mixValid} onClick={save}>Salva</button>
                </>
            )}
        >
            <form onSubmit={event => {
                event.preventDefault();
                save();
            }}>
                <label className="field">
                    Nome
                    <input autoFocus maxLength={40} value={name} onChange={event => setName(event.target.value)}/>
                </label>
                <label className="field">
                    Sito (per il logo, facoltativo)
                    <input spellCheck={false} placeholder="es. isybank.com" value={site} onChange={event => setSite(event.target.value)}/>
                </label>
                <div className="field-row">
                    <label className="field">
                        Valuta
                        <select value={currency} onChange={event => setCurrency(event.target.value)}>
                            {CURRENCIES.map(item => <option key={item}>{item}</option>)}
                        </select>
                    </label>
                    <label className="field">
                        Cosa contiene
                        <select value={kind} onChange={event => setKind(event.target.value as AssetClass | "misto" | "")}>
                            <option value="">Da classificare</option>
                            {CONTENT_CHOICES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                            <option value="misto">Misto, in percentuale…</option>
                        </select>
                    </label>
                </div>
                {kind === "misto" && (
                    <div className="content-mix">
                        {CONTENT_CHOICES.map(item => (
                            <label key={item.id}>
                                <i style={{background: item.color}} aria-hidden="true"/>
                                <span>{item.label}</span>
                                <input
                                    inputMode="decimal"
                                    placeholder="0"
                                    aria-label={`Percentuale di ${item.label}`}
                                    value={mix[item.id] ?? ""}
                                    onChange={event => setMix(current => ({...current, [item.id]: event.target.value}))}
                                />
                                <em>%</em>
                            </label>
                        ))}
                        <p className="dash__fine">
                            Totale {mixTotal.toLocaleString("it-IT", {maximumFractionDigits: 1})}%
                            {mixTotal > 0 && Math.abs(mixTotal - 100) > 0.5 && ": le quote vengono riportate a 100 in proporzione."}
                        </p>
                    </div>
                )}
                {positions && <p className="dash__fine">Per la composizione valgono le posizioni {positions.manual ? "inserite" : "lette dal broker"} il {shortDate(positions.date, true)}.</p>}
                {account && currency !== account.currency && account.snapshots.length > 0 && <CurrencyNote currency={currency}/>}
                <button hidden/>
            </form>
        </Dialog>
    );
}
