import {useEffect, useRef, useState, type CSSProperties} from "react";
import {getWallpapers, uploadWallpaper} from "../../api/vault.ts";
import {playSound} from "../../audio.ts";
import {SOUND_EVENTS, SOUND_THEMES, themeOf} from "../../audio/themes.ts";
import BubbleEditor from "../../components/OS/BubbleEditor.tsx";
import {useDeleteBubble} from "../../components/OS/DeleteBubble.tsx";
import OSWindow from "../../components/OS/OSWindow.tsx";
import Glyph from "../../components/OS/Glyph.tsx";
import {iconUrl} from "../../data/iconSet.ts";
import {SCENES, WALLPAPER_LABELS} from "../../data/scenes.ts";
import {loadWallpaperThumbs, type WallpaperThumbs} from "../../data/wallpaperThumbs.ts";
import {BUBBLE_STYLES, MAX_BUBBLES} from "../../data/sections.ts";
import {useHub} from "../../HubContext.ts";
import {HOME_PAGE, type Page, type Section} from "../../model/model.ts";
import {useBackOnEscape} from "../Sezione/useBackOnEscape.ts";
import "./Impostazioni.css";

/** Quanto aspettare prima di creare un'anteprima mancante: l'animazione della finestra viene prima. */
const THUMBS_DELAY_MS = 1200;

const TABS = ["Aspetto", "Audio", "Bolle"] as const;
type Tab = typeof TABS[number];

const THEMES: {label: string; value: string}[] = [
    {label: "Acqua", value: "#45bdf0"},
    {label: "Blu", value: "#2f7bf6"},
    {label: "Viola", value: "#9a5cf0"},
    {label: "Rosa", value: "#f25c9e"},
    {label: "Rosso", value: "#ef5a50"},
    {label: "Arancio", value: "#f5963c"},
    {label: "Giallo", value: "#f2c230"},
    {label: "Verde", value: "#4fbf5c"},
    {label: "Grafite", value: "#8a93a0"},
];

function prettyName(file: string): string {
    const base = file.replace(/\.[^.]+$/, "");
    return WALLPAPER_LABELS[base] ?? base.replace(/[-_]+/g, " ").replace(/^./, letter => letter.toUpperCase());
}

interface WallpaperProps {
    label: string;
    thumb?: string;
    chosen: boolean;
    onChoose: () => void;
}

function Wallpaper({label, thumb, chosen, onChoose}: WallpaperProps) {
    return (
        <button className="settings__wallpaper" aria-pressed={chosen} onClick={onChoose}>
            {thumb && <img src={thumb} alt="" loading="lazy" decoding="async"/>}
            <span>{label}</span>
            {chosen && <i aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg></i>}
        </button>
    );
}

function AspettoTab() {

    const {settings, updateSettings} = useHub();
    const [names, setNames] = useState<string[]>([]);
    const [thumbs, setThumbs] = useState<WallpaperThumbs>({});
    const [message, setMessage] = useState<string | null>(null);
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let valid = true;
        getWallpapers()
            .then(list => { if (valid) setNames(list); })
            .catch(err => {
                console.error(err);
                if (valid) setMessage("Non riesco a leggere gli sfondi.");
            });
        return () => { valid = false; };
    }, []);

    useEffect(() => {
        if (names.length === 0) return;
        let stopped = false;
        loadWallpaperThumbs(names, setThumbs, () => stopped, THUMBS_DELAY_MS).catch(err => console.error(err));
        return () => { stopped = true; };
    }, [names]);

    const chooseWallpaper = (wallpaper: string | null) => updateSettings(current => ({...current, wallpaper}));
    const chooseAccent = (accent: string) => updateSettings(current => ({...current, accent}));

    return (
        <>
            <section className="settings__card">
                <div className="settings__line">
                    <span>Colore del tema</span>
                    <div className="settings__themes" role="group" aria-label="Colore del tema">
                        {THEMES.map(theme => (
                            <button
                                key={theme.value}
                                className="settings__theme"
                                style={{"--swatch": theme.value} as CSSProperties}
                                aria-label={theme.label}
                                aria-pressed={settings.accent === theme.value}
                                title={theme.label}
                                onClick={() => chooseAccent(theme.value)}
                            />
                        ))}
                        <label className={`settings__custom${THEMES.some(theme => theme.value === settings.accent) ? "" : " settings__custom--chosen"}`} title="Colore personalizzato">
                            <input type="color" aria-label="Colore personalizzato" value={settings.accent} onChange={event => chooseAccent(event.target.value)}/>
                        </label>
                    </div>
                </div>
                <div className="settings__line">
                    <span>Icone nelle bolle</span>
                    <div className="segmented" role="group" aria-label="Stile delle icone">
                        <button aria-pressed={settings.iconStyle === "color"} onClick={() => updateSettings(current => ({...current, iconStyle: "color"}))}>A colori</button>
                        <button aria-pressed={settings.iconStyle === "theme"} onClick={() => updateSettings(current => ({...current, iconStyle: "theme"}))}>Colore del tema</button>
                    </div>
                </div>
                <label className="settings__line">
                    <span>Rotazione delle bolle</span>
                    <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        aria-label="Velocità di rotazione"
                        value={settings.rotation}
                        style={{"--fill": `${settings.rotation * 100}%`} as CSSProperties}
                        onChange={event => updateSettings(current => ({...current, rotation: Number(event.target.value)}))}
                    />
                </label>
            </section>

            <h2 className="settings__heading">Bolle <small>Come si presentano le sezioni nella home</small></h2>
            <div className="settings__wallpapers settings__wallpapers--bubbles" role="group" aria-label="Stile delle bolle">
                {BUBBLE_STYLES.map(({style, label}) => (
                    <Wallpaper
                        key={style}
                        label={label}
                        thumb={`/scenes/bolle-${style}.jpg`}
                        chosen={settings.bubbleStyle === style}
                        onChoose={() => updateSettings(current => ({...current, bubbleStyle: style}))}
                    />
                ))}
            </div>

            <h2 className="settings__heading">Mondi <small>Disegnati dal vivo: il pianeta gira e la luce è vera</small></h2>
            <div className="settings__wallpapers settings__wallpapers--worlds">
                {SCENES.map(scene => <Wallpaper key={scene.label} label={scene.label} thumb={scene.thumb} chosen={settings.wallpaper === scene.id} onChoose={() => chooseWallpaper(scene.id)}/>)}
            </div>

            <h2 className="settings__heading">Riprese <small>Video in 4K e immagini tue</small></h2>
            <div className="settings__wallpapers">
                {names.map(name => <Wallpaper key={name} label={prettyName(name)} thumb={thumbs[name]} chosen={settings.wallpaper === name} onChoose={() => chooseWallpaper(name)}/>)}
                <button className="settings__wallpaper settings__wallpaper--add" onClick={() => input.current?.click()}>
                    <Glyph name="plus"/>Aggiungi sfondo
                </button>
            </div>
            <input
                ref={input}
                type="file"
                accept="video/mp4,video/webm,image/png,image/jpeg,image/webp"
                hidden
                onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    setMessage(`Caricamento di ${file.name}…`);
                    uploadWallpaper(file)
                        .then(({name}) => {
                            setNames(list => list.includes(name) ? list : [...list, name].sort());
                            chooseWallpaper(name);
                            setMessage(null);
                        })
                        .catch(err => {
                            console.error(err);
                            setMessage(err instanceof Error ? err.message : "Caricamento non riuscito");
                        });
                }}
            />
            {message && <p className="settings__note" role="status">{message}</p>}
        </>
    );
}

function AudioTab() {

    const {settings, updateSettings} = useHub();
    const {enabled, volume} = settings.audio;
    const theme = themeOf(settings.audio.theme);

    return (
        <>
            <section className="settings__card">
                <label className="settings__line">
                    <span>Suoni dell'interfaccia</span>
                    <input
                        type="checkbox"
                        className="switch"
                        checked={enabled}
                        onChange={event => updateSettings(current => ({...current, audio: {...current.audio, enabled: event.target.checked}}))}
                    />
                </label>
                <label className="settings__line">
                    <span>Volume</span>
                    <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={volume}
                        style={{"--fill": `${volume * 100}%`} as CSSProperties}
                        disabled={!enabled}
                        onChange={event => updateSettings(current => ({...current, audio: {...current.audio, volume: Number(event.target.value)}}))}
                    />
                </label>
                <label className="settings__line">
                    <span>Suono all'avvio</span>
                    <input
                        type="checkbox"
                        className="switch"
                        checked={settings.audio.startup !== false}
                        disabled={!enabled}
                        onChange={event => updateSettings(current => ({...current, audio: {...current.audio, startup: event.target.checked}}))}
                    />
                </label>
            </section>

            <section className="settings__card">
                <h2>Tema dei suoni</h2>
                <div className="settings__sounds">
                    {SOUND_THEMES.map(item => (
                        <button
                            key={item.id}
                            className="settings__sound"
                            aria-pressed={theme === item.id}
                            disabled={!enabled}
                            onClick={() => {
                                updateSettings(current => ({...current, audio: {...current.audio, theme: item.id}}));
                                playSound("open", item.id);
                            }}
                        >
                            <strong>{item.label}</strong>
                            <span>{item.note}</span>
                        </button>
                    ))}
                </div>
            </section>

            <section className="settings__card">
                <h2>Prova</h2>
                <div className="settings__tries">
                    {SOUND_EVENTS.map(item => <button key={item.id} className="gel-button" disabled={!enabled} onClick={() => playSound(item.id, theme)}>{item.label}</button>)}
                </div>
            </section>
            <p className="settings__note">Il browser tiene muta la pagina finché non la tocchi: il suono all'avvio può non partire appena apri l'hub.</p>
        </>
    );
}

function BolleTab() {

    const {settings} = useHub();
    const [editor, setEditor] = useState<Section | null | undefined>(undefined);
    const deleter = useDeleteBubble();
    const full = settings.sections.length >= MAX_BUBBLES;

    return (
        <>
            <p className="settings__note">Puoi fare le stesse cose dalla home: tieni premuta una bolla, oppure clicca col tasto destro.</p>
            <ul className="settings__list">
                {settings.sections.map((section, index) => (
                    <li key={section.id}>
                        <span className="settings__bubble">
                            <img src={iconUrl(section.icon)} alt="" draggable={false}/>
                            <span>{section.label}{index === 0 && <small>Al centro</small>}</span>
                        </span>
                        <span className="settings__list-actions">
                            <button className="gel-button" onClick={() => setEditor(section)}>Modifica</button>
                            <button className="gel-button gel-button--quiet-danger" onClick={() => deleter.request(section)}>Elimina</button>
                        </span>
                    </li>
                ))}
            </ul>
            <button className="gel-button gel-button--primary settings__add" disabled={full} onClick={() => setEditor(null)}>Nuova bolla</button>
            {full && <p className="settings__note">Ci sono già {MAX_BUBBLES} bolle: eliminane una per aggiungerne un'altra.</p>}
            {deleter.error && <p className="form-error" role="alert">{deleter.error}</p>}
            {deleter.dialog}
            {editor !== undefined && (
                <BubbleEditor
                    section={editor}
                    onClose={() => setEditor(undefined)}
                    onDelete={editor ? () => {
                        setEditor(undefined);
                        deleter.request(editor);
                    } : undefined}
                />
            )}
        </>
    );
}

function Impostazioni({setPage}: {setPage: (page: Page) => void}) {

    const [tab, setTab] = useState<Tab>("Aspetto");
    useBackOnEscape(setPage);

    return (
        <main>
            <OSWindow title="Impostazioni" icon="hub-impostazioni" onClose={() => setPage(HOME_PAGE)} tabs={{items: TABS, value: tab, onChange: setTab}}>
                <div className="settings">
                    <div className="settings__panel" role="tabpanel">
                        {tab === "Aspetto" && <AspettoTab/>}
                        {tab === "Audio" && <AudioTab/>}
                        {tab === "Bolle" && <BolleTab/>}
                    </div>
                </div>
            </OSWindow>
        </main>
    );
}

export default Impostazioni;
