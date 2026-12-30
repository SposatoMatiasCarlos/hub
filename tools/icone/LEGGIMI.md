# Icone dell'hub

Le icone `public/icons/hub-*.png` sono modellate e renderizzate da questi script (Blender 5.2, Cycles).

- `kit.py`: materiali, luci, forme di base e inquadratura.
- `icons.py`: una funzione per icona; l'elenco è in fondo, in `ALL`.
- `ritaglia.mjs`: taglia ogni render in un quadrato con un filo di margine e aggiunge il prefisso `hub-`.

```sh
blender -b --factory-startup --python icons.py -- bracciale casa   # senza nomi le fa tutte; escono in out/
node ritaglia.mjs out ../../public/icons
```

Un'icona nuova va poi aggiunta a `src/data/iconSet.ts`.
