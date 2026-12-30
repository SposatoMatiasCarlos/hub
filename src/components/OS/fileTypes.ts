import type {VaultNode} from "../../model/model.ts";

export type ViewerKind = "image" | "pdf" | "video" | "audio" | "text" | "markdown" | "sheet" | "word" | "slides" | "zip" | "other";

const TEXT_EXTENSIONS = new Set([
    "txt", "log", "json", "jsonl", "xml", "yml", "yaml", "toml", "ini", "cfg", "conf", "env", "properties",
    "js", "jsx", "mjs", "cjs", "ts", "tsx", "py", "java", "kt", "c", "h", "cpp", "hpp", "cc", "cs", "go", "rs", "rb", "php", "swift", "lua", "r", "m", "dart", "scala", "sh", "bash", "zsh", "bat", "cmd", "ps1", "sql", "html", "htm", "css", "scss", "less", "vue", "svelte", "tex", "bib", "gradle", "dockerfile", "gitignore", "eml", "vcf", "ics", "srt", "vtt",
]);

const BY_EXTENSION: Record<string, ViewerKind> = {
    pdf: "pdf",
    png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", avif: "image", bmp: "image", svg: "image",
    mp4: "video", webm: "video", mov: "video", m4v: "video", mkv: "video", avi: "video",
    mp3: "audio", wav: "audio", ogg: "audio", oga: "audio", m4a: "audio", flac: "audio", aac: "audio", opus: "audio",
    md: "markdown", markdown: "markdown",
    xlsx: "sheet", xlsm: "sheet", xlsb: "sheet", xls: "sheet", ods: "sheet", csv: "sheet", tsv: "sheet",
    docx: "word",
    pptx: "slides",
    zip: "zip",
};

/** Etichetta e colore: come l'etichetta sul dorso di un raccoglitore. */
const BADGES: Record<string, {label: string; color: string}> = {
    doc: {label: "Word", color: "#2b6fd0"}, docx: {label: "Word", color: "#2b6fd0"}, odt: {label: "Testo", color: "#2b6fd0"}, rtf: {label: "Testo", color: "#2b6fd0"},
    xls: {label: "Excel", color: "#1a8a53"}, xlsx: {label: "Excel", color: "#1a8a53"}, xlsm: {label: "Excel", color: "#1a8a53"}, xlsb: {label: "Excel", color: "#1a8a53"}, ods: {label: "Foglio", color: "#1a8a53"}, csv: {label: "CSV", color: "#1a8a53"}, tsv: {label: "TSV", color: "#1a8a53"},
    ppt: {label: "PowerPoint", color: "#d4562a"}, pptx: {label: "PowerPoint", color: "#d4562a"}, odp: {label: "Slide", color: "#d4562a"}, key: {label: "Keynote", color: "#d4562a"},
    pdf: {label: "PDF", color: "#d0342c"},
    md: {label: "Markdown", color: "#4f5d6b"},
};

export function extensionOf(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function viewerOf(node: VaultNode): ViewerKind {
    const extension = extensionOf(node.name);
    const known = BY_EXTENSION[extension];
    if (known) return known;
    if (TEXT_EXTENSIONS.has(extension)) return "text";
    const mime = node.mime ?? "";
    if (mime.startsWith("image/")) return "image";
    if (mime === "application/pdf") return "pdf";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    if (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml") return "text";
    return "other";
}

export function badgeOf(name: string): {text: string; color: string} {
    const extension = extensionOf(name);
    const badge = BADGES[extension];
    return {text: extension ? extension.slice(0, 4).toUpperCase() : "FILE", color: badge?.color ?? "#5f7384"};
}

export function kindLabel(node: VaultNode): string {
    if (node.kind === "folder") return "Cartella";
    if (node.kind === "note") return "Nota";
    if (node.kind === "link") return "Collegamento";
    const extension = extensionOf(node.name);
    const badge = BADGES[extension];
    if (badge) return `Documento ${badge.label}`;
    switch (viewerOf(node)) {
        case "image": return "Immagine";
        case "video": return "Video";
        case "audio": return "Audio";
        case "zip": return "Archivio ZIP";
        case "text": return `File ${extension.toUpperCase() || "di testo"}`;
        default: return extension ? `File ${extension.toUpperCase()}` : "File";
    }
}

export function formatSize(bytes = 0): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toLocaleString("it-IT", {maximumFractionDigits: 1})} MB`;
    return `${(bytes / 1024 ** 3).toLocaleString("it-IT", {maximumFractionDigits: 1})} GB`;
}

export function formatDateTime(iso: string): string {
    return new Date(iso).toLocaleString("it-IT", {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"});
}

/** Il nodo e tutto ciò che contiene, allegati delle note esclusi. */
export function treeOf(root: VaultNode, nodes: VaultNode[]): VaultNode[] {
    const found = [root];
    for (const node of nodes) {
        if (node.parentId === root.id && !node.attachmentOf && !node.trashedAt) found.push(...treeOf(node, nodes));
    }
    return found;
}
