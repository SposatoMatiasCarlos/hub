import {useEffect, useMemo, useState, type CSSProperties} from "react";
import {getConnectors, getFxRates, removeConnector, siteIconUrl, syncConnector, type ConnectorName, type FxRates} from "../../api/vault.ts";
import {playSound} from "../../audio.ts";
import {ChartCard, DataTable, Donut, LineChart, RangeFilter, SERIES, shortDate} from "../../components/charts/Charts.tsx";
import Glyph from "../../components/OS/Glyph.tsx";
import {allocationByClass, assetClass, daysSince, FINANCE_SEED, inRange, latestOf, mergeSnapshots, money, moneyAxis, positionsOf, RANGES, sharesOf, todayIso, toEur, totalSeries, type Account, type FinanceData, type PositionRow, type Range} from "./finance.ts";
import {AccountDialog, BalanceDialog, ConnectDialog} from "./FinanzaDialogs.tsx";
import {useAppData} from "./useAppData.ts";
import "./Dashboards.css";
import "./Finanza.css";

/** Al posto di un importo quando le cifre sono nascoste. */
const HIDDEN = "••••••";
/** Dopo un mese un saldo scritto a mano non racconta più il presente. */
const STALE_DAYS = 30;

type Split = "asset" | "conto";

const SPLITS: {value: Split; label: string}[] = [
    {value: "asset", label: "Per tipo"},
    {value: "conto", label: "Per conto"},
];

function AccountLogo({account, small}: {account: Account; small?: boolean}) {

    const [missing, setMissing] = useState(false);

    return (
        <span className={`account__logo${small ? " account__logo--small" : ""}`} aria-hidden="true">
            {account.site && !missing
                ? <img src={siteIconUrl(account.site)} alt="" draggable={false} onError={() => setMissing(true)}/>
                : <b>{account.name.charAt(0).toUpperCase()}</b>}
        </span>
    );
}

const percent = (value: number, digits = 1) => `${value.toLocaleString("it-IT", {maximumFractionDigits: digits})}%`;

function ago(days: number): string {
    if (days <= 0) return "di oggi";
    if (days === 1) return "di ieri";
    return `di ${days} giorni fa`;
}

type Dialogs =
    | {kind: "balance"; account: Account; positions?: boolean}
    | {kind: "connect"; name: ConnectorName}
    | {kind: "account"; account: Account | null};

/** Il portafoglio: quanto hai, come si è mosso, di cosa è fatto e dove sta. */
function Finanza() {

    const {data, update, loaded, error} = useAppData<FinanceData>("finance", FINANCE_SEED);
    const hideTotal = data.hideTotal === true;
    const [rates, setRates] = useState<FxRates | null>(null);
    const [connectors, setConnectors] = useState<Record<ConnectorName, boolean>>({ibkr: false, etoro: false});
    const [range, setRange] = useState<Range>("6m");
    const [split, setSplit] = useState<Split>("asset");
    const [dialog, setDialog] = useState<Dialogs | null>(null);
    const [syncing, setSyncing] = useState<string | null>(null);
    const [messages, setMessages] = useState<Record<string, string>>({});

    useEffect(() => {
        let valid = true;
        getFxRates().then(value => { if (valid) setRates(value); }).catch(err => console.error(err));
        getConnectors().then(value => { if (valid) setConnectors(value); }).catch(err => console.error(err));
        return () => { valid = false; };
    }, []);

    const accounts = data.accounts;
    const series = useMemo(() => totalSeries(accounts, rates), [accounts, rates]);
    const shown = useMemo(() => inRange(series, range), [series, range]);
    const positions = useMemo(() => positionsOf(accounts, rates), [accounts, rates]);
    const colorOf = (id: string) => SERIES[accounts.findIndex(account => account.id === id) % SERIES.length];

    const current = accounts.flatMap(account => {
        const last = latestOf(account);
        const value = last ? toEur(last.value, account.currency, rates) : null;
        return value === null ? [] : [{account, value}];
    });
    const total = current.reduce((sum, item) => sum + item.value, 0);
    const unconverted = accounts.filter(account => latestOf(account) && toEur(1, account.currency, rates) === null);
    const hasBalance = accounts.some(account => latestOf(account));
    const hasNegative = current.some(item => item.value < 0);
    /** Con le cifre nascoste non resta nessun importo sullo schermo: né nelle schede né nelle tabelle. */
    const amount = (value: number, currency?: string) => hideTotal ? HIDDEN : money(value, currency);

    const byClass = allocationByClass(current);
    const inDebt = byClass.filter(item => item.value < 0);
    const slices = split === "asset"
        ? byClass.filter(item => item.value > 0).map(item => ({key: item.id, label: item.label, value: item.value, color: item.color}))
        : current.filter(item => item.value > 0).map(item => ({key: item.account.id, label: item.account.name, value: item.value, color: colorOf(item.account.id)}));

    /** Se il patrimonio si è mosso di molto l'asse parte da zero: tagliato, farebbe sembrare enorme ogni passo. */
    const farApart = Math.min(...shown.map(point => point.value)) < Math.max(...shown.map(point => point.value)) * 0.6;
    const change = shown.length > 1 ? shown[shown.length - 1].value - shown[0].value : null;
    const changePercent = change !== null && shown[0].value !== 0 ? change / Math.abs(shown[0].value) * 100 : null;
    const largest = positions[0];
    const detailed = positions.filter(item => !item.whole);

    const history = accounts
        .flatMap(account => account.snapshots.map(point => ({...point, account})))
        .sort((a, b) => b.date.localeCompare(a.date) || a.account.name.localeCompare(b.account.name))
        .slice(0, 200);

    const updateAccount = (id: string, edit: (account: Account) => Account) => {
        update(state => ({...state, accounts: state.accounts.map(account => account.id === id ? edit(account) : account)}));
    };

    const sync = (account: Account) => {
        const name = account.connector;
        if (!name) return;
        setSyncing(account.id);
        setMessages(state => ({...state, [account.id]: ""}));
        syncConnector(name)
            .then(result => {
                playSound("confirm");
                updateAccount(account.id, item => ({
                    ...item,
                    currency: result.currency,
                    snapshots: mergeSnapshots(item.snapshots, [...result.history, {date: result.date, value: result.value}]),
                    holdings: result.holdings?.length ? {date: result.date, items: result.holdings} : item.holdings,
                }));
            })
            .catch(err => {
                console.error(err);
                setMessages(state => ({...state, [account.id]: err instanceof Error ? err.message : "Sincronizzazione non riuscita"}));
            })
            .finally(() => setSyncing(null));
    };

    const accountCard = (account: Account) => {
        const last = latestOf(account);
        const euro = last ? toEur(last.value, account.currency, rates) : null;
        const linked = account.connector ? connectors[account.connector] : false;
        const age = last ? daysSince(last.date) : 0;
        const share = euro !== null && total > 0 && !hasNegative ? euro / total * 100 : null;
        const previous = account.snapshots.length > 1 ? account.snapshots[account.snapshots.length - 2] : null;
        const moved = last && previous ? last.value - previous.value : null;
        return (
            <article key={account.id} className="account" style={{"--account": colorOf(account.id)} as CSSProperties}>
                <header>
                    <AccountLogo account={account}/>
                    <div>
                        <h2 title={account.name}>{account.name}</h2>
                        <small className={last && age > STALE_DAYS ? "is-stale" : undefined}>{last ? `Saldo ${ago(age)}` : "Ancora nessun saldo"}</small>
                    </div>
                    <button className="account__edit" aria-label={`Modifica ${account.name}`} title="Modifica" onClick={() => setDialog({kind: "account", account})}>
                        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.6" fill="currentColor"/><circle cx="10" cy="10" r="1.6" fill="currentColor"/><circle cx="15.5" cy="10" r="1.6" fill="currentColor"/></svg>
                    </button>
                </header>
                <div className="account__balance">
                    <strong>{last ? amount(last.value, account.currency) : "—"}</strong>
                    <small>
                        {last && account.currency !== "EUR" && euro !== null && <span>{hideTotal ? HIDDEN : `≈ ${money(euro)}`}</span>}
                        {moved !== null && previous && !hideTotal && <span>{moved >= 0 ? "+" : "−"}{money(Math.abs(moved), account.currency)} dal {shortDate(previous.date)}</span>}
                    </small>
                </div>
                <div className="account__share">
                    <span><i style={{width: `${share === null ? 0 : Math.max(share, 1)}%`}}/></span>
                    <small>{share === null ? "Fuori dal totale" : `${percent(share, 0)} del totale`}</small>
                </div>
                <footer>
                    {account.connector && linked && (
                        <button className="gel-button gel-button--primary" disabled={syncing !== null} onClick={() => sync(account)}>{syncing === account.id ? "Lettura…" : "Sincronizza"}</button>
                    )}
                    <button className="gel-button" onClick={() => setDialog({kind: "balance", account})}>{last ? "Aggiorna" : "Inserisci saldo"}</button>
                    {account.connector && !linked && <button className="account__link" onClick={() => setDialog({kind: "connect", name: account.connector!})}>Collega</button>}
                    {account.connector && linked && (
                        <button
                            className="account__link"
                            title="Scollega: cancella le chiavi da questo computer"
                            onClick={() => {
                                removeConnector(account.connector!)
                                    .then(() => setConnectors(state => ({...state, [account.connector!]: false})))
                                    .catch(err => console.error(err));
                            }}
                        >
                            Scollega
                        </button>
                    )}
                </footer>
                {messages[account.id] && <p className="form-error" role="alert">{messages[account.id]}</p>}
            </article>
        );
    };

    const positionRow = (row: PositionRow) => {
        const kind = assetClass(row.assetClass);
        const mixed = row.whole && Object.keys(sharesOf(row.account).shares).length > 1;
        const weight = total > 0 ? Math.max(row.euro / total * 100, 0) : 0;
        return (
            <li key={row.key}>
                <AccountLogo small account={row.account}/>
                <span className="position__name">
                    <strong>{row.name}</strong>
                    <small>{row.whole ? "Conto intero" : `${row.account.name}, ${shortDate(row.date)}`}</small>
                </span>
                <span className="position__kind"><i style={{background: kind.color}} aria-hidden="true"/>{mixed ? "Misto" : kind.label}</span>
                <span className="position__weight">
                    <span><i style={{width: `${Math.max(weight, 0.8)}%`, background: kind.color}}/></span>
                    <b>{hasNegative ? "—" : percent(weight)}</b>
                </span>
                <strong className="position__value">{amount(row.euro)}</strong>
                <button className="gel-button" onClick={() => setDialog({kind: "balance", account: row.account, positions: true})}>{row.whole ? "Dettaglia" : "Modifica"}</button>
            </li>
        );
    };

    if (loaded && accounts.length === 0) {
        return (
            <div className="dash">
                <div className="dash__welcome">
                    <img src="/icons/hub-finanza.png" alt="" draggable={false}/>
                    <h2>Il tuo portafoglio parte da qui</h2>
                    <p>Aggiungi i conti che hai, banca o broker: per ognuno basta scrivere il saldo di oggi.</p>
                    <button className="gel-button gel-button--primary" onClick={() => setDialog({kind: "account", account: null})}>Aggiungi il primo conto</button>
                </div>
                {dialogs()}
            </div>
        );
    }

    function dialogs() {
        return (
            <>
                {dialog?.kind === "balance" && (
                    <BalanceDialog
                        account={dialog.account}
                        mode={dialog.positions ? "posizioni" : undefined}
                        onClose={() => setDialog(null)}
                        onSave={(point, currency, items) => {
                            playSound("confirm");
                            updateAccount(dialog.account.id, account => ({
                                ...account,
                                currency,
                                snapshots: mergeSnapshots(account.snapshots, [point]),
                                // Un saldo vecchio, aggiunto dopo, non deve sostituire le posizioni di oggi.
                                holdings: items && point.date >= (account.holdings?.date ?? "") ? {date: point.date, items, manual: true} : account.holdings,
                            }));
                            setDialog(null);
                        }}
                    />
                )}
                {dialog?.kind === "connect" && (
                    <ConnectDialog
                        name={dialog.name}
                        onClose={() => setDialog(null)}
                        onSaved={() => {
                            setConnectors(state => ({...state, [dialog.name]: true}));
                            setDialog(null);
                        }}
                    />
                )}
                {dialog?.kind === "account" && (
                    <AccountDialog
                        account={dialog.account}
                        onClose={() => setDialog(null)}
                        onSave={edit => {
                            const editing = dialog.account;
                            if (editing) updateAccount(editing.id, account => ({...account, ...edit}));
                            else update(state => ({...state, accounts: [...state.accounts, {id: crypto.randomUUID(), connector: null, snapshots: [], ...edit}]}));
                            setDialog(null);
                        }}
                        onDelete={dialog.account ? () => {
                            const id = dialog.account!.id;
                            update(state => ({...state, accounts: state.accounts.filter(account => account.id !== id)}));
                            setDialog(null);
                        } : undefined}
                    />
                )}
            </>
        );
    }

    return (
        <div className="dash finanza">
            {error && <p className="form-error" role="alert">{error}</p>}

            <div className="finanza__top">
                <section className="card wealth" aria-label="Patrimonio">
                    <header>
                        <div>
                            <h2>Patrimonio</h2>
                            <div className="dash__total">
                                <strong>{hideTotal ? HIDDEN : current.length > 0 ? money(total) : "—"}</strong>
                                {hasBalance && (
                                    <button
                                        className="dash__eye"
                                        aria-pressed={hideTotal}
                                        aria-label={hideTotal ? "Mostra le cifre" : "Nascondi le cifre"}
                                        title={hideTotal ? "Mostra le cifre" : "Nascondi le cifre"}
                                        onClick={() => update(state => ({...state, hideTotal: !state.hideTotal}))}
                                    >
                                        <svg viewBox="0 0 24 24" aria-hidden="true">
                                            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" fill="none" stroke="currentColor" strokeWidth="1.8"/>
                                            <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8"/>
                                            {hideTotal && <path d="M4 4l16 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>}
                                        </svg>
                                    </button>
                                )}
                            </div>
                            <p>
                                {!hasBalance && (loaded ? "Scrivi il primo saldo su uno dei conti qui sotto." : "Caricamento…")}
                                {change !== null && !hideTotal && (
                                    <span className={`delta delta--${change > 0 ? "up" : change < 0 ? "down" : "flat"}`}>
                                        <svg viewBox="0 0 12 12" aria-hidden="true"><path d={change >= 0 ? "M6 10V2.500M2.500 6L6 2.500 9.500 6" : "M6 2v7.500M2.500 6L6 9.500 9.500 6"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                        {money(Math.abs(change))}{changePercent !== null && ` (${percent(Math.abs(changePercent))})`}
                                    </span>
                                )}
                                {change !== null && !hideTotal && <small>dal {shortDate(shown[0].date, true)}, versamenti compresi</small>}
                            </p>
                            {unconverted.length > 0 && <small className="dash__warning">Fuori dal totale, manca il cambio: {unconverted.map(account => account.name).join(", ")}.</small>}
                        </div>
                        {hasBalance && !hideTotal && <RangeFilter label="Periodo" options={RANGES} value={range} onChange={setRange}/>}
                    </header>
                    {hideTotal
                        ? <p className="dash__empty">Nascosto insieme al totale.</p>
                        : shown.length > 0
                        ? <LineChart points={shown} until={todayIso()} label="Totale" color="#2a5bd7" format={value => money(value)} formatAxis={moneyAxis} height={236} stepped glow dots={shown.length < 40} fromZero={farApart}/>
                        : hasBalance && <p className="dash__empty">Nessun saldo in questo periodo.</p>}
                    {hasBalance && !hideTotal && (
                        <p className="dash__fine">
                            Tra un saldo e l'altro vale l'ultimo inserito{shown.length > 0 && shown[shown.length - 1].date < todayIso() && "; il tratto punteggiato arriva a oggi"}.
                            {rates && accounts.some(account => account.currency !== "EUR" && latestOf(account)) && ` Cambi BCE del ${shortDate(rates.date, true)}.`}
                        </p>
                    )}
                </section>

                <ChartCard className="mix" title="Composizione" filters={<RangeFilter label="Composizione per" options={SPLITS} value={split} onChange={setSplit}/>}>
                    {slices.length > 0 ? (
                        <Donut
                            label="Composizione del patrimonio"
                            data={slices}
                            format={value => amount(value)}
                            center={<><strong>{slices.length}</strong><span>{split === "asset" ? slices.length === 1 ? "tipo di asset" : "tipi di asset" : slices.length === 1 ? "conto" : "conti"}</span></>}
                        />
                    ) : <p className="dash__empty">Arriva con il primo saldo.</p>}
                    {split === "asset" && inDebt.length > 0 && <p className="dash__fine">Fuori dall'anello perché in negativo: {inDebt.map(item => `${item.label} ${amount(item.value)}`).join(", ")}.</p>}
                </ChartCard>
            </div>

            <div className="finanza__accounts">
                {accounts.map(accountCard)}
                <button className="account account--new" onClick={() => setDialog({kind: "account", account: null})}>
                    <Glyph name="plus"/>Nuovo conto
                </button>
            </div>

            {hasBalance && (
                <div className="finanza__bottom">
                    <ChartCard
                        title="Cosa possiedi"
                        note={detailed.length === 0
                            ? "Per ora ogni conto è un blocco unico: con Dettaglia scrivi cosa c'è dentro."
                            : largest && total > 0 && !hasNegative ? `La voce più grande, ${largest.name}, pesa ${percent(largest.euro / total * 100, 0)}.` : undefined}
                    >
                        <ul className="positions">{positions.map(positionRow)}</ul>
                    </ChartCard>

                    <ChartCard title="Storico dei saldi">
                        <DataTable
                            rowKey={row => `${row.account.id}-${row.date}`}
                            rows={history}
                            maxHeight={330}
                            columns={[
                                {label: "Data", render: row => shortDate(row.date, true)},
                                {label: "Conto", render: row => row.account.name},
                                {label: "Saldo", numeric: true, render: row => amount(row.value, row.account.currency)},
                                {
                                    label: "",
                                    numeric: true,
                                    render: row => (
                                        <button
                                            className="dash__row-delete"
                                            aria-label={`Elimina il saldo del ${shortDate(row.date, true)}`}
                                            title="Elimina questo saldo"
                                            onClick={() => updateAccount(row.account.id, account => ({...account, snapshots: account.snapshots.filter(point => point.date !== row.date)}))}
                                        >
                                            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
                                        </button>
                                    ),
                                },
                            ]}
                        />
                    </ChartCard>
                </div>
            )}

            {dialogs()}
        </div>
    );
}

export default Finanza;
