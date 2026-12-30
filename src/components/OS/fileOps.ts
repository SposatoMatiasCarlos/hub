import {zip, type Zippable} from "fflate";
import {createNode, downloadUrl, fileUrl, getNote, uploadFile} from "../../api/vault.ts";
import type {VaultNode} from "../../model/model.ts";

export interface UploadTarget {
    section: string;
    parentId: string | null;
}

export interface UploadEvents {
    onNode: (node: VaultNode) => void;
    onProgress: (done: number, total: number) => void;
    onError: (error: unknown, name: string) => void;
}

const readDirectoryBatch = (reader: FileSystemDirectoryReader) =>
    new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));

/** Il browser restituisce le voci a blocchi: va richiamato finché non torna vuoto. */
async function readDirectory(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
    const reader = entry.createReader();
    const all: FileSystemEntry[] = [];
    for (;;) {
        const batch = await readDirectoryBatch(reader);
        if (batch.length === 0) return all;
        all.push(...batch);
    }
}

const entryFile = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));

async function countEntries(entries: FileSystemEntry[]): Promise<number> {
    let total = 0;
    for (const entry of entries) {
        if (entry.isFile) total++;
        else total += await countEntries(await readDirectory(entry as FileSystemDirectoryEntry));
    }
    return total;
}

/** Cartelle trascinate dal computer: la struttura si ricrea identica. */
export async function uploadEntries(entries: FileSystemEntry[], target: UploadTarget, events: UploadEvents): Promise<void> {
    const total = await countEntries(entries);
    let done = 0;
    events.onProgress(0, total);
    const walk = async (list: FileSystemEntry[], parentId: string | null): Promise<void> => {
        for (const entry of list) {
            try {
                if (entry.isFile) {
                    events.onNode(await uploadFile(await entryFile(entry as FileSystemFileEntry), target.section, parentId));
                    events.onProgress(++done, total);
                } else {
                    const folder = await createNode({kind: "folder", name: entry.name, section: target.section, parentId});
                    events.onNode(folder);
                    await walk(await readDirectory(entry as FileSystemDirectoryEntry), folder.id);
                }
            } catch (err) {
                events.onError(err, entry.name);
            }
        }
    };
    await walk(entries, target.parentId);
}

/** File da "Carica cartella": il percorso relativo dice dove va ciascuno. */
export async function uploadFiles(files: File[], target: UploadTarget, events: UploadEvents): Promise<void> {
    const folders = new Map<string, string>();
    let done = 0;
    events.onProgress(0, files.length);
    for (const file of files) {
        try {
            const parts = (file.webkitRelativePath || file.name).split("/").slice(0, -1);
            let parentId = target.parentId;
            let path = "";
            for (const part of parts) {
                path += `/${part}`;
                let id = folders.get(path);
                if (!id) {
                    const folder = await createNode({kind: "folder", name: part, section: target.section, parentId});
                    events.onNode(folder);
                    id = folder.id;
                    folders.set(path, id);
                }
                parentId = id;
            }
            events.onNode(await uploadFile(file, target.section, parentId));
        } catch (err) {
            events.onError(err, file.name);
        }
        events.onProgress(++done, files.length);
    }
}

export function saveBlob(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function downloadNode(node: VaultNode): void {
    const link = document.createElement("a");
    link.href = downloadUrl(node.id);
    link.download = node.name;
    link.click();
}

function zipPathName(name: string): string {
    return name.replace(/[\\/:*?"<>|]/g, "_");
}

function freeName(taken: Zippable, name: string): string {
    if (!(name in taken)) return name;
    const dot = name.lastIndexOf(".");
    const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    for (let i = 2; ; i++) {
        const candidate = `${base} (${i})${extension}`;
        if (!(candidate in taken)) return candidate;
    }
}

async function readFile(node: VaultNode): Promise<Uint8Array> {
    const response = await fetch(fileUrl(node.id));
    if (!response.ok) throw new Error(`Non riesco a leggere “${node.name}”.`);
    return new Uint8Array(await response.arrayBuffer());
}

/** Una selezione diventa uno zip con le stesse cartelle: si comprime nel browser, non esce niente. */
export async function zipNodes(roots: VaultNode[], nodes: VaultNode[], onProgress: (done: number, total: number) => void): Promise<Blob> {
    const live = nodes.filter(node => !node.attachmentOf && !node.trashedAt);
    const countFiles = (node: VaultNode): number => node.kind === "folder"
        ? live.filter(item => item.parentId === node.id).reduce((sum, item) => sum + countFiles(item), 0)
        : 1;
    const total = roots.reduce((sum, node) => sum + countFiles(node), 0);
    let done = 0;

    const add = async (node: VaultNode, into: Zippable): Promise<void> => {
        const name = zipPathName(node.name);
        if (node.kind === "folder") {
            const folder: Zippable = {};
            into[freeName(into, name)] = folder;
            for (const child of live.filter(item => item.parentId === node.id)) await add(child, folder);
            return;
        }
        if (node.kind === "link") {
            into[freeName(into, `${name}.url`)] = new TextEncoder().encode(`[InternetShortcut]\r\nURL=${node.url}\r\n`);
        } else if (node.kind === "note") {
            into[freeName(into, `${name}.nota.json`)] = new TextEncoder().encode(JSON.stringify(await getNote(node.id)));
            // Le immagini incollate nella nota stanno accanto, altrimenti andrebbero perse.
            const pictures = nodes.filter(item => item.attachmentOf === node.id && !item.trashedAt);
            if (pictures.length > 0) {
                const folder: Zippable = {};
                into[freeName(into, `${name} (immagini)`)] = folder;
                for (const picture of pictures) folder[freeName(folder, zipPathName(picture.name))] = await readFile(picture);
            }
        } else {
            into[freeName(into, name)] = await readFile(node);
        }
        onProgress(++done, total);
    };

    const content: Zippable = {};
    for (const root of roots) await add(root, content);

    return new Promise((resolve, reject) => {
        zip(content, {level: 1}, (err, data) => {
            if (err) reject(err);
            else resolve(new Blob([data as Uint8Array<ArrayBuffer>], {type: "application/zip"}));
        });
    });
}
