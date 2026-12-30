import {useCallback, useEffect, useRef, useState} from "react";
import {getAppData, putAppData} from "../../api/vault.ts";

const SAVE_DELAY_MS = 300;

/**
 * I dati di una dashboard: un file JSON in data/apps, salvato poco dopo ogni modifica.
 * Finché il file non è stato letto non si scrive niente: una modifica arrivata prima aspetta,
 * altrimenti finirebbe sopra i dati veri partendo da quelli vuoti.
 */
export function useAppData<T>(key: string, initial: T) {

    const [data, setData] = useState<T>(initial);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const latest = useRef(initial);
    const ready = useRef(false);
    const waiting = useRef<((current: T) => T)[]>([]);
    const dirty = useRef(false);
    const timer = useRef(0);

    const flush = useCallback((closing = false) => {
        window.clearTimeout(timer.current);
        if (!dirty.current) return;
        dirty.current = false;
        putAppData(key, latest.current, closing)
            .then(() => setError(null))
            .catch(err => {
                console.error(err);
                // Resta da salvare: la prossima modifica, o la chiusura, ci riprova.
                dirty.current = true;
                setError("Modifiche non salvate: il server dell'hub non risponde.");
            });
    }, [key]);

    const update = useCallback((change: (current: T) => T) => {
        if (!ready.current) {
            waiting.current.push(change);
            return;
        }
        latest.current = change(latest.current);
        setData(latest.current);
        dirty.current = true;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(), SAVE_DELAY_MS);
    }, [flush]);

    useEffect(() => {
        let valid = true;
        ready.current = false;
        getAppData<T>(key)
            .then(saved => {
                if (!valid) return;
                ready.current = true;
                latest.current = saved ?? latest.current;
                setData(latest.current);
                setLoaded(true);
                waiting.current.splice(0).forEach(update);
            })
            .catch(err => {
                console.error(err);
                if (valid) setError("Non riesco a leggere i dati di questa dashboard: per non rovinarli non salvo niente. Riapri la finestra per riprovare.");
            });
        return () => { valid = false; };
    }, [key, update]);

    // Chiudendo la finestra, o il browser, subito dopo una modifica non si perde niente.
    useEffect(() => {
        const onLeave = () => flush(true);
        window.addEventListener("pagehide", onLeave);
        return () => {
            window.removeEventListener("pagehide", onLeave);
            flush();
        };
    }, [flush]);

    return {data, update, loaded, error};
}
