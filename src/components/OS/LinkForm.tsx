import {useState} from "react";
import {createNode} from "../../api/vault.ts";
import {useHub} from "../../HubContext.ts";

interface LinkFormProps {
    section: string;
    parentId: string | null;
    onDone: () => void;
}

function LinkForm({section, parentId, onDone}: LinkFormProps) {

    const {setNodes} = useHub();
    const [name, setName] = useState("");
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string | null>(null);

    return (
        <form
            className="link-form"
            onSubmit={event => {
                event.preventDefault();
                const address = /^[a-z]+:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
                createNode({kind: "link", name: name.trim(), url: address, section, parentId})
                    .then(node => {
                        setNodes(current => [...current, node]);
                        onDone();
                    })
                    .catch(err => {
                        console.error(err);
                        setError(err instanceof Error ? err.message : "Collegamento non salvato");
                    });
            }}
            onKeyDown={event => {
                if (event.key === "Escape") {
                    event.stopPropagation();
                    onDone();
                }
            }}
        >
            <input autoFocus required value={url} placeholder="Indirizzo, es. calendar.google.com" aria-label="Indirizzo" spellCheck={false} onChange={event => setUrl(event.target.value)}/>
            <input value={name} placeholder="Nome (facoltativo)" aria-label="Nome" onChange={event => setName(event.target.value)}/>
            <button className="gel-button gel-button--primary">Aggiungi</button>
            <button type="button" className="gel-button" onClick={onDone}>Annulla</button>
            {error && <p role="alert">{error}</p>}
        </form>
    );
}

export default LinkForm;
