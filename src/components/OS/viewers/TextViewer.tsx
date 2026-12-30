import {useMemo} from "react";
import type {VaultNode} from "../../../model/model.ts";
import Fallback, {Loading, useFileBytes} from "./Fallback.tsx";

const SHOWN_BYTES = 4 * 1024 * 1024;

export function decodeText(bytes: Uint8Array): string {
    try {
        return new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    } catch {
        // I vecchi file di Windows non sono in UTF-8.
        return new TextDecoder("windows-1252").decode(bytes);
    }
}

/** Sempre come testo puro: un file .html qui si legge, non si esegue. */
function TextViewer({node}: {node: VaultNode}) {

    const {bytes, error} = useFileBytes(node);
    const text = useMemo(() => bytes && decodeText(bytes.subarray(0, SHOWN_BYTES)), [bytes]);

    if (error) return <Fallback node={node} message={error}/>;
    if (text === null) return <Loading/>;

    return (
        <div className="viewer__scroll">
            {bytes!.length > SHOWN_BYTES && <p className="viewer__notice">Mostro solo i primi 4 MB: per il resto apri il file con l'app del PC.</p>}
            <pre className="viewer__text">{text}</pre>
        </div>
    );
}

export default TextViewer;
