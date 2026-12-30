import {strFromU8, unzipSync, type Unzipped} from "fflate";

/*
 * Lettura semplice di una presentazione: testi, immagini e tabelle al loro posto.
 * Non è PowerPoint: niente animazioni, grafici né forme disegnate.
 */

export interface PptxRun {
    text: string;
    size: number;
    bold: boolean;
    italic: boolean;
    color: string;
}

export interface PptxParagraph {
    runs: PptxRun[];
    align: "left" | "center" | "right" | "justify";
    level: number;
    bullet: boolean;
    size: number;
}

export type PptxShape = {
    x: number;
    y: number;
    w: number;
    h: number;
} & (
    | {kind: "text"; paragraphs: PptxParagraph[]; anchor: "flex-start" | "center" | "flex-end"; fill: string | null}
    | {kind: "box"; fill: string}
    | {kind: "image"; src: string}
    | {kind: "table"; rows: string[][]; size: number}
);

export interface PptxSlide {
    shapes: PptxShape[];
    background: string | null;
}

export interface PptxDeck {
    width: number;
    height: number;
    slides: PptxSlide[];
    urls: string[];
}

type Relations = Map<string, string>;

interface Part {
    doc: Document;
    relations: Relations;
}

interface Transform {
    offX: number;
    offY: number;
    scaleX: number;
    scaleY: number;
}

const IDENTITY: Transform = {offX: 0, offY: 0, scaleX: 1, scaleY: 1};
const IMAGE_TYPES: Record<string, string> = {png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml"};

const kids = (parent: Element | null | undefined, name: string) => parent ? [...parent.children].filter(child => child.localName === name) : [];
const kid = (parent: Element | null | undefined, name: string): Element | null => kids(parent, name)[0] ?? null;
const number = (value: string | null | undefined) => (value ? Number(value) : 0) || 0;

function parseXml(files: Unzipped, name: string): Document | null {
    const data = files[name];
    if (!data) return null;
    const doc = new DOMParser().parseFromString(strFromU8(data), "application/xml");
    return doc.querySelector("parsererror") ? null : doc;
}

function resolvePath(base: string, target: string): string {
    if (target.startsWith("/")) return target.slice(1);
    const parts = base.split("/").slice(0, -1);
    for (const piece of target.split("/")) {
        if (piece === "..") parts.pop();
        else if (piece !== ".") parts.push(piece);
    }
    return parts.join("/");
}

function readRelations(files: Unzipped, part: string): Relations {
    const pieces = part.split("/");
    const name = pieces.pop();
    const doc = parseXml(files, [...pieces, "_rels", `${name}.rels`].join("/"));
    const relations: Relations = new Map();
    doc?.querySelectorAll("Relationship").forEach(relation => {
        // I collegamenti esterni non si seguono: aprire un file non deve contattare nessuno.
        if (relation.getAttribute("TargetMode") === "External") return;
        relations.set(relation.getAttribute("Id") ?? "", resolvePath(part, relation.getAttribute("Target") ?? ""));
    });
    return relations;
}

function relationOfType(files: Unzipped, part: string, type: string): string | null {
    const pieces = part.split("/");
    const name = pieces.pop();
    const doc = parseXml(files, [...pieces, "_rels", `${name}.rels`].join("/"));
    const found = [...(doc?.querySelectorAll("Relationship") ?? [])].find(relation => relation.getAttribute("Type")?.endsWith(`/${type}`));
    return found ? resolvePath(part, found.getAttribute("Target") ?? "") : null;
}

function loadPart(files: Unzipped, name: string | null): Part | null {
    if (!name) return null;
    const doc = parseXml(files, name);
    return doc && {doc, relations: readRelations(files, name)};
}

function adjustLuminance(hex: string, mod: number, off: number): string {
    const value = parseInt(hex.replace("#", ""), 16);
    const r = (value >> 16 & 255) / 255;
    const g = (value >> 8 & 255) / 255;
    const b = (value & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d + 6) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
    }
    const nl = Math.min(Math.max(l * mod + off, 0), 1);
    const c = (1 - Math.abs(2 * nl - 1)) * s;
    const x = c * (1 - Math.abs(h % 2 - 1));
    const m = nl - c / 2;
    const [cr, cg, cb] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
    const toHex = (channel: number) => Math.round((channel + m) * 255).toString(16).padStart(2, "0");
    return `#${toHex(cr)}${toHex(cg)}${toHex(cb)}`;
}

export function parsePptx(data: Uint8Array): PptxDeck {
    const files = unzipSync(data);
    const presentationName = "ppt/presentation.xml";
    const presentation = parseXml(files, presentationName);
    if (!presentation) throw new Error("Non è una presentazione valida.");

    const size = presentation.getElementsByTagNameNS("*", "sldSz")[0];
    const width = number(size?.getAttribute("cx")) || 12192000;
    const height = number(size?.getAttribute("cy")) || 6858000;
    const relations = readRelations(files, presentationName);
    const urls: string[] = [];
    const imageCache = new Map<string, string>();
    const themes = new Map<string, Record<string, string>>();

    const readTheme = (name: string | null): Record<string, string> => {
        if (!name) return {};
        const cached = themes.get(name);
        if (cached) return cached;
        const scheme = parseXml(files, name)?.getElementsByTagNameNS("*", "clrScheme")[0];
        const colors: Record<string, string> = {};
        for (const child of [...(scheme?.children ?? [])]) {
            const source = child.children[0];
            const value = source?.getAttribute("val") && source.localName === "srgbClr" ? source.getAttribute("val") : source?.getAttribute("lastClr");
            if (value) colors[child.localName] = `#${value}`;
        }
        themes.set(name, colors);
        return colors;
    };

    const imageUrl = (part: string): string | null => {
        const cached = imageCache.get(part);
        if (cached) return cached;
        const bytes = files[part];
        const type = IMAGE_TYPES[part.split(".").pop()?.toLowerCase() ?? ""];
        // EMF e WMF non si possono mostrare: meglio un vuoto che un'icona rotta.
        if (!bytes || !type) return null;
        const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], {type}));
        urls.push(url);
        imageCache.set(part, url);
        return url;
    };

    const slideIds = [...presentation.getElementsByTagNameNS("*", "sldId")];
    const slides = slideIds.map((slideId): PptxSlide => {
        const relationId = slideId.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? slideId.getAttribute("r:id") ?? "";
        const slideName = relations.get(relationId) ?? null;
        const slide = loadPart(files, slideName);
        if (!slide || !slideName) return {shapes: [], background: null};
        const layoutName = relationOfType(files, slideName, "slideLayout");
        const layout = loadPart(files, layoutName);
        const masterName = layoutName && relationOfType(files, layoutName, "slideMaster");
        const master = loadPart(files, masterName);
        const theme = readTheme(masterName && relationOfType(files, masterName, "theme"));
        const aliases: Record<string, string> = {tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2"};

        const colorOf = (holder: Element | null): string | null => {
            const source = holder?.children[0];
            if (!source) return null;
            let hex: string | null = null;
            if (source.localName === "srgbClr") hex = `#${source.getAttribute("val")}`;
            else if (source.localName === "sysClr") hex = `#${source.getAttribute("lastClr")}`;
            else if (source.localName === "schemeClr") {
                const key = source.getAttribute("val") ?? "";
                hex = theme[aliases[key] ?? key] ?? null;
            }
            if (!hex) return null;
            const mod = kid(source, "lumMod")?.getAttribute("val");
            const off = kid(source, "lumOff")?.getAttribute("val");
            return mod || off ? adjustLuminance(hex, mod ? Number(mod) / 100000 : 1, off ? Number(off) / 100000 : 0) : hex;
        };

        const fillOf = (holder: Element | null): string | null => {
            const solid = kid(holder, "solidFill");
            if (solid) return colorOf(solid);
            const gradient = kid(holder, "gradFill");
            const stop = gradient?.getElementsByTagNameNS("*", "gs")[0];
            return stop ? colorOf(stop) : null;
        };

        const backgroundOf = (part: Part | null): string | null => {
            const background = part?.doc.getElementsByTagNameNS("*", "bg")[0];
            const properties = kid(background, "bgPr");
            if (properties) return fillOf(properties);
            const reference = kid(background, "bgRef");
            return reference ? colorOf(reference) : null;
        };

        const placeholderOf = (shape: Element) => kid(kid(kid(shape, "nvSpPr"), "nvPr"), "ph");

        const findPlaceholder = (part: Part | null, type: string | null, idx: string | null): Element | null => {
            const shapes = [...(part?.doc.getElementsByTagNameNS("*", "sp") ?? [])];
            const wanted = type === "ctrTitle" ? "title" : type === "subTitle" ? "body" : type;
            const byIdx = idx ? shapes.find(shape => placeholderOf(shape)?.getAttribute("idx") === idx) : null;
            if (byIdx) return byIdx;
            return shapes.find(shape => {
                const placeholder = placeholderOf(shape);
                if (!placeholder) return false;
                const own = placeholder.getAttribute("type");
                const normal = own === "ctrTitle" ? "title" : own === "subTitle" ? "body" : own;
                return wanted ? normal === wanted : normal === "body" || !normal;
            }) ?? null;
        };

        const levelOf = (holder: Element | null, level: number) => kid(holder, `lvl${level + 1}pPr`);
        const textStyle = (type: string | null) => {
            const styles = master?.doc.getElementsByTagNameNS("*", "txStyles")[0];
            if (type === "title" || type === "ctrTitle") return kid(styles, "titleStyle");
            if (!type || type === "body" || type === "subTitle" || type === "obj") return kid(styles, "bodyStyle");
            return kid(styles, "otherStyle");
        };

        const textShape = (shape: Element, transform: Transform, box: {x: number; y: number; w: number; h: number}, fill: string | null, type: string | null, chain: (Element | null)[]): PptxShape | null => {
            const body = kid(shape, "txBody");
            const anchorValue = [body, ...chain.map(item => kid(item, "txBody"))]
                .map(item => kid(item, "bodyPr")?.getAttribute("anchor"))
                .find(Boolean);
            const fallbackSize = type === "title" || type === "ctrTitle" ? 32 : 18;
            const paragraphs: PptxParagraph[] = kids(body, "p").map(paragraph => {
                const properties = kid(paragraph, "pPr");
                const level = number(properties?.getAttribute("lvl"));
                const levels: (Element | null)[] = [
                    properties,
                    levelOf(kid(body, "lstStyle"), level),
                    ...chain.map(item => levelOf(kid(kid(item, "txBody"), "lstStyle"), level)),
                    levelOf(textStyle(type), level),
                ];
                const inheritedAttribute = (name: string) => levels.map(item => item?.getAttribute(name)).find(value => value !== null && value !== undefined);
                const defaults = levels.map(item => kid(item, "defRPr"));
                const sizeValue = defaults.map(item => item?.getAttribute("sz")).find(Boolean);
                const baseSize = sizeValue ? Number(sizeValue) / 100 : fallbackSize;
                const baseColor = defaults.map(item => {
                    const solid = kid(item, "solidFill");
                    return solid ? colorOf(solid) : null;
                }).find(Boolean) ?? theme.dk1 ?? "#111111";
                const baseBold = defaults.map(item => item?.getAttribute("b")).find(value => value !== null && value !== undefined) === "1";
                const runs: PptxRun[] = [];
                for (const child of [...paragraph.children]) {
                    if (child.localName === "br") {
                        runs.push({text: "\n", size: baseSize, bold: false, italic: false, color: baseColor});
                        continue;
                    }
                    if (child.localName !== "r" && child.localName !== "fld") continue;
                    const run = kid(child, "rPr");
                    const solid = kid(run, "solidFill");
                    runs.push({
                        text: kid(child, "t")?.textContent ?? "",
                        size: run?.getAttribute("sz") ? Number(run.getAttribute("sz")) / 100 : baseSize,
                        bold: run?.getAttribute("b") ? run.getAttribute("b") === "1" : baseBold,
                        italic: run?.getAttribute("i") === "1",
                        color: (solid && colorOf(solid)) ?? baseColor,
                    });
                }
                const noBullet = levels.findIndex(item => kid(item, "buNone"));
                const withBullet = levels.findIndex(item => kid(item, "buChar") || kid(item, "buAutoNum"));
                const algn = inheritedAttribute("algn");
                return {
                    runs,
                    level,
                    size: baseSize,
                    bullet: withBullet >= 0 && (noBullet < 0 || withBullet < noBullet),
                    align: algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "left",
                };
            });
            const hasText = paragraphs.some(paragraph => paragraph.runs.some(run => run.text.trim()));
            if (!hasText) return fill ? {...box, kind: "box", fill} : null;
            void transform;
            return {...box, kind: "text", paragraphs, fill, anchor: anchorValue === "ctr" ? "center" : anchorValue === "b" ? "flex-end" : "flex-start"};
        };

        const boxOf = (holder: Element | null, transform: Transform) => {
            const offset = kid(holder, "off");
            const extent = kid(holder, "ext");
            if (!offset || !extent) return null;
            return {
                x: transform.offX + number(offset.getAttribute("x")) * transform.scaleX,
                y: transform.offY + number(offset.getAttribute("y")) * transform.scaleY,
                w: number(extent.getAttribute("cx")) * transform.scaleX,
                h: number(extent.getAttribute("cy")) * transform.scaleY,
            };
        };

        const walk = (tree: Element | null, part: Part, transform: Transform, onlyDecoration: boolean, into: PptxShape[]): void => {
            for (const child of [...(tree?.children ?? [])]) {
                if (child.localName === "grpSp") {
                    const xfrm = kid(kid(child, "grpSpPr"), "xfrm");
                    const box = boxOf(xfrm, transform);
                    const childOffset = kid(xfrm, "chOff");
                    const childExtent = kid(xfrm, "chExt");
                    const scaleX = childExtent && box && number(childExtent.getAttribute("cx")) ? box.w / number(childExtent.getAttribute("cx")) : transform.scaleX;
                    const scaleY = childExtent && box && number(childExtent.getAttribute("cy")) ? box.h / number(childExtent.getAttribute("cy")) : transform.scaleY;
                    walk(child, part, box ? {
                        offX: box.x - number(childOffset?.getAttribute("x")) * scaleX,
                        offY: box.y - number(childOffset?.getAttribute("y")) * scaleY,
                        scaleX,
                        scaleY,
                    } : transform, onlyDecoration, into);
                } else if (child.localName === "sp") {
                    const placeholder = placeholderOf(child);
                    // Sulle pagine modello i segnaposto sono solo istruzioni: si disegna il resto.
                    if (onlyDecoration && placeholder) continue;
                    const type = placeholder?.getAttribute("type") ?? null;
                    const idx = placeholder?.getAttribute("idx") ?? null;
                    const fromLayout = placeholder && part === slide ? findPlaceholder(layout, type, idx) : null;
                    const fromMaster = placeholder ? findPlaceholder(master, type, null) : null;
                    const chain = [fromLayout, fromMaster];
                    const box = [child, ...chain]
                        .map(item => boxOf(kid(kid(item, "spPr"), "xfrm"), transform))
                        .find(Boolean);
                    if (!box) continue;
                    const fill = fillOf(kid(child, "spPr"));
                    const made = textShape(child, transform, box, fill, placeholder ? type ?? "body" : "other", chain);
                    if (made) into.push(made);
                } else if (child.localName === "pic") {
                    const box = boxOf(kid(kid(child, "spPr"), "xfrm"), transform);
                    const embed = kid(kid(child, "blipFill"), "blip")?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed");
                    const src = embed ? imageUrl(part.relations.get(embed) ?? "") : null;
                    if (box && src) into.push({...box, kind: "image", src});
                } else if (child.localName === "graphicFrame") {
                    const box = boxOf(kid(child, "xfrm"), transform);
                    const table = child.getElementsByTagNameNS("*", "tbl")[0];
                    if (box && table) {
                        into.push({
                            ...box,
                            kind: "table",
                            size: 14,
                            rows: kids(table, "tr").map(row => kids(row, "tc").map(cell => [...cell.getElementsByTagNameNS("*", "t")].map(text => text.textContent).join(""))),
                        });
                    }
                }
            }
        };

        const shapes: PptxShape[] = [];
        const treeOf = (part: Part | null) => part?.doc.getElementsByTagNameNS("*", "spTree")[0] ?? null;
        if (master) walk(treeOf(master), master, IDENTITY, true, shapes);
        if (layout) walk(treeOf(layout), layout, IDENTITY, true, shapes);
        walk(treeOf(slide), slide, IDENTITY, false, shapes);

        return {shapes, background: backgroundOf(slide) ?? backgroundOf(layout) ?? backgroundOf(master) ?? theme.lt1 ?? "#ffffff"};
    });

    return {width, height, slides, urls};
}
