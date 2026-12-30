import {record, SOUND_EVENTS, TAKES, type SoundEvent, type SoundTheme} from "./themes.ts";

/** Prepara i suoni di un tema lontano dalla pagina, che così non rallenta mai. Prima quello che serve subito, poi gli altri. */
export interface Request {
    theme: SoundTheme;
    first: SoundEvent;
}

export interface Recording {
    theme: SoundTheme;
    event: SoundEvent;
    left: Float32Array<ArrayBuffer>;
    right: Float32Array<ArrayBuffer>;
}

self.onmessage = ({data: {theme, first}}: MessageEvent<Request>) => {
    const events = [first, ...SOUND_EVENTS.map(item => item.id).filter(id => id !== first)];
    for (const event of events) {
        for (let take = 0; take < TAKES[event]; take++) {
            const {left, right} = record(theme, event, take);
            const recording = {theme, event, left, right} as Recording;
            self.postMessage(recording, {transfer: [recording.left.buffer, recording.right.buffer]});
        }
    }
    self.close();
};
