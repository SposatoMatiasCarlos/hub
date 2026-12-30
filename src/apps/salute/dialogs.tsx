import qrcode from "qrcode-generator";
import {useEffect, useRef, useState} from "react";
import {getXiaomiStatus, startXiaomiLogin} from "../../api/vault.ts";
import Dialog from "../../components/OS/Dialog.tsx";
import {parseAmount, todayIso} from "../dashboards/finance.ts";
import type {Workout} from "./health.ts";
import {SPORT_LABELS} from "./sports.ts";

/** I nomi suggeriti per un'attività: collegati con list="sport-labels". */
export function SportSuggestions() {
    return <datalist id="sport-labels">{SPORT_LABELS.map(label => <option key={label} value={label}/>)}</datalist>;
}

export function ExportGuide({onClose}: {onClose: () => void}) {
    return (
        <Dialog title="Importare un export a mano" onClose={onClose} actions={<button className="gel-button gel-button--primary" onClick={onClose}>Ho capito</button>}>
            <p>Serve solo se non vuoi collegare l'account:</p>
            <ol>
                <li>Vai su <a href="https://account.xiaomi.com" target="_blank" rel="noopener noreferrer">account.xiaomi.com</a> e accedi con l'account che usi in Mi Fitness.</li>
                <li>Apri <b>Privacy → Manage Your Data</b> e richiedi i dati di <b>Mi Fitness</b>.</li>
                <li>Ti arriva un'email con lo zip. Se ha una password, estrailo con quella.</li>
                <li>Trascina qui tutta la cartella, oppure i file .csv.</li>
            </ol>
            <p className="dash__fine">I file si leggono in questa pagina: si salvano solo i totali giornalieri e gli allenamenti, in data/apps su questo computer. I dati si uniscono senza doppioni.</p>
        </Dialog>
    );
}

interface ConnectProps {
    onClose: () => void;
    onConnected: () => void;
}

function qrImage(text: string): string {
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    // Moduli di un numero intero di pixel, mostrati senza ridimensionare: è ciò che lo rende leggibile dal telefono.
    return code.createDataURL(5, 8);
}

/** L'accesso avviene sulla pagina di Xiaomi: la password non passa mai dall'hub. */
export function ConnectDialog({onClose, onConnected}: ConnectProps) {

    const [qr, setQr] = useState<{loginUrl: string} | null>(null);
    const [accepted, setAccepted] = useState(false);
    const [error, setError] = useState<{text: string; url?: string} | null>(null);
    const connected = useRef(onConnected);
    connected.current = onConnected;

    const start = () => {
        setError(null);
        setQr(null);
        startXiaomiLogin()
            .then(setQr)
            .catch(err => setError({text: err instanceof Error ? err.message : "Xiaomi non risponde."}));
    };

    useEffect(() => {
        if (!qr) return;
        const timer = window.setInterval(() => {
            getXiaomiStatus().then(status => {
                if (status.connected) {
                    window.clearInterval(timer);
                    connected.current();
                } else if (status.login?.state === "error") {
                    window.clearInterval(timer);
                    setQr(null);
                    setError({text: status.login.message ?? "Accesso non riuscito.", url: status.login.url});
                }
            }).catch(err => console.error(err));
        }, 2000);
        return () => window.clearInterval(timer);
    }, [qr]);

    return (
        <Dialog
            title="Collega l'account Xiaomi"
            onClose={onClose}
            actions={!accepted ? (
                <>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button className="gel-button gel-button--primary" onClick={() => {
                        setAccepted(true);
                        start();
                    }}>Ho capito, continua</button>
                </>
            ) : <button className="gel-button" onClick={onClose}>Chiudi</button>}
        >
            {!accepted ? (
                <>
                    <p>Basta farlo una volta, dal telefono o da questo PC: poi l'hub legge da solo i dati nuovi ogni volta che apri Salute. Così arrivano anche le curve del battito secondo per secondo, che nell'export non ci sono.</p>
                    <p className="dash__fine"><b>Da sapere.</b> Xiaomi non offre un'API pubblica: l'hub usa lo stesso canale dell'app, ricostruito da progetti open source. Può smettere di funzionare se Xiaomi lo cambia, e Xiaomi non lo approva né lo supporta. Dal cloud l'hub legge soltanto.</p>
                    <p className="dash__fine"><b>Il token è importante.</b> L'accesso resta in chiaro in data/secrets.json su questo computer, escluso da git. Vale per tutto il tuo account Xiaomi, non solo per la salute: trattalo come una password. "Scollega" lo cancella da qui; per revocarlo davvero esci da questo dispositivo nelle impostazioni dell'account Xiaomi.</p>
                </>
            ) : (
                <div className="qr">
                    {qr && <img src={qrImage(qr.loginUrl)} alt="Codice QR per l'accesso a Xiaomi"/>}
                    {!qr && !error && <p>Chiedo l'accesso a Xiaomi…</p>}
                    {qr && <p>Inquadralo con la fotocamera del telefono: si apre la pagina di accesso di Xiaomi. Entra con il tuo account e torna qui.</p>}
                    {qr && <a className="gel-button" href={qr.loginUrl} target="_blank" rel="noopener noreferrer">Oppure accedi da questo PC</a>}
                    {qr && <small role="status">In attesa dell'accesso…</small>}
                    {error && (
                        <>
                            <p className="form-error" role="alert">{error.text}</p>
                            {error.url && <a href={error.url} target="_blank" rel="noopener noreferrer">Apri la conferma di sicurezza</a>}
                            <button className="gel-button" onClick={start}>Riprova</button>
                        </>
                    )}
                </div>
            )}
        </Dialog>
    );
}

export function WorkoutDialog({onClose, onSave}: {onClose: () => void; onSave: (workout: Workout) => void}) {

    const [sport, setSport] = useState("");
    const [date, setDate] = useState(todayIso());
    const [minutes, setMinutes] = useState("");
    const [km, setKm] = useState("");
    const [kcal, setKcal] = useState("");
    const duration = parseAmount(minutes);
    const distance = km ? parseAmount(km) : null;
    const calories = kcal ? parseAmount(kcal) : null;
    const valid = sport.trim() !== "" && duration !== null && duration > 0 && date.length === 10 && date <= todayIso();

    const save = () => {
        if (!valid) return;
        onSave({
            id: crypto.randomUUID(),
            sport: sport.trim(),
            date,
            start: new Date(`${date}T12:00:00`).getTime() / 1000,
            minutes: duration!,
            ...(distance ? {km: distance} : {}),
            ...(calories ? {kcal: calories} : {}),
            source: "manuale",
        });
    };

    return (
        <Dialog
            title="Nuovo allenamento"
            onClose={onClose}
            actions={(
                <>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button className="gel-button gel-button--primary" disabled={!valid} onClick={save}>Aggiungi</button>
                </>
            )}
        >
            <form onSubmit={event => {
                event.preventDefault();
                save();
            }}>
                <label className="field">
                    Attività
                    <input autoFocus maxLength={40} list="sport-labels" placeholder="es. Forza, Calcio, Palestra" value={sport} onChange={event => setSport(event.target.value)}/>
                </label>
                <div className="field-row">
                    <label className="field">
                        Data
                        <input type="date" max={todayIso()} value={date} onChange={event => setDate(event.target.value)}/>
                    </label>
                    <label className="field">
                        Durata (minuti)
                        <input inputMode="decimal" value={minutes} onChange={event => setMinutes(event.target.value)}/>
                    </label>
                </div>
                <div className="field-row">
                    <label className="field">
                        Distanza (km, facoltativa)
                        <input inputMode="decimal" value={km} onChange={event => setKm(event.target.value)}/>
                    </label>
                    <label className="field">
                        Calorie (facoltative)
                        <input inputMode="decimal" value={kcal} onChange={event => setKcal(event.target.value)}/>
                    </label>
                </div>
                <SportSuggestions/>
                <button hidden/>
            </form>
        </Dialog>
    );
}
