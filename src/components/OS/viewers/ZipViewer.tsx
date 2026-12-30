import {unzip, unzipSync} from "fflate";
import {useMemo, useState} from "react";
import {createNode, uploadFile} from "../../../api/vault.ts";
import {playSound} from "../../../audio.ts";
import {useHub} from "../../../HubContext.ts";
import type {VaultNode} from "../../../model/model.ts";
import {formatSize} from "../fileTypes.ts";
import Fallback, {Loading, useFileBytes} from "./Fallback.tsx";

interface Entry {
    name: string;
    size: number;
    encrypted: boolean;
}

const MAX_EXTRACTED = 2 * 1024 * 1024 * 1024;
const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$)/;

function listEntries(bytes: Uint8Array): Entry[] {
    const entries: Entry[] = [];
    // Il filtro legge solo l'indice: niente viene decompresso per mostrare l'elenco.
    unzipSync(bytes, {
        filter: file => {
            entries.push({name: file.name, size: file.originalSize, encrypted: file.compression === 99});
            return false;
        },
    });
    return entries;
}

function ZipViewer({node}: {node: VaultNode}) {

    const {setNodes} = useHub();
    const {bytes, error} = useFileBytes(node);
    const [status, setStatus] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const listing = useMemo(() => {
        if (!bytes) return null;
        try {
            return listEntries(bytes);
        } catch (err) {
            console.error(err);
            return "failed" as const;
        }
    }, [bytes]);

    if (error) return <Fallback node={node} message={error}/>;
    if (listing === "failed") return <Fallback node={node} message="Non riesco a leggere questo archivio."/>;
    if (!listing) return <Loading/>;

    const files = listing.filter(entry => !entry.name.endsWith("/") && !JUNK.test(entry.name));
    const total = files.reduce((sum, entry) => sum + entry.size, 0);
    const encrypted = files.some(entry => entry.encrypted);

    /** Dentro una cartella con il nome dell'archivio, come fanno i sistemi operativi. */
    const extract = async () => {
        if (!bytes) return;
        if (total > MAX_EXTRACTED) {
            setStatus("Troppo grande da estrarre qui: più di 2 GB. Scaricalo e usa il programma del PC.");
            return;
        }
        setBusy(true);
        setStatus("Estrazione in corso…");
        const created: VaultNode[] = [];
        try {
            const data = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
                unzip(bytes, {filter: file => !file.name.endsWith("/") && !JUNK.test(file.name)}, (err, result) => {
                    if (err) reject(err);
                    else resolve(result);
                });
            });
            const root = await createNode({kind: "folder", name: node.name.replace(/\.zip$/i, ""), section: node.section, parentId: node.parentId});
            created.push(root);
            const folders = new Map<string, string>([["", root.id]]);
            const names = Object.keys(data);
            let done = 0;
            for (const name of names) {
                // Il percorso diventa solo una catena di nomi: i ".." di un archivio malevolo non escono da qui.
                const parts = name.split("/").filter(part => part && part !== "." && part !== "..");
                const fileName = parts.pop();
                if (!fileName) continue;
                let path = "";
                for (const part of parts) {
                    const parent = folders.get(path)!;
                    path += `/${part}`;
                    if (!folders.has(path)) {
                        const folder = await createNode({kind: "folder", name: part, section: node.section, parentId: parent});
                        created.push(folder);
                        folders.set(path, folder.id);
                    }
                }
                created.push(await uploadFile(new File([data[name] as Uint8Array<ArrayBuffer>], fileName), node.section, folders.get(path)!));
                setStatus(`Estrazione: ${++done} di ${names.length}…`);
            }
            playSound("confirm");
            setStatus(`Fatto: ${names.length === 1 ? "1 file estratto" : `${names.length} file estratti`} nella cartella “${root.name}”.`);
        } catch (err) {
            console.error(err);
            setStatus(created.length > 0
                ? `Estrazione interrotta: nella cartella “${created[0].name}” trovi solo una parte dei file.`
                : "Estrazione non riuscita: l'archivio potrebbe essere protetto da password o danneggiato.");
        }
        // Anche se si è fermata a metà: quello che è già sul disco deve comparire.
        if (created.length > 0) setNodes(current => [...current, ...created]);
        setBusy(false);
    };

    return (
        <div className="zip">
            <div className="zip__head">
                <span>{files.length === 1 ? "1 file" : `${files.length} file`} · {formatSize(total)} una volta estratti</span>
                <button className="gel-button gel-button--primary" disabled={busy || encrypted || files.length === 0} onClick={() => void extract()}>Estrai qui</button>
            </div>
            {encrypted && <p className="viewer__notice">Questo archivio è protetto da password: estrailo con il programma del PC.</p>}
            {status && <p className="viewer__notice" role="status">{status}</p>}
            <div className="zip__list" tabIndex={0}>
                <table>
                    <thead>
                        <tr>
                            <th scope="col">Nome</th>
                            <th scope="col">Dimensione</th>
                        </tr>
                    </thead>
                    <tbody>
                        {files.slice(0, 2000).map(entry => (
                            <tr key={entry.name}>
                                <td>{entry.name}</td>
                                <td>{formatSize(entry.size)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export default ZipViewer;
