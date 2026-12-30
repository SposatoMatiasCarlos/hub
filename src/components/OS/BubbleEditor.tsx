import {useState} from "react";
import {playSound} from "../../audio.ts";
import {ICON_SET, iconUrl} from "../../data/iconSet.ts";
import {addSection, updateSection} from "../../data/sectionEdits.ts";
import {CUSTOM_DEFAULT_ICON} from "../../data/sections.ts";
import {useHub} from "../../HubContext.ts";
import type {Section} from "../../model/model.ts";
import Dialog from "./Dialog.tsx";
import "./BubbleEditor.css";

interface BubbleEditorProps {
    /** Senza sezione crea una bolla nuova. */
    section: Section | null;
    onClose: () => void;
    onDelete?: () => void;
}

/** Nome e icona di una bolla: uguale dalla home e dalle impostazioni. */
function BubbleEditor({section, onClose, onDelete}: BubbleEditorProps) {

    const {settings, updateSettings} = useHub();
    const [label, setLabel] = useState(section?.label ?? "");
    const [icon, setIcon] = useState(section?.icon ?? CUSTOM_DEFAULT_ICON);
    const name = label.trim();
    const clash = settings.sections.some(item => item.id !== section?.id && item.label.toLocaleLowerCase("it") === name.toLocaleLowerCase("it"));

    const save = () => {
        if (!name || clash) return;
        playSound("confirm");
        updateSettings(current => section ? updateSection(current, section.id, {label: name, icon}) : addSection(current, name, icon));
        onClose();
    };

    return (
        <Dialog
            wide
            title={section ? `Modifica ${section.label}` : "Nuova bolla"}
            onClose={onClose}
            actions={(
                <>
                    {onDelete && <button className="gel-button gel-button--quiet-danger" onClick={onDelete}>Elimina bolla</button>}
                    <span className="dialog__spacer"/>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button className="gel-button gel-button--primary" disabled={!name || clash} onClick={save}>
                        {section ? "Salva" : "Crea"}
                    </button>
                </>
            )}
        >
            <form
                className="bubble-editor__head"
                onSubmit={event => {
                    event.preventDefault();
                    save();
                }}
            >
                <div className={`bubble-editor__preview bubble-editor__preview--${settings.bubbleStyle}`} aria-hidden="true">
                    <img src={iconUrl(icon)} alt=""/>
                </div>
                <label className="field">
                    Nome
                    <input autoFocus value={label} maxLength={22} placeholder="Nome della bolla" onChange={event => setLabel(event.target.value)}/>
                    {clash && <span className="form-error">Esiste già una bolla con questo nome.</span>}
                </label>
            </form>

            <div className="bubble-editor__icons">
                {ICON_SET.map(group => (
                    <section key={group.category} aria-label={group.category}>
                        <h3>{group.category}</h3>
                        <div className="bubble-editor__grid" role="radiogroup" aria-label={group.category}>
                            {group.icons.map(item => (
                                <button
                                    key={item.key}
                                    type="button"
                                    role="radio"
                                    aria-checked={icon === item.key}
                                    aria-label={item.label}
                                    title={item.label}
                                    onClick={() => setIcon(item.key)}
                                >
                                    <img src={iconUrl(item.key)} alt="" loading="lazy" draggable={false}/>
                                </button>
                            ))}
                        </div>
                    </section>
                ))}
            </div>
        </Dialog>
    );
}

export default BubbleEditor;
