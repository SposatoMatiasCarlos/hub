import {lazy, Suspense, useState} from "react";
import OSWindow from "../../components/OS/OSWindow.tsx";
import {Loading} from "../../components/OS/viewers/Fallback.tsx";
import {useHub} from "../../HubContext.ts";
import {HOME_PAGE, type Page} from "../../model/model.ts";
import {useBackOnEscape} from "./useBackOnEscape.ts";

const loadFileExplorer = () => import("../../components/OS/FileExplorer.tsx");
const loadFinanza = () => import("../../apps/dashboards/Finanza.tsx");
const loadSalute = () => import("../../apps/salute/Salute.tsx");
const loadStudio = () => import("../../apps/dashboards/Studio.tsx");
const loadTasse = () => import("../../apps/dashboards/Tasse.tsx");
const FileExplorer = lazy(loadFileExplorer);
const Finanza = lazy(loadFinanza);
const Salute = lazy(loadSalute);
const Studio = lazy(loadStudio);
const Tasse = lazy(loadTasse);

/** Scarica le finestre una alla volta quando il browser è libero: al clic il codice è già pronto. */
export function preloadSections(): void {
    const queue = [loadFileExplorer, loadFinanza, loadStudio, loadSalute, loadTasse];
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 300));
    const next = () => {
        const load = queue.shift();
        if (load) void load().catch(err => console.error(err)).finally(() => idle(next));
    };
    idle(next);
}

const TABS = ["Dashboard", "File"] as const;
type Tab = typeof TABS[number];

interface SezioneProps {
    id: string;
    setPage: (page: Page) => void;
}

function Sezione({id, setPage}: SezioneProps) {

    const {settings} = useHub();
    const section = settings.sections.find(item => item.id === id);
    const [tab, setTab] = useState<Tab>("Dashboard");
    useBackOnEscape(setPage);

    const dashboard = (() => {
        switch (id) {
            case "Finanza": return <Finanza/>;
            case "Salute": return <Salute/>;
            case "Studio": return <Studio/>;
            case "Tasse": return <Tasse onShowFiles={() => setTab("File")}/>;
            default: return null;
        }
    })();

    return (
        <main>
            <OSWindow
                title={section?.label ?? id}
                icon={section?.icon}
                onClose={() => setPage(HOME_PAGE)}
                wide={dashboard !== null}
                tabs={dashboard ? {items: TABS, value: tab, onChange: setTab} : undefined}
            >
                <Suspense fallback={<Loading/>}>
                    {dashboard && tab === "Dashboard" ? dashboard : <FileExplorer section={id}/>}
                </Suspense>
            </OSWindow>
        </main>
    );
}

export default Sezione;
