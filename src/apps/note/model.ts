export type ShapeType = "rect" | "ellipse" | "diamond";
export type ElementType = "text" | ShapeType | "image" | "arrow" | "pen";

export interface NoteElement {
    id: string;
    type: ElementType;
    x: number;
    y: number;
    w: number;
    h: number;
    stroke: string;
    fill: string;
    strokeWidth: number;
    /** Testo formattato di blocchi di testo e forme. */
    html?: string;
    fileId?: string;
    /** Frecce: i due estremi. Tratti a mano: punti relativi a x e y. */
    points?: [number, number][];
    /** Forme a cui è agganciata la freccia: se si spostano, la freccia le segue. */
    from?: string | null;
    to?: string | null;
    /** Dimensioni originali del tratto a mano, per poterlo ridimensionare. */
    baseW?: number;
    baseH?: number;
}

export interface Viewport {
    x: number;
    y: number;
    z: number;
}

export interface NoteDocument {
    version: 1;
    elements: NoteElement[];
    viewport: Viewport;
}

export const STROKES = ["#123450", "#1683c4", "#1f9d6b", "#d98a00", "#d4423a", "#7a5cc9"];
export const FILLS = ["transparent", "#ffffff", "#d6f0fb", "#d8f5e4", "#fdf0c9", "#fbdcd8", "#e7e0f8"];

export function isBox(element: NoteElement): boolean {
    return element.type !== "arrow";
}

export function hasLabel(element: NoteElement): boolean {
    return element.type === "text" || element.type === "rect" || element.type === "ellipse" || element.type === "diamond";
}

/** Punto del bordo di una forma nella direzione di un altro punto, dove nasce la freccia. */
export function edgePoint(box: NoteElement, toward: [number, number], gap = 6): [number, number] {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const dx = toward[0] - cx;
    const dy = toward[1] - cy;
    if (dx === 0 && dy === 0) return [cx, cy];
    const hw = Math.max(box.w / 2, 1);
    const hh = Math.max(box.h / 2, 1);
    let t: number;
    if (box.type === "ellipse") t = 1 / Math.hypot(dx / hw, dy / hh);
    else if (box.type === "diamond") t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    else t = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
    const length = Math.hypot(dx, dy);
    const distance = Math.min(t * length + gap, length);
    return [cx + dx / length * distance, cy + dy / length * distance];
}

/** Estremi reali di una freccia, tenendo conto delle forme a cui è agganciata. */
export function arrowEnds(arrow: NoteElement, elements: NoteElement[]): [[number, number], [number, number]] {
    const [rawA, rawB] = arrow.points!;
    const from = arrow.from ? elements.find(element => element.id === arrow.from) : undefined;
    const to = arrow.to ? elements.find(element => element.id === arrow.to) : undefined;
    const centerOf = (box: NoteElement): [number, number] => [box.x + box.w / 2, box.y + box.h / 2];
    const a = from ? edgePoint(from, to ? centerOf(to) : rawB) : rawA;
    const b = to ? edgePoint(to, from ? centerOf(from) : rawA) : rawB;
    return [a, b];
}

export function smoothPath(points: [number, number][]): string {
    if (points.length === 0) return "";
    if (points.length < 3) return `M${points.map(point => point.join(" ")).join("L")}`;
    let path = `M${points[0][0]} ${points[0][1]}`;
    for (let i = 1; i < points.length - 1; i++) {
        const middleX = (points[i][0] + points[i + 1][0]) / 2;
        const middleY = (points[i][1] + points[i + 1][1]) / 2;
        path += `Q${points[i][0]} ${points[i][1]} ${middleX} ${middleY}`;
    }
    const last = points[points.length - 1];
    return `${path}L${last[0]} ${last[1]}`;
}
