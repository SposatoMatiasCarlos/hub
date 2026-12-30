import {useEffect, useState} from "react";
import {downloadUrl, fileUrl, openWithSystem} from "../../../api/vault.ts";
import type {VaultNode} from "../../../model/model.ts";
import FileIcon from "../FileIcon.tsx";
import {formatSize, kindLabel} from "../fileTypes.ts";

export function Loading({text = "Apertura…"}: {text?: string}) {
    return <div className="viewer viewer--loading" role="status"><i aria-hidden="true"/>{text}</div>;
}

/** Quando l'anteprima non può esserci, il file si può comunque aprire con il programma del PC. */
function Fallback({node, message}: {node: VaultNode; message: string}) {

    const [status, setStatus] = useState<string | null>(null);

    return (
        <div className="viewer viewer--other">
            <span className="viewer__icon"><FileIcon node={node}/></span>
            <strong>{node.name}</strong>
            <small>{kindLabel(node)} · {formatSize(node.size)}</small>
            <p>{message}</p>
            <div className="viewer__actions">
                <button
                    className="gel-button gel-button--primary"
                    onClick={() => {
                        openWithSystem(node.id)
                            .then(() => setStatus("Aperto con l'app del PC: se lo salvi lì, le modifiche tornano qui da sole."))
                            .catch(err => {
                                console.error(err);
                                setStatus(err instanceof Error ? err.message : "Non riesco ad aprirlo.");
                            });
                    }}
                >
                    Apri con l'app del PC
                </button>
                <a className="gel-button" href={downloadUrl(node.id)} download={node.name}>Scarica</a>
            </div>
            {status && <p role="status">{status}</p>}
        </div>
    );
}

const PREVIEW_LIMIT = 300 * 1024 * 1024;

/** I byte del file, per i formati che il browser non sa leggere da solo. */
export function useFileBytes(node: VaultNode): {bytes: Uint8Array<ArrayBuffer> | null; error: string | null} {

    const [state, setState] = useState<{bytes: Uint8Array<ArrayBuffer> | null; error: string | null}>({bytes: null, error: null});

    useEffect(() => {
        let valid = true;
        setState({bytes: null, error: null});
        if ((node.size ?? 0) > PREVIEW_LIMIT) {
            setState({bytes: null, error: "Questo file è troppo grande per l'anteprima."});
            return;
        }
        fetch(fileUrl(node.id))
            .then(response => {
                if (!response.ok) throw new Error(`Errore ${response.status}`);
                return response.arrayBuffer();
            })
            .then(buffer => {
                if (valid) setState({bytes: new Uint8Array(buffer), error: null});
            })
            .catch(err => {
                console.error(err);
                if (valid) setState({bytes: null, error: "Non riesco a leggere questo file."});
            });
        return () => { valid = false; };
    }, [node.id, node.size]);

    return state;
}

export default Fallback;
