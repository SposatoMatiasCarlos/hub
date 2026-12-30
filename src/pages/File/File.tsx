import {lazy, Suspense} from "react";
import OSWindow from "../../components/OS/OSWindow.tsx";
import {HOME_PAGE, type Page} from "../../model/model.ts";
import {useBackOnEscape} from "../Sezione/useBackOnEscape.ts";
import {Loading} from "../../components/OS/viewers/Fallback.tsx";

const FileExplorer = lazy(() => import("../../components/OS/FileExplorer.tsx"));

/** La radice: tutte le cartelle di tutte le bolle, più il Cestino. */
function File({setPage}: {setPage: (page: Page) => void}) {

    useBackOnEscape(setPage);

    return (
        <main>
            <OSWindow title="Tutti i file" icon="hub-archivio" onClose={() => setPage(HOME_PAGE)}>
                <Suspense fallback={<Loading/>}><FileExplorer/></Suspense>
            </OSWindow>
        </main>
    );
}

export default File;
