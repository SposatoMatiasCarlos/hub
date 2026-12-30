/*
 * "Aggiorna da UniTo": un preferito del browser che, sul sito di UniTo dove hai già fatto l'accesso,
 * manda all'hub la pagina che stai guardando. Niente password né cookie, nessuna azione sul sito.
 * Solo qui si legge: gli esami passano da un'anteprima, delle altre pagine resta la forma, senza i dati.
 */
const SITES = ["https://esse3.unito.it", "https://unito.esse3.cineca.it"];
export const LIBRETTO_URL = `${SITES[0]}/auth/studente/Libretto/LibrettoHome.do`;
const MAX_HTML = 5_000_000;
const MAX_SKELETON = 30_000;
/** Quante righe uguali tenere di una tabella: per capirne la forma ne bastano poche. */
const SAME_ROWS = 4;

export interface UnitoPage {
    path: string;
    /** Le tabelle della pagina, una riga per riga di tabella con le celle separate da tabulazioni. */
    tables: string;
    matricola: string | null;
    /** Le medie che UniTo mostra sul libretto: servono anche a controllare che non manchi un esame. */
    averages: {weighted: number | null; arithmetic: number | null};
    skeleton: string;
}

let pending: {html: string; url: string} | null = null;
const listeners = new Set<() => void>();

/**
 * Il codice del preferito. Fuori dal sito ti porta al libretto; sul sito manda la pagina all'hub.
 * Se il sito impedisce il dialogo con l'hub, lascia il testo delle tabelle pronto da copiare: non resti mai senza niente.
 */
export function unitoBookmarklet(hub: string): string {
    const code = `(function(){
var H=${JSON.stringify(hub)};
if(location.hostname==="idp.unito.it"){alert("Prima completa l'accesso a UniTo, poi clicca di nuovo.");return}
if(${JSON.stringify(SITES)}.indexOf(location.origin)<0){location.href=${JSON.stringify(LIBRETTO_URL)};return}
var w=window.open(H+"/#unito","hub-unito");
if(!w){alert("Il browser ha bloccato la scheda dell'hub: consenti i popup per questo sito e riprova.");return}
var t=0,p;
function stop(){clearInterval(p);removeEventListener("message",m)}
function m(e){if(e.origin!==H||!e.data||e.data.type!=="hub-ready")return;stop();
w.postMessage({type:"hub-page",url:location.href,html:document.documentElement.outerHTML},H)}
function manual(){var r=[];[].forEach.call(document.querySelectorAll("table"),function(a){[].forEach.call(a.rows,function(b){
r.push([].map.call(b.cells,function(c){return (c.innerText||"").replace(/\\s+/g," ").trim()}).join("\\t"))})});
var a=document.createElement("textarea");a.value=r.join("\\n");a.style.cssText="position:fixed;inset:10% 10% auto;width:80%;height:60%;z-index:99999";
document.body.appendChild(a);a.select();
alert("Questo sito non mi lascia parlare con l'hub. Il testo qui sotto è selezionato: copialo con Ctrl+C e incollalo in Studio, Importa dal libretto.")}
addEventListener("message",m);
p=setInterval(function(){if(w.closed||++t>80){stop();manual();return}
w.postMessage({type:"hub-ping"},H)},250);
})()`;
    return `javascript:${encodeURIComponent(code.replace(/\n/g, ""))}`;
}

/** Accetta pagine solo dal sito dell'ateneo. Quello che arriva non si salva finché non lo confermi. */
export function listenForUnito(onPage: () => void): () => void {
    const onMessage = (event: MessageEvent) => {
        if (!SITES.includes(event.origin)) return;
        const data = event.data as {type?: unknown; html?: unknown; url?: unknown} | null;
        if (data?.type === "hub-ping") {
            (event.source as Window | null)?.postMessage({type: "hub-ready"}, event.origin);
            return;
        }
        if (data?.type !== "hub-page" || typeof data.html !== "string" || typeof data.url !== "string") return;
        pending = {html: data.html.slice(0, MAX_HTML), url: data.url};
        onPage();
        listeners.forEach(listener => listener());
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
}

export function subscribeUnito(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function takeUnitoPage(): UnitoPage | null {
    if (!pending) return null;
    const {html, url} = pending;
    pending = null;
    return readPage(html, url);
}

const collapse = (text: string | null | undefined) => (text ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();

/** Parole dell'interfaccia, mai dati di una persona: sono ciò che serve per capire una pagina. Il resto si maschera. */
const INTERFACE_WORDS = new Set(`a al alla anno anni appello appelli aritmetica attività area aula azioni carriera carriere cfu codice conseguimento contributi
corso corsi crediti da dal data date del della dello dei delle dettaglio di didattica didattiche descrizione docente e esame esami esito fattura fatture
frequentata frequentato frequenza giudizio gli home i ido idoneo idoneità il importo in iscrizione iscrizioni la laurea le libretto lode matricola media medie
no note orario ore pagamento pagamenti pagata pagato pagina per percorso peso pianificata pianificato piano ponderata prenota prenotazione prenotazioni
prova prove questionari questionario ricon riconoscimento scadenza scegli scelta segreteria seleziona sessione si sì stato studente studi studio superata superato
tassa tasse tipo tirocini tirocinio titolo totale voto`.split(/\s+/));

function mask(text: string): string {
    return collapse(text).split(" ").map(word => {
        const clean = word.toLocaleLowerCase("it-IT").replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "");
        return INTERFACE_WORDS.has(clean) ? word : word.replace(/\p{Lu}/gu, "X").replace(/\p{Ll}/gu, "x").replace(/\d/g, "0");
    }).join(" ");
}

const maskName = (name: string) => name.replace(/\d/g, "0");

function maskLink(href: string): string {
    const [path, query] = href.replace(/;jsessionid=[^?#]*/i, "").split("?");
    const keys = query ? query.split("#")[0].split("&").map(pair => maskName(pair.split("=")[0])).join("&") : "";
    return maskName(path.replace(/^https?:\/\/[^/]+/, "").split("#")[0]) + (keys ? `?${keys}` : "");
}

const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "IFRAME"]);

function signature(element: Element): string {
    return `${element.tagName}.${element.className}`;
}

function describe(element: Element): string {
    let line = element.tagName.toLowerCase();
    if (element.id) line += `#${maskName(element.id)}`;
    if (element.classList.length) line += `.${maskName([...element.classList].join("."))}`;
    const href = element.getAttribute("href");
    if (href && !href.startsWith("javascript:")) line += ` href=${maskLink(href)}`;
    const action = element.getAttribute("action");
    if (action) line += ` action=${maskLink(action)}`;
    const name = element.getAttribute("name");
    if (name) line += ` name=${maskName(name)}`;
    for (const attribute of ["alt", "title", "aria-label"]) {
        const value = element.getAttribute(attribute);
        if (value) line += ` ${attribute}="${mask(value)}"`;
    }
    const own = collapse([...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join(" "));
    if (own) line += ` "${mask(own)}"`;
    return line;
}

/** La forma della pagina: tag, classi, indirizzi senza valori e testi mascherati. Nessun dato tuo deve sopravvivere. */
export function skeletonOf(body: Element): string {
    const lines: string[] = [];
    const walk = (element: Element, depth: number) => {
        if (SKIP.has(element.tagName.toUpperCase())) return;
        // Gli input nascosti portano spesso identificativi: basta sapere che esistono.
        if (element.tagName === "INPUT" && element.getAttribute("type") === "hidden") return;
        lines.push(`${"  ".repeat(depth)}${describe(element)}`);
        let same = 0;
        let previous = "";
        let dropped = 0;
        for (const child of element.children) {
            const key = signature(child);
            same = key === previous ? same + 1 : 1;
            previous = key;
            // Le righe si possono riassumere, le celle no: ogni colonna conta.
            if (same > SAME_ROWS && child.tagName !== "TD" && child.tagName !== "TH") {
                dropped++;
                continue;
            }
            walk(child, depth + 1);
        }
        if (dropped > 0) lines.push(`${"  ".repeat(depth + 1)}… altri ${dropped} uguali`);
    };
    walk(body, 0);
    return lines.join("\n").slice(0, MAX_SKELETON);
}

export function readPage(html: string, url: string): UnitoPage {
    const document = new DOMParser().parseFromString(html, "text/html");
    for (const element of document.querySelectorAll("script, style, noscript")) element.remove();

    const skeleton = skeletonOf(document.body);

    // Lo stato di un esame spesso è solo un'icona: il suo testo alternativo vale come contenuto.
    for (const image of document.querySelectorAll("img")) image.replaceWith(document.createTextNode(` ${image.getAttribute("alt") || image.getAttribute("title") || ""} `));
    const rows: string[] = [];
    for (const table of document.querySelectorAll("table")) {
        for (const row of (table as HTMLTableElement).rows) {
            const line = [...row.cells].map(cell => collapse(cell.textContent)).join("\t");
            if (line.trim()) rows.push(line);
        }
    }
    const text = collapse(document.body.textContent);
    const matricola = /\[\s*MAT\.?\s*(\d{4,})/i.exec(text)?.[1] ?? /matricola\s*:?\s*(\d{4,})/i.exec(text)?.[1] ?? null;
    const averages: UnitoPage["averages"] = {weighted: null, arithmetic: null};
    for (const item of document.querySelectorAll("#boxMedie li")) {
        const content = collapse(item.textContent);
        const value = /([\d.,]+)\s*\/\s*30(?!\d)/.exec(content)?.[1];
        if (!value) continue;
        const number = Number(value.replace(",", "."));
        if (/ponderata/i.test(content)) averages.weighted = number;
        else if (/aritmetica/i.test(content)) averages.arithmetic = number;
    }
    return {path: new URL(url).pathname, tables: rows.join("\n"), matricola, averages, skeleton};
}
