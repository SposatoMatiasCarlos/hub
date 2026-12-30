import {useEffect, useRef, useState} from "react";
import {HubWorld} from "../../three/HubWorld.ts";
import "./World.css";

interface WorldProps {
    onReady: (world: HubWorld | null) => void;
}

function World({onReady}: WorldProps) {

    const host = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let world: HubWorld | null = null;
        // Rimandato di un istante: in sviluppo React monta due volte e creerebbe la scena due volte.
        const timer = window.setTimeout(() => {
            try {
                world = new HubWorld(host.current!);
                onReady(world);
            } catch (err) {
                console.error(err);
                setFailed(true);
            }
        });
        return () => {
            window.clearTimeout(timer);
            if (!world) return;
            onReady(null);
            world.dispose();
        };
    }, [onReady]);

    return (
        <div className="world" ref={host}>
            {failed && <p className="world__error">Questo browser non riesce ad avviare la grafica 3D (WebGL).</p>}
        </div>
    );
}

export default World;
