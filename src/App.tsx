import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {getState, putSettings} from "./api/vault.ts";
import {configureAudio, playSound, playStartup} from "./audio.ts";
import {bootOpened, finishBoot, raiseSun} from "./boot/boot.ts";
import Rail from "./components/OS/Rail.tsx";
import World from "./components/World/World.tsx";
import {backdropOf} from "./data/scenes.ts";
import {mergeSettings, SETTINGS_VERSION} from "./data/sections.ts";
import {listenForUnito} from "./data/unitoBridge.ts";
import {HubContext, type FileClipboard, type Hub} from "./HubContext.ts";
import {FILES_PAGE, HOME_PAGE, SETTINGS_SECTION, type Page, type Settings, type VaultNode} from "./model/model.ts";
import File from "./pages/File/File.tsx";
import Home from "./pages/Home/Home.tsx";
import Impostazioni from "./pages/Impostazioni/Impostazioni.tsx";
import Sezione, {preloadSections} from "./pages/Sezione/Sezione.tsx";
import {CLOSE_SECONDS, type HubWorld} from "./three/HubWorld.ts";

function App() {

    const [page, setPage] = useState<Page>(HOME_PAGE);
    const [world, setWorld] = useState<HubWorld | null>(null);
    const [settings, setSettings] = useState<Settings | null>(null);
    const [nodes, setNodes] = useState<VaultNode[]>([]);
    const [clipboard, setClipboard] = useState<FileClipboard | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [sceneReady, setSceneReady] = useState(false);
    const [entered, setEntered] = useState(false);
    const saveTimer = useRef(0);
    const closing = useRef(false);

    useEffect(() => {
        let valid = true;
        getState()
            .then(state => {
                if (!valid) return;
                const merged = mergeSettings(state.settings, state.nodes);
                setSettings(merged);
                setNodes(state.nodes);
                raiseSun(0.45);
                // Aggiornate una volta sola: da qui in poi le bolle eliminate restano eliminate.
                if (state.settings && state.settings.version !== SETTINGS_VERSION) putSettings(merged).catch(err => console.error(err));
            })
            .catch(err => {
                console.error(err);
                if (valid) setError("Non riesco a leggere i dati dell'hub. Avvialo con npm run dev dalla cartella hub.");
            });
        return () => { valid = false; };
    }, []);

    // Un file aperto con un'app del PC può essere cambiato mentre l'hub non è in primo piano.
    useEffect(() => {
        const refresh = () => {
            getState()
                .then(state => setNodes(current => JSON.stringify(current) === JSON.stringify(state.nodes) ? current : state.nodes))
                .catch(err => console.error(err));
        };
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, []);

    const updateSettings = useCallback((change: (current: Settings) => Settings) => {
        setSettings(current => {
            if (!current) return current;
            const next = change(current);
            window.clearTimeout(saveTimer.current);
            saveTimer.current = window.setTimeout(() => {
                putSettings(next).catch(err => {
                    console.error(err);
                    setError("Impostazioni non salvate: il server dell'hub non risponde.");
                });
            }, 300);
            return next;
        });
    }, []);

    /** La finestra aperta si richiude nella sua bolla prima di cambiare pagina. */
    const navigate = useCallback((next: Page) => {
        if (closing.current || next === page) return;
        playSound(next === HOME_PAGE ? "close" : "open");
        if (page === HOME_PAGE) {
            setPage(next);
            return;
        }
        closing.current = true;
        world?.goTo(HOME_PAGE);
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.setTimeout(() => {
            closing.current = false;
            setPage(next);
        }, reduced ? 0 : CLOSE_SECONDS * 1000);
    }, [page, world]);

    useEffect(() => {
        if (sceneReady) preloadSections();
        if (sceneReady || error) finishBoot();
    }, [sceneReady, error]);

    useEffect(() => {
        void bootOpened.then(() => setEntered(true));
    }, []);

    useEffect(() => {
        if (entered) world?.reveal();
    }, [world, entered]);

    // Il preferito "Aggiorna da UniTo" porta dritto in Studio, da qualunque pagina.
    const navigateTo = useRef(navigate);
    navigateTo.current = navigate;
    useEffect(() => listenForUnito(() => navigateTo.current("Studio")), []);

    const sections = settings?.sections;
    const wallpaper = settings?.wallpaper;
    const audio = settings?.audio;
    const accent = settings?.accent;
    const rotation = settings?.rotation;
    const iconStyle = settings?.iconStyle;
    const bubbleStyle = settings?.bubbleStyle;

    useEffect(() => {
        if (sections) world?.setSections(sections);
    }, [world, sections]);

    useEffect(() => {
        if (world && wallpaper !== undefined) world.setBackdrop(backdropOf(wallpaper));
    }, [world, wallpaper]);

    useEffect(() => {
        if (!world) return;
        let valid = true;
        // Manca solo il primo fotogramma dello sfondo: il sole sale piano finché non arriva.
        raiseSun(0.8, 2.5);
        void world.ready.then(() => {
            if (valid) setSceneReady(true);
        });
        return () => { valid = false; };
    }, [world]);

    useEffect(() => {
        if (!accent) return;
        world?.setTheme(accent);
        const root = document.documentElement.style;
        root.setProperty("--accent", accent);
        const channel = (start: number) => parseInt(accent.slice(start, start + 2), 16) / 255;
        const rgb = [channel(1), channel(3), channel(5)];
        const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        root.setProperty("--on-accent", luminance > 0.6 ? "#151a23" : "#ffffff");
        // Con un tema quasi grigio un pulsante principale sembrerebbe spento: lì prende il tono dell'inchiostro.
        const grey = Math.max(...rgb) - Math.min(...rgb) < 0.16;
        root.setProperty("--accent-strong", grey ? `color-mix(in srgb, ${accent} 26%, #1d2432)` : accent);
        root.setProperty("--on-accent-strong", grey || luminance <= 0.6 ? "#ffffff" : "#151a23");
    }, [world, accent]);

    useEffect(() => {
        if (iconStyle) world?.setIconStyle(iconStyle);
    }, [world, iconStyle]);

    useEffect(() => {
        if (bubbleStyle) world?.setBubbleStyle(bubbleStyle);
    }, [world, bubbleStyle]);

    useEffect(() => {
        if (rotation !== undefined) world?.setAutoRotation(rotation);
    }, [world, rotation]);

    useEffect(() => {
        if (audio) configureAudio(audio);
    }, [audio]);

    // Una volta sola, alla prima lettura delle impostazioni.
    const started = useRef(false);
    useEffect(() => {
        if (!audio || started.current) return;
        started.current = true;
        playStartup();
    }, [audio]);

    useEffect(() => {
        if (sections) world?.goTo(page);
    }, [world, page, sections]);

    const hub = useMemo<Hub | null>(() => settings && {
        world, settings, updateSettings, nodes, setNodes, clipboard, setClipboard,
    }, [world, settings, updateSettings, nodes, clipboard]);

    const renderPage = () => {
        switch (page) {
            case HOME_PAGE:
                return <Home setPage={navigate}/>;
            case FILES_PAGE:
                return <File setPage={navigate}/>;
            case SETTINGS_SECTION:
                return <Impostazioni setPage={navigate}/>;
            default:
                return <Sezione key={page} id={page} setPage={navigate}/>;
        }
    };

    return (
        <>
            <World onReady={setWorld}/>
            {error && <p className="app-error" role="alert">{error}</p>}
            {hub && (
                <HubContext.Provider value={hub}>
                    <Rail page={page} setPage={navigate}/>
                    {renderPage()}
                </HubContext.Provider>
            )}
        </>
    );
}

export default App;
